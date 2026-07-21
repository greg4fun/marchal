import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultTerminalUrl } from '../../lib/api';

const LOCAL_TERMINAL_URL_DEFAULT = defaultTerminalUrl();

interface Machine {
  id: string;
  hostname: string;
  display_name: string;
  ip_address: string | null;
  terminal_url: string;
  status: 'online' | 'offline';
  tags: string;
}

interface Project {
  id: string;
  name: string;
  slug: string;
  local_directory: string | null;
  project_path?: string | null;
  default_machine_id?: string | null;
  isolated?: number;
  isolation_mode?: string;
}

type Status = 'idle' | 'launching' | 'ready' | 'error' | 'unreachable' | 'not-installed';

type ExtResult = { extension: string; ok: boolean; output: string; error?: string };
type SyncStatus = 'idle' | 'running' | 'done' | 'error';

export function ProjectVSCodeTab({ project, machines }: { project: Project; machines: Machine[] }) {
  const [status, setStatus] = useState<Status>('idle');
  const [vscodeUrl, setVscodeUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [installHint, setInstallHint] = useState<string | null>(null);
  const [localTerminalUrl, setLocalTerminalUrl] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncSummary, setSyncSummary] = useState<{ total: number; ok: number; failed: number; file?: string } | null>(null);
  const [syncResults, setSyncResults] = useState<ExtResult[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);

  const [tunnelDomain, setTunnelDomain] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then((settings: any[]) => {
        const setting = Array.isArray(settings) ? settings.find(s => s.key === 'terminal_url') : null;
        setLocalTerminalUrl(setting?.value || LOCAL_TERMINAL_URL_DEFAULT);
        const tun = Array.isArray(settings) ? settings.find(s => s.key === 'fleet_tunnel_domain') : null;
        setTunnelDomain(tun?.value || null);
      })
      .catch(() => setLocalTerminalUrl(LOCAL_TERMINAL_URL_DEFAULT));
  }, []);

  const targetMachine: Machine | null = project.default_machine_id
    ? machines.find(m => m.id === project.default_machine_id) || null
    : null;
  const wsUrl = targetMachine?.terminal_url || localTerminalUrl || LOCAL_TERMINAL_URL_DEFAULT;
  const httpUrl = wsUrl.startsWith('wss://')
    ? wsUrl.replace(/^wss:\/\//, 'https://')
    : wsUrl.replace(/^ws:\/\//, 'http://');
  const cwd = project.project_path || project.local_directory || '';

  // Translate macOS paths to Linux/WSL paths when the fleet machine is non-mac.
  // Mirrors the heuristic in ProjectTerminalTab.
  const translatePath = useCallback((p: string): string => {
    if (!targetMachine) return p;
    const tags: string[] = (() => { try { return JSON.parse(targetMachine.tags || '[]'); } catch { return []; } })();
    const isLinux = tags.some(t => ['gpu', 'wsl', 'linux', 'model-training'].includes(t.toLowerCase()))
      || targetMachine.hostname.toLowerCase().includes('power')
      || targetMachine.hostname.toLowerCase().includes('wsl');
    if (!isLinux) return p;
    const m = p.match(/^\/Users\/([^/]+)\/(.*)/);
    if (m) return `/home/${m[1]}/${m[2]}`;
    return p;
  }, [targetMachine]);

  const launch = useCallback(async () => {
    if (!cwd) {
      setStatus('error');
      setErrorMsg('This project has no local path set. Set one in the project header to launch code-server.');
      return;
    }
    if (targetMachine && targetMachine.status === 'offline') {
      setStatus('unreachable');
      setErrorMsg(`${targetMachine.display_name} is offline. Start the machine and retry.`);
      return;
    }

    // Mixed-content guard — same rule the terminal tab applies.
    const pageIsHttps = window.location.protocol === 'https:';
    const httpIsInsecure = httpUrl.startsWith('http://') && !httpUrl.includes('localhost') && !httpUrl.includes('127.0.0.1');
    if (pageIsHttps && httpIsInsecure) {
      setStatus('error');
      setErrorMsg(`Cannot reach ${httpUrl} from an HTTPS page. Access marshal over http://localhost, or serve the terminal-server over https://.`);
      return;
    }

    setStatus('launching');
    setErrorMsg(null);
    setInstallHint(null);

    try {
      const resolved = translatePath(cwd);
      // Pass slug so the server can resolve isolation: an isolated project gets code-server
      // INSIDE its box (folder fixed to /workspace), published to a per-project loopback port.
      const resp = await fetch(`${httpUrl}/vscode/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: resolved, slug: project.slug }),
      });
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        if (resp.status === 503) {
          setStatus('not-installed');
          setErrorMsg(data.error || 'code-server is not installed on this machine.');
          setInstallHint(data.install_hint || null);
          return;
        }
        throw new Error(data.error || `HTTP ${resp.status}`);
      }

      // For an isolated project the server fixes the folder to /workspace (the box's only
      // visible tree). Its code-server is bound to host loopback only, so a remote/LAN
      // browser must reach it through the Cloudflare Tunnel subdomain (§13) — never the
      // LAN-IP:port. When no tunnel domain is configured, fall back to the loopback URL,
      // which is reachable only from the host's own browser (degraded, invariant #10).
      const folderParam = data.isolated ? (data.folder || '/workspace') : resolved;
      let url: string;
      if (data.isolated && tunnelDomain && targetMachine) {
        const host = `${project.slug}.fleet-${targetMachine.display_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${tunnelDomain}`;
        url = `https://${host}/?folder=${encodeURIComponent(folderParam)}`;
      } else {
        // Reuse the hostname from the terminal-server URL, swap scheme + port to code-server.
        const u = new URL(httpUrl);
        const hostname = data.isolated ? '127.0.0.1' : u.hostname;
        url = `${data.scheme}://${hostname}:${data.port}/?folder=${encodeURIComponent(folderParam)}`;
      }
      setVscodeUrl(url);
      setIframeKey(k => k + 1); // force iframe reload for folder switches
      setStatus('ready');
    } catch (e: any) {
      setStatus('error');
      setErrorMsg(`Failed to launch code-server: ${e.message}`);
    }
  }, [httpUrl, cwd, targetMachine, translatePath]);

  const syncExtensions = useCallback(async () => {
    setSyncStatus('running');
    setSyncSummary(null);
    setSyncResults([]);
    setSyncError(null);
    setSyncPanelOpen(true);
    try {
      const resp = await fetch(`${httpUrl}/vscode/install-extensions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setSyncStatus('error');
        setSyncError(data.hint || data.error || `HTTP ${resp.status}`);
        if (data.file) setSyncSummary({ total: 0, ok: 0, failed: 0, file: data.file });
        return;
      }
      setSyncSummary({ total: data.total ?? 0, ok: data.ok ?? 0, failed: data.failed ?? 0, file: data.file });
      setSyncResults(Array.isArray(data.results) ? data.results : []);
      setSyncStatus('done');
      // Reload the iframe so newly installed extensions activate.
      setTimeout(() => setIframeKey(k => k + 1), 500);
    } catch (e: any) {
      setSyncStatus('error');
      setSyncError(`Sync failed: ${e.message}`);
    }
  }, [httpUrl]);

  // Auto-launch once the terminal URL has resolved.
  const hasLaunched = useRef(false);
  useEffect(() => {
    if (hasLaunched.current) return;
    if (!targetMachine && !localTerminalUrl) return;
    hasLaunched.current = true;
    launch();
  }, [localTerminalUrl, targetMachine, launch]);

  // Esc exits fullscreen.
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const machineLabel = targetMachine ? targetMachine.display_name : 'Local';
  const statusLabel = {
    idle: 'Idle',
    launching: 'Launching…',
    ready: 'Ready',
    error: 'Error',
    unreachable: 'Unreachable',
    'not-installed': 'Not installed',
  }[status];
  const statusColor = {
    idle: 'text-gray-500',
    launching: 'text-yellow-400',
    ready: 'text-green-400',
    error: 'text-red-400',
    unreachable: 'text-orange-400',
    'not-installed': 'text-amber-400',
  }[status];
  const dotColor = {
    idle: 'bg-gray-500',
    launching: 'bg-yellow-400 animate-pulse',
    ready: 'bg-green-400',
    error: 'bg-red-400',
    unreachable: 'bg-orange-400',
    'not-installed': 'bg-amber-400',
  }[status];

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-gray-950 p-2 flex flex-col'
          : 'flex flex-col h-[calc(100vh-20rem)] min-h-[360px]'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-gray-900 border border-gray-800 rounded-t-lg">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${dotColor}`} />
            <span className={`text-xs font-medium ${statusColor}`}>{statusLabel}</span>
          </div>
          <div className="text-xs text-gray-400 truncate">
            <span className="text-gray-500">{machineLabel}</span>
            <span className="text-gray-700 mx-1.5">·</span>
            <span className="font-mono">{cwd || '(no path set)'}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(status === 'error' || status === 'unreachable' || status === 'not-installed' || status === 'idle') && (
            <button
              onClick={launch}
              className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
            >
              {status === 'idle' ? 'Launch' : 'Retry'}
            </button>
          )}
          {status === 'ready' && (
            <button
              onClick={() => setIframeKey(k => k + 1)}
              className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
              title="Reload the iframe"
            >
              Reload
            </button>
          )}
          {status === 'ready' && (
            <button
              onClick={syncExtensions}
              disabled={syncStatus === 'running'}
              className={`text-xs px-2 py-1 rounded transition-colors ${
                syncStatus === 'running'
                  ? 'bg-yellow-900/30 text-yellow-200 cursor-wait'
                  : 'bg-indigo-700/30 hover:bg-indigo-700/50 text-indigo-200 border border-indigo-500/40'
              }`}
              title="Install every extension listed in ~/.config/launchpad/vscode-extensions.txt (uses code-server CLI, bypasses the in-browser gallery rate-limiter)"
            >
              {syncStatus === 'running' ? 'Installing…' : 'Sync extensions'}
            </button>
          )}
          {vscodeUrl && (
            <a
              href={vscodeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
              title="Open code-server in a separate browser tab (also useful for accepting the self-signed cert the first time)"
            >
              Open in new tab
            </a>
          )}
          <button
            onClick={() => setIsFullscreen(f => !f)}
            className={`text-xs px-1.5 py-1 rounded transition-colors ${
              isFullscreen ? 'bg-indigo-600/20 text-indigo-300' : 'bg-gray-800 text-gray-400 hover:text-gray-300'
            }`}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 9V4m0 5H4m11 0V4m0 5h5M9 15v5m0-5H4m11 0v5m0-5h5" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4h4M16 4h4v4M4 16v4h4M20 16v4h-4" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Error / install banner */}
      {errorMsg && (
        <div className="px-3 py-2 bg-red-950/40 border-x border-red-900/50 text-xs text-red-300 space-y-1">
          <div>{errorMsg}</div>
          {installHint && (
            <div className="font-mono text-[11px] text-amber-200/90">
              {installHint}
            </div>
          )}
        </div>
      )}

      {/* Extension sync panel */}
      {(syncStatus !== 'idle' && syncPanelOpen) && (
        <div className="px-3 py-2 bg-gray-950/70 border-x border-gray-800 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {syncStatus === 'running' && <span className="text-yellow-300">Installing extensions…</span>}
              {syncStatus === 'done' && syncSummary && (
                <span className={syncSummary.failed > 0 ? 'text-amber-300' : 'text-green-300'}>
                  {syncSummary.ok}/{syncSummary.total} installed
                  {syncSummary.failed > 0 && ` · ${syncSummary.failed} failed`}
                </span>
              )}
              {syncStatus === 'error' && <span className="text-red-300">{syncError}</span>}
              {syncSummary?.file && (
                <span className="text-gray-600 font-mono truncate hidden md:inline">{syncSummary.file}</span>
              )}
            </div>
            <button
              onClick={() => setSyncPanelOpen(false)}
              className="text-gray-500 hover:text-gray-300 px-1"
              title="Hide"
            >
              ×
            </button>
          </div>
          {syncResults.length > 0 && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-gray-500 hover:text-gray-300">Per-extension details</summary>
              <div className="mt-1 max-h-40 overflow-y-auto space-y-0.5 font-mono text-[11px]">
                {syncResults.map((r) => (
                  <div key={r.extension} className="flex items-start gap-2">
                    <span className={r.ok ? 'text-green-400' : 'text-red-400'}>{r.ok ? '✓' : '✗'}</span>
                    <span className="text-gray-300">{r.extension}</span>
                    {r.error && <span className="text-red-400/80 truncate">— {r.error}</span>}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* Iframe */}
      <div className="flex-1 min-h-0 rounded-b-lg overflow-hidden border border-gray-800 border-t-0 bg-[#1e1e1e]">
        {status === 'ready' && vscodeUrl ? (
          <iframe
            key={iframeKey}
            src={vscodeUrl}
            title={`VSCode — ${project.name}`}
            className="w-full h-full border-0"
            allow="clipboard-read; clipboard-write; cross-origin-isolated"
          />
        ) : (
          <div className="flex items-center justify-center h-full text-gray-500 text-sm px-4 text-center">
            {status === 'launching' && `Launching code-server on ${machineLabel}…`}
            {status === 'idle' && 'Click Launch to start code-server.'}
            {(status === 'error' || status === 'unreachable' || status === 'not-installed') && 'See message above.'}
            {status === 'ready' && 'Loading editor…'}
          </div>
        )}
      </div>

      {/* Footnote */}
      <p className="text-[10px] text-gray-600 mt-1.5 px-1">
        code-server runs as a singleton on {machineLabel} and stays up between sessions. If the iframe is blank, click <em>Open in new tab</em> once to accept the self-signed certificate.
      </p>
    </div>
  );
}
