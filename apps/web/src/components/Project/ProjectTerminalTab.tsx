import { useEffect, useRef, useState, useCallback } from 'react';
import { defaultTerminalUrl } from '../../lib/api';
import { XtermPane, XtermPaneApi, useEscExitsFullscreen } from '../Shared/XtermPane';
import { TerminalQueueSidebar } from '../Terminal/TerminalQueueSidebar';
import { sendPagifyToWebSocket } from '../../lib/pagify';
import { useBoardAgents } from '../../hooks/useProjects';
import { localUrlForProject } from '../../lib/endpoints';
import { probeLocalIdentity, matchMachineId } from '../../lib/fleetIdentity';

const LOCAL_TERMINAL_URL_DEFAULT = defaultTerminalUrl();

// An "extra" agent the user spins up with the + button next to the Agent pill.
// Each one is its own tmux session named lp-agent-<slug>-<key>, so multiple
// LLMs (claude, gemini, codex, ollama, apex, a board agent, …) can run side by
// side on the same project. `briefAgent` must be one the /agent-brief endpoint
// understands (claude|codex|gemini|ollama); `cliCommand` optionally overrides
// the launch command (used for board agents and ollama-with-model).
type ExtraAgent = {
  key: string;
  label: string;
  launchAgent: string;
  briefAgent: string;
  cliCommand?: string;
};

const BRIEF_AGENTS = ['claude', 'codex', 'gemini', 'ollama'];

// Built-in LLM choices offered by the + picker. Board agents are appended at
// runtime from the board-agents API.
const BUILTIN_AGENT_CHOICES: ExtraAgent[] = [
  { key: 'claude', label: 'Claude Code', launchAgent: 'claude', briefAgent: 'claude' },
  { key: 'gemini', label: 'Gemini CLI', launchAgent: 'gemini', briefAgent: 'gemini' },
  { key: 'codex', label: 'Codex CLI', launchAgent: 'codex', briefAgent: 'codex' },
  { key: 'ollama', label: 'Ollama', launchAgent: 'ollama', briefAgent: 'ollama' },
  { key: 'apex', label: 'Apex Agent', launchAgent: 'apex', briefAgent: 'claude' },
  { key: 'worker', label: 'Fleet Worker', launchAgent: 'worker', briefAgent: 'claude' },
];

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
  icon?: string;
  slug: string;
  local_directory: string | null;
  project_path?: string | null;
  default_machine_id?: string | null;
  skip_permissions?: number;
  auto_run?: number;
  isolated?: number;
  isolation_mode?: string;
  local_url?: string | null;
  local_port?: number | null;
}

type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error' | 'unreachable';
type SessionMode = 'shell' | 'agent';

export function ProjectTerminalTab({
  project,
  machines,
  initialMode = 'shell',
}: {
  project: Project;
  machines: Machine[];
  initialMode?: SessionMode;
}) {
  const paneRef = useRef<XtermPaneApi>(null);
  const attached = useRef(false);

  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionExists, setSessionExists] = useState<boolean | null>(null);
  const [mode, setMode] = useState<SessionMode>(initialMode);
  // Extra agents spun up via the + button — each its own tmux session.
  const [extraAgents, setExtraAgents] = useState<ExtraAgent[]>([]);
  // Which session is currently shown: null = the Shell/Agent pill (per `mode`),
  // otherwise the key of an extra agent.
  const [activeExtraKey, setActiveExtraKey] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const { data: boardAgents = [] } = useBoardAgents();
  const [panelOpen, setPanelOpen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Side-by-side webview preview of the project's live local dev page (§ "Show page").
  // When open, the terminal area splits in half and breaks out to the full page
  // width so the terminal keeps a usable size next to the iframe.
  const [showPage, setShowPage] = useState(false);
  // For an isolated project the dev server runs INSIDE the box and is forwarded to a random
  // free port on the FLEET HOST's loopback (127.0.0.1:<rand>) — discovered from the terminal
  // server, not derivable client-side. Until it arrives we fall back to the normal host URL.
  const [isolatedPreviewUrl, setIsolatedPreviewUrl] = useState<string | null>(null);
  const defaultPageUrl =
    (project.isolated && isolatedPreviewUrl) ? isolatedPreviewUrl : localUrlForProject(project, machines);
  const [pageUrl, setPageUrl] = useState(defaultPageUrl);
  const [pageInput, setPageInput] = useState(defaultPageUrl);
  // Once the user edits the address, stop tracking the auto-detected default.
  const pageUrlEdited = useRef(false);
  // Bumped to force the iframe to remount (reload), since same-src navigations
  // inside the iframe don't update src.
  const [iframeNonce, setIframeNonce] = useState(0);
  const [brief, setBrief] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; path?: string; reason?: string; message?: string }>({ status: 'idle' });
  // Pending startup-message to paste after a new agent session gets its brief on disk.
  const pendingStartupMessage = useRef<string | null>(null);
  // Local terminal-server URL is user-configurable in Settings (e.g. to flip
  // ws:// ↔ wss:// when the server runs with TLS). Mirrors what TerminalPage
  // does so both tabs agree on the protocol.
  const [localTerminalUrl, setLocalTerminalUrl] = useState<string | null>(null);
  // Cloudflare Tunnel base for isolated projects' real off-LAN terminal/VS Code (§13).
  // When unset, isolated projects degrade to the snapshot relay (invariant #10).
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

  // Keep the preview pointed at the auto-detected URL until the user customises it
  // (machines/IP can arrive after first render, changing the default).
  useEffect(() => {
    if (pageUrlEdited.current) return;
    setPageUrl(defaultPageUrl);
    setPageInput(defaultPageUrl);
  }, [defaultPageUrl]);

  const executeText = useCallback((text: string) => {
    const ws = paneRef.current?.getWebSocket();
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    paneRef.current?.sendInput(text);
    setTimeout(() => {
      paneRef.current?.sendInput('\r');
    }, 200);
  }, []);

  // Paste into the terminal input WITHOUT submitting — lets the user stack
  // multiple tasks before pressing Enter. Trailing \n inserts a newline in
  // Claude Code's input without running it.
  const queueText = useCallback((text: string) => {
    const ws = paneRef.current?.getWebSocket();
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    paneRef.current?.sendInput(text + '\n');
  }, []);

  // When parent bumps initialMode (e.g. "Start Agent Session" button), reflect it locally.
  useEffect(() => { setMode(initialMode); }, [initialMode]);

  // Resolve target machine + URLs. null machine means "local".
  const targetMachine: Machine | null = project.default_machine_id
    ? machines.find(m => m.id === project.default_machine_id) || null
    : null;
  // Which fleet machine is the BROWSER on? (distinct from which machine the
  // project's code is on). Probed from the local terminal server's /identity;
  // null = not on a fleet machine (phone, other laptop) or no local server.
  const [browserMachineId, setBrowserMachineId] = useState<string | null>(null);
  useEffect(() => {
    if (!localTerminalUrl || machines.length === 0) return;
    let cancelled = false;
    probeLocalIdentity(localTerminalUrl).then(identity => {
      if (!cancelled) setBrowserMachineId(matchMachineId(identity, machines));
    });
    return () => { cancelled = true; };
  }, [localTerminalUrl, machines]);
  // Sitting at the project's own machine → talk to localhost (fast, no LAN IP /
  // cert hop, works even when the machine's LAN address is stale e.g. hotspot).
  const onCodeMachine = !!(targetMachine && browserMachineId === targetMachine.id);
  // Per-project tunnel host for an isolated project, e.g. wss://{slug}.fleet-{machine}.{domain}
  // (matches the §13 / FLEET.md wildcard DNS). Only isolated projects ever use the tunnel;
  // when no tunnel domain is configured this is null and the original transport is used,
  // keeping the non-isolated path byte-for-byte identical.
  const tunnelWsUrl = (project.isolated && tunnelDomain && targetMachine)
    ? `wss://${project.slug}.fleet-${targetMachine.display_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${tunnelDomain}`
    : null;
  const wsUrl = tunnelWsUrl
    || (onCodeMachine ? (localTerminalUrl || LOCAL_TERMINAL_URL_DEFAULT) : null)
    || targetMachine?.terminal_url
    || localTerminalUrl
    || LOCAL_TERMINAL_URL_DEFAULT;
  const httpUrl = wsUrl.startsWith('wss://')
    ? wsUrl.replace(/^wss:\/\//, 'https://')
    : wsUrl.replace(/^ws:\/\//, 'http://');
  const cwd = project.project_path || project.local_directory || '';

  // Isolated projects: once the preview opens, ask the terminal server which random host
  // port the box's dev server is forwarded to (it ensures the box is up and reports the
  // live mapping). Gated on showPage so merely viewing the terminal never spins up a box.
  useEffect(() => {
    if (!project.isolated || !showPage) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${httpUrl}/isolated/app-url`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: project.slug, folder: cwd }),
        });
        const data = await res.json();
        if (!cancelled && data?.url) setIsolatedPreviewUrl(data.url);
      } catch { /* keep the fallback URL */ }
    })();
    return () => { cancelled = true; };
  }, [project.isolated, project.slug, showPage, httpUrl, cwd]);

  // Translate macOS paths to Linux paths when attaching to a Linux/WSL fleet machine
  // (same heuristic the global TerminalPage uses).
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

  // Resolve the session currently in view. Extra agents force agent-mode and use
  // a composite slug so the terminal server creates lp-agent-<slug>-<key>.
  const activeExtra: ExtraAgent | null = activeExtraKey
    ? extraAgents.find(a => a.key === activeExtraKey) || null
    : null;
  const isAgentSession = activeExtra ? true : mode === 'agent';
  const attachSlug = activeExtra ? `${project.slug}-${activeExtra.key}` : project.slug;
  const sessionAgent = activeExtra ? activeExtra.launchAgent : ((project as any).default_agent || 'claude');
  const sessionBriefAgent = (activeExtra ? activeExtra.briefAgent : ((project as any).default_agent || 'claude'))
    .toString().toLowerCase();
  const sessionCliCommand = activeExtra?.cliCommand;

  const refreshSessionState = useCallback(async () => {
    try {
      const pageIsHttps = window.location.protocol === 'https:';
      const httpIsInsecure = httpUrl.startsWith('http://') && !httpUrl.includes('localhost') && !httpUrl.includes('127.0.0.1');
      if (pageIsHttps && httpIsInsecure) { setSessionExists(null); return; }
      const res = await fetch(`${httpUrl}/sessions`);
      const data = await res.json();
      if (Array.isArray(data)) {
        const expectedType = isAgentSession ? 'agent' : 'interactive';
        setSessionExists(data.some((s: any) => s.slug === attachSlug && s.type === expectedType));
      }
    } catch {
      setSessionExists(null);
    }
  }, [httpUrl, attachSlug, isAgentSession]);

  const connect = useCallback(() => {
    if (!cwd) {
      setErrorMsg('This project has no local path set. Set one in the project header to open a terminal.');
      setStatus('error');
      return;
    }
    // A lagging heartbeat can say "offline" while you are literally sitting at
    // the machine (the local /identity probe answered) — trust the probe then.
    if (targetMachine && targetMachine.status === 'offline' && !onCodeMachine) {
      setErrorMsg(`${targetMachine.display_name} is offline. Start the machine or the terminal server and retry.`);
      setStatus('unreachable');
      return;
    }
    setErrorMsg(null);
    // XtermPane handles the mixed-content guard (onBlocked), status transitions,
    // the 30s ping and the 3s/15s auto-reconnect. A manual connect supersedes
    // any pending auto-reconnect inside the pane.
    paneRef.current?.connect();
  }, [cwd, targetMachine, onCodeMachine]);

  const disconnect = useCallback(() => {
    paneRef.current?.disconnect(); // cancels the pane's pending auto-reconnect
    setStatus('idle');
  }, []);

  // Server messages beyond output/pong — the attach + brief choreography.
  const handleSocketMessage = useCallback((msg: any, api: XtermPaneApi): boolean | void => {
    switch (msg.type) {
      case 'ready': {
        if (attached.current) return true;
        attached.current = true;
        const cols = api.cols() || 120;
        const rows = api.rows() || 30;
        api.send({
          type: 'attach',
          slug: attachSlug,
          cwd: translatePath(cwd),
          cols,
          rows,
          skipPermissions: isAgentSession ? true : !!project.skip_permissions,
          sessionType: isAgentSession ? 'agent' : undefined,
          // Always pass the resolved agent — shell mode honors it too now (so
          // a gemini project opens gemini, not claude). Extra agents pass
          // their own launchAgent + optional cliCommand override.
          agent: sessionAgent,
          cliCommand: sessionCliCommand,
        });
        return true;
      }
      case 'session-attached':
        setSessionExists(true);
        // Only agent sessions get an injected brief — shell sessions are
        // driven by the human, not the CLI, so there's nothing to prime.
        if (msg.sessionType === 'agent') {
          const resolvedAgent = sessionBriefAgent;
          setBrief({ status: 'loading' });
          fetch(`/api/projects/${project.id}/agent-brief?agent=${encodeURIComponent(resolvedAgent)}`)
            .then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
            .then((data: any) => {
              // Only paste the startup-message for new sessions. Reused
              // sessions have already seen the brief (or will pick up the
              // refreshed file on their own cadence) — don't spam them.
              pendingStartupMessage.current = msg.isNew ? (data.startup_message || null) : null;
              api.send({
                type: 'write-brief',
                slug: attachSlug,
                agent: data.agent,
                cwd: translatePath(cwd),
                brief: data.brief,
                hash: data.hash,
              });
            })
            .catch((err: Error) => setBrief({ status: 'error', message: err.message }));
        }
        return true;
      case 'brief-written': {
        setBrief({ status: 'ready', path: msg.briefPath, reason: msg.reason });
        // Paste the pointer message once the CLI has had a moment to boot.
        const startup = pendingStartupMessage.current;
        pendingStartupMessage.current = null;
        if (startup) {
          setTimeout(() => {
            const ws = paneRef.current?.getWebSocket();
            if (ws?.readyState === WebSocket.OPEN) {
              paneRef.current?.sendInput(startup);
              setTimeout(() => {
                paneRef.current?.sendInput('\r');
              }, 200);
            }
          }, 5000); // CLI launches ~1.8s in (server-side) + boot — wait long enough for it to be reading prompts
        }
        return true;
      }
      case 'brief-error':
        setBrief({ status: 'error', message: msg.message });
        return true;
      case 'session-detached':
        setSessionExists(false);
        setBrief({ status: 'idle' });
        return true;
      case 'error':
        api.write(`\r\n\x1b[31m[${msg.message}]\x1b[0m\r\n`);
        return true;
    }
  }, [cwd, project.id, project.skip_permissions, translatePath, attachSlug, isAgentSession, sessionAgent, sessionBriefAgent, sessionCliCommand]);

  const killSession = useCallback(async () => {
    try {
      const qs = isAgentSession ? '?type=agent' : '';
      await fetch(`${httpUrl}/sessions/${encodeURIComponent(attachSlug)}${qs}`, { method: 'DELETE' });
      paneRef.current?.clear();
      disconnect();
      await refreshSessionState();
    } catch { /* ignore */ }
  }, [httpUrl, attachSlug, isAgentSession, disconnect, refreshSessionState]);

  // Initial session-existence probe, plus xterm setup
  useEffect(() => { refreshSessionState(); }, [refreshSessionState]);

  // When the active session changes mid-flight (Shell↔Agent, or switching to an
  // extra agent), reconnect so the WS attach targets the new session name.
  const sessionKey = activeExtraKey ?? mode;
  const prevSessionKeyRef = useRef<string>(initialMode);
  useEffect(() => {
    if (prevSessionKeyRef.current === sessionKey) return;
    prevSessionKeyRef.current = sessionKey;
    if (paneRef.current?.getWebSocket()) {
      disconnect();
      // small delay so xterm clears and ws unwinds before reconnecting
      setTimeout(() => {
        paneRef.current?.clear();
        connect();
      }, 50);
    }
  }, [sessionKey, connect, disconnect]);

  // xterm init, ResizeObserver refit, the WebSocket lifecycle (ping/reconnect/
  // mixed-content/cert-hint) and Cmd+F search all live in <XtermPane> now.

  // Auto-connect once — as soon as the terminal URL resolves. A ref gates this
  // so repeated `connect` identity changes (from its deps) don't cause a loop.
  const hasAutoConnected = useRef(false);
  useEffect(() => {
    if (hasAutoConnected.current) return;
    // For local (no targetMachine) we need settings to have loaded; for remote
    // machines the URL comes from the machine record and is always available.
    if (!targetMachine && !localTerminalUrl) return;
    hasAutoConnected.current = true;
    connect();
  }, [localTerminalUrl, targetMachine, connect]);

  // Refit terminal when the queue panel toggles or fullscreen flips. We need
  // the timeout because the layout transition runs in the next frame.
  useEffect(() => {
    const t = setTimeout(() => paneRef.current?.fit(), 80);
    return () => clearTimeout(t);
  }, [panelOpen, isFullscreen, showPage]);

  // Esc exits fullscreen — shared guard from XtermPane (ignores Esc aimed at
  // the terminal itself, which vim/Claude Code TUIs need).
  useEscExitsFullscreen(isFullscreen, () => setIsFullscreen(false));

  const statusLabel = {
    idle: 'Idle',
    connecting: 'Connecting…',
    connected: 'Connected',
    disconnected: 'Disconnected',
    error: 'Error',
    unreachable: 'Unreachable',
  }[status];
  const statusColor = {
    idle: 'text-gray-500',
    connecting: 'text-yellow-400',
    connected: 'text-green-400',
    disconnected: 'text-gray-400',
    error: 'text-red-400',
    unreachable: 'text-orange-400',
  }[status];
  const dotColor = {
    idle: 'bg-gray-500',
    connecting: 'bg-yellow-400 animate-pulse',
    connected: 'bg-green-400',
    disconnected: 'bg-gray-500',
    error: 'bg-red-400',
    unreachable: 'bg-orange-400',
  }[status];

  const machineLabel = targetMachine
    ? (onCodeMachine ? `${targetMachine.display_name} · local` : `Remote: ${targetMachine.display_name}`)
    : 'Local';
  const sessionLabel = activeExtra
    ? `lp-agent-${project.slug}-${activeExtra.key}`
    : mode === 'agent' ? `lp-agent-${project.slug}` : `lp-${project.slug}`;
  const agentCliLabel = isAgentSession
    ? sessionCliCommand
      || (sessionAgent === 'codex' ? 'codex'
        : sessionAgent === 'gemini' ? 'gemini'
        : sessionAgent === 'ollama' ? 'ollama run'
        : 'claude --dangerously-skip-permissions')
    : null;

  // Board agents offered by the + picker, mapped to ExtraAgent. Unknown
  // providers fall back to the claude brief variant so context injection works.
  const boardAgentChoices: ExtraAgent[] = (boardAgents as any[])
    .filter((a: any) => a.enabled)
    .map((a: any) => {
      const provider = (a.provider || 'claude').toString().toLowerCase();
      return {
        key: `board-${a.id}`,
        label: a.name,
        launchAgent: provider,
        briefAgent: BRIEF_AGENTS.includes(provider) ? provider : 'claude',
        cliCommand: a.cli_command || undefined,
      };
    });

  const addExtraAgent = (choice: ExtraAgent) => {
    setExtraAgents(prev => (prev.some(p => p.key === choice.key) ? prev : [...prev, choice]));
    setActiveExtraKey(choice.key);
    setPickerOpen(false);
  };

  const removeExtraAgent = (key: string) => {
    setExtraAgents(prev => prev.filter(p => p.key !== key));
    if (activeExtraKey === key) setActiveExtraKey(null);
  };

  // When the page preview is open (and not already fullscreen) break the terminal
  // out of the page's max-w-7xl container so it spans the full viewport width —
  // splitting that in half keeps the terminal roughly its normal size rather than
  // shrinking it to half the column.
  // A secure (https) marshal page can't embed an http:// dev server directly
  // (mixed content), except localhost/127.0.0.1 which browsers treat as secure.
  const wouldBeMixedContent =
    window.location.protocol === 'https:' &&
    pageUrl.startsWith('http://') &&
    !pageUrl.includes('localhost') &&
    !pageUrl.includes('127.0.0.1');
  // The terminal server is already reachable from this https page over the same
  // trusted origin, so it can reverse-proxy the dev page (GET /preview?target=…),
  // sidestepping mixed content. Only usable when that origin is itself https.
  const canProxyPreview = httpUrl.startsWith('https://');
  // An isolated project's dev page lives on the FLEET HOST's loopback (127.0.0.1:<rand>),
  // not the browser's machine — so a direct embed only works when the browser IS that host
  // (local http terminal server). Whenever we reach the box over an https terminal server
  // (tunnel/remote), the embed must go through the server-side /preview proxy.
  const needsIsolatedProxy = !!project.isolated && pageUrl.includes('127.0.0.1') && canProxyPreview;
  // What the iframe actually loads: the proxied URL when a direct embed would be
  // blocked and we have an https terminal server to proxy through, else the page.
  const iframeSrc =
    (needsIsolatedProxy || (wouldBeMixedContent && canProxyPreview))
      ? `${httpUrl.replace(/\/$/, '')}/preview?target=${btoa(pageUrl)}`
      : pageUrl;
  // Only fall back to the explainer when we genuinely can't render the preview.
  const pageIsMixedContent = wouldBeMixedContent && !canProxyPreview;

  const breakoutStyle: React.CSSProperties | undefined =
    showPage && !isFullscreen
      ? { width: '100vw', position: 'relative', left: '50%', right: '50%', marginLeft: '-50vw', marginRight: '-50vw', paddingLeft: '1rem', paddingRight: '1rem' }
      : undefined;

  return (
    <div
      style={breakoutStyle}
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
          {project.isolated ? (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/40 text-emerald-300 border border-emerald-500/30 uppercase tracking-wider"
              title={`Isolated container (${project.isolation_mode || 'userspace'}) — this session can only see this project's files`}
            >
              Isolated
            </span>
          ) : null}
          <div className="text-xs text-gray-400 truncate">
            <span className="text-gray-500">{machineLabel}</span>
            <span className="text-gray-700 mx-1.5">·</span>
            <span className="font-mono">{sessionLabel}</span>
            {sessionExists === true && (
              <span className="ml-2 text-[10px] text-green-400/80 uppercase tracking-wider">reused</span>
            )}
            {sessionExists === false && status === 'connected' && (
              <span className="ml-2 text-[10px] text-indigo-300/80 uppercase tracking-wider">new</span>
            )}
            {mode === 'agent' && brief.status === 'loading' && (
              <span className="ml-2 text-[10px] text-gray-500 uppercase tracking-wider" title="Loading compressed project context…">ctx…</span>
            )}
            {mode === 'agent' && brief.status === 'ready' && (
              <span
                className="ml-2 text-[10px] text-cyan-400/80 uppercase tracking-wider cursor-help"
                title={`Compressed project context written to ${brief.path} (${brief.reason}). The agent was pointed at this file on startup.`}
              >
                ctx ✓
              </span>
            )}
            {mode === 'agent' && brief.status === 'error' && (
              <span
                className="ml-2 text-[10px] text-amber-400/80 uppercase tracking-wider cursor-help"
                title={`Context injection failed: ${brief.message || 'unknown error'}. Agent will still work but has to scan the repo.`}
              >
                ctx !
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Mode pill toggle */}
          <div className="flex items-center rounded bg-gray-800 p-0.5 text-[10px] relative">
            <button
              onClick={() => { setActiveExtraKey(null); setMode('shell'); }}
              className={`px-2 py-0.5 rounded transition-colors ${
                mode === 'shell' && !activeExtraKey ? 'bg-gray-700 text-white' : 'text-gray-400 hover:text-gray-200'
              }`}
              title="Interactive shell (lp-<slug>) — claude launches with your normal permission prompts"
            >
              Shell
            </button>
            <button
              onClick={() => { setActiveExtraKey(null); setMode('agent'); }}
              className={`px-2 py-0.5 rounded transition-colors ${
                mode === 'agent' && !activeExtraKey ? 'bg-cyan-700/40 text-cyan-200 border border-cyan-500/40' : 'text-gray-400 hover:text-gray-200'
              }`}
              title="Autonomous agent (lp-agent-<slug>) — claude launches with --dangerously-skip-permissions"
            >
              Agent
            </button>
            {/* Extra agent pills — each its own lp-agent-<slug>-<key> session */}
            {extraAgents.map(a => (
              <span
                key={a.key}
                className={`group flex items-center rounded transition-colors ${
                  activeExtraKey === a.key ? 'bg-cyan-700/40 text-cyan-200 border border-cyan-500/40' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <button
                  onClick={() => setActiveExtraKey(a.key)}
                  className="pl-2 pr-1 py-0.5 max-w-[120px] truncate"
                  title={`Agent session lp-agent-${project.slug}-${a.key} (${a.cliCommand || a.launchAgent})`}
                >
                  {a.label}
                </button>
                <button
                  onClick={() => removeExtraAgent(a.key)}
                  className="pr-1.5 pl-0.5 py-0.5 text-gray-500 hover:text-red-300 opacity-60 group-hover:opacity-100"
                  title="Remove this agent pill (does not kill the tmux session — use Kill session for that)"
                >
                  ×
                </button>
              </span>
            ))}
            {/* + button → LLM picker */}
            <button
              onClick={() => setPickerOpen(o => !o)}
              className={`px-1.5 py-0.5 rounded transition-colors ${
                pickerOpen ? 'bg-indigo-600/30 text-indigo-200' : 'text-gray-400 hover:text-gray-200'
              }`}
              title="Spin up another agent — pick which LLM to use"
              aria-label="Add agent"
            >
              +
            </button>
            {pickerOpen && (
              <>
                {/* click-away backdrop */}
                <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-50 w-52 max-h-80 overflow-y-auto rounded-lg border border-gray-700 bg-gray-900 shadow-xl py-1 text-xs">
                  <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-gray-500">Generic</div>
                  {BUILTIN_AGENT_CHOICES.map(choice => (
                    <button
                      key={choice.key}
                      onClick={() => addExtraAgent(choice)}
                      className="w-full text-left px-3 py-1.5 text-gray-300 hover:bg-gray-800 transition-colors"
                    >
                      {choice.label}
                    </button>
                  ))}
                  {boardAgentChoices.length > 0 && (
                    <>
                      <div className="px-3 py-1 mt-1 text-[10px] uppercase tracking-wider text-gray-500 border-t border-gray-800">Board Agents</div>
                      {boardAgentChoices.map(choice => (
                        <button
                          key={choice.key}
                          onClick={() => addExtraAgent(choice)}
                          className="w-full text-left px-3 py-1.5 text-gray-300 hover:bg-gray-800 transition-colors truncate"
                          title={`${choice.label} (${choice.launchAgent})`}
                        >
                          {choice.label} <span className="text-gray-600">({choice.launchAgent})</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          {(status === 'disconnected' || status === 'error' || status === 'unreachable' || status === 'idle') && (
            <button
              onClick={connect}
              className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
            >
              {status === 'error' || status === 'unreachable' ? 'Retry' : 'Connect'}
            </button>
          )}
          {status === 'connected' && (
            <button
              onClick={disconnect}
              className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
            >
              Disconnect
            </button>
          )}
          {sessionExists && (
            <button
              onClick={killSession}
              className="text-xs px-2 py-1 rounded bg-red-900/40 hover:bg-red-900/60 text-red-300 border border-red-900/50 transition-colors"
              title="Kill the tmux session — any work inside it will be lost"
            >
              Kill session
            </button>
          )}
          <button
            onClick={() => setPanelOpen(o => !o)}
            className={`text-xs px-2 py-1 rounded transition-colors ${
              panelOpen ? 'bg-indigo-600/20 text-indigo-300' : 'bg-gray-800 text-gray-400 hover:text-gray-300'
            }`}
            title="Toggle execution queue"
          >
            Queue
          </button>
          <button
            onClick={() => setShowPage(o => !o)}
            className={`text-xs px-2 py-1 rounded transition-colors ${
              showPage ? 'bg-emerald-600/20 text-emerald-300' : 'bg-gray-800 text-gray-400 hover:text-gray-300'
            }`}
            title={showPage ? 'Hide the live page preview' : `Show the project's running page (${defaultPageUrl}) side-by-side`}
          >
            {showPage ? 'Hide page' : 'Show page'}
          </button>
          <button
            onClick={() => sendPagifyToWebSocket(paneRef.current?.getWebSocket())}
            disabled={status !== 'connected'}
            className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors disabled:opacity-40"
            title="Ask the agent to turn its last output into a self-contained HTML page"
          >
            get pagify
          </button>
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

      {/* Error banner */}
      {errorMsg && (
        <div className="px-3 py-2 bg-red-950/40 border-x border-red-900/50 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Terminal (+ queue sidebar) and, when enabled, the live page preview side-by-side */}
      <div className="flex-1 flex min-h-0 gap-2">
        {/* Terminal column */}
        <div className="flex-1 min-w-0 flex min-h-0 rounded-b-lg overflow-hidden border border-gray-800 border-t-0">
          <XtermPane
            ref={paneRef}
            wsUrl={wsUrl}
            autoConnect={false}
            isRemote={targetMachine !== null}
            keepErrorStatusOnClose
            fontSize={13}
            className="flex-1 bg-[#0a0a0f] overflow-hidden min-w-0"
            style={{ minHeight: 280 }}
            onStatus={(s) => setStatus(s)}
            onOpen={() => { attached.current = false; }}
            onMessage={handleSocketMessage}
            onBlocked={(url) => {
              setErrorMsg(`Cannot connect to ${url} from an HTTPS page. Access marshal over http://localhost, or serve the terminal over wss://.`);
            }}
            onSocketError={() => {
              const target = targetMachine?.display_name || 'local terminal server';
              setErrorMsg(`Failed to connect to ${target} at ${wsUrl}. Is the terminal server running on that machine?`);
            }}
          />
          {panelOpen && (
            <TerminalQueueSidebar
              project={{
                id: project.id,
                slug: project.slug,
                name: project.name,
                icon: project.icon,
                auto_run: project.auto_run,
              }}
              canExecute={status === 'connected'}
              onExecuteText={executeText}
              onQueueText={queueText}
              onClose={() => setPanelOpen(false)}
            />
          )}
        </div>

        {/* Live page preview column */}
        {showPage && (
          <div className="flex-1 min-w-0 flex flex-col min-h-0 rounded-b-lg overflow-hidden border border-gray-800 border-t-0 bg-gray-900">
            {/* Mini address bar */}
            <div className="flex items-center gap-1.5 px-2 py-1.5 bg-gray-900 border-b border-gray-800">
              <button
                onClick={() => setIframeNonce(n => n + 1)}
                title="Reload preview"
                className="text-xs px-1.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors shrink-0"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              </button>
              <input
                value={pageInput}
                onChange={e => { pageUrlEdited.current = true; setPageInput(e.target.value); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); pageUrlEdited.current = true; setPageUrl(pageInput.trim() || defaultPageUrl); setIframeNonce(n => n + 1); } }}
                spellCheck={false}
                autoComplete="off"
                className="flex-1 min-w-0 bg-gray-800 rounded px-2 py-1 text-xs text-gray-200 font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <a
                href={pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open in a new tab"
                className="text-xs px-1.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors shrink-0"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>
              <button
                onClick={() => setShowPage(false)}
                title="Close preview"
                className="text-xs px-1.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors shrink-0"
              >
                ×
              </button>
            </div>
            {pageIsMixedContent ? (
              <div className="flex-1 flex items-center justify-center p-4 text-center bg-[#0a0a0f]">
                <p className="text-xs text-amber-300/90 max-w-xs">
                  This page (<code className="text-amber-200">{pageUrl}</code>) is served over <code>http://</code>, which a secure (https) marshal tab can’t embed.
                  Normally marshal proxies it through the terminal server, but that server isn’t reachable over <code>https</code> (<code className="text-gray-300">{httpUrl}</code>).
                  Run the terminal server with TLS, open marshal over <code className="text-gray-300">http://localhost</code>, or{' '}
                  <a href={pageUrl} target="_blank" rel="noopener noreferrer" className="underline text-emerald-300">open the page in a new tab</a>.
                </p>
              </div>
            ) : (
              <iframe
                key={iframeNonce}
                src={iframeSrc}
                title="Live page preview"
                className="flex-1 w-full bg-white min-h-0"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              />
            )}
          </div>
        )}
      </div>

      {/* Footnote */}
      <p className="text-[10px] text-gray-600 mt-1.5 px-1">
        Session persists in tmux on {machineLabel}. Disconnect is safe — the tmux session keeps running.
        {agentCliLabel && <> Agent mode auto-launches <code className="text-gray-500">{agentCliLabel}</code> on new sessions.</>}
      </p>
    </div>
  );
}
