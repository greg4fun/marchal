import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMachines } from '../../hooks/useProjects';
import { XtermPane, XtermPaneApi, TerminalSocketStatus } from '../Shared/XtermPane';

const DEFAULT_TERMINAL_URL = 'wss://localhost:3000';
// Cap so the grid stays usable. With the trailing "+" tile this allows a 3×3.
const MAX_PANES = 8;
// Persist open panes so they survive a refresh (tmux sessions live on anyway).
const STORAGE_KEY = 'launchpad-terminals-panes';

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
  icon: string;
  slug: string;
  status: string;
  local_directory: string | null;
  skip_permissions: number;
  auto_run: number;
}

interface Pane {
  id: string;
  project: Project;
  machineId: string | null; // null = local
}

// macOS → Linux/WSL path translation (mirrors Terminal.tsx behaviour)
function translatePath(cwd: string, machine: Machine | null): string {
  if (!machine) return cwd;
  const tags: string[] = (() => { try { return JSON.parse(machine.tags || '[]'); } catch { return []; } })();
  const isLinux = tags.some(t => ['gpu', 'wsl', 'linux', 'model-training'].includes(t.toLowerCase()))
    || machine.hostname.toLowerCase().includes('power')
    || machine.hostname.toLowerCase().includes('wsl');
  if (!isLinux) return cwd;
  const macToLinux = cwd.match(/^\/Users\/([^/]+)\/(.*)/);
  if (macToLinux) return `/home/${macToLinux[1]}/${macToLinux[2]}`;
  return cwd;
}

export function TerminalsPage() {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const idCounter = useRef(0);
  const { data: machines = [] } = useMachines();

  const [projects, setProjects] = useState<Project[]>([]);
  const [localTerminalUrl, setLocalTerminalUrl] = useState<string>(DEFAULT_TERMINAL_URL);
  const [panes, setPanes] = useState<Pane[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const restoredRef = useRef(false);

  // Load the local terminal server URL from settings.
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then((settings: any[]) => {
        const url = settings.find(s => s.key === 'terminal_url')?.value;
        if (url) setLocalTerminalUrl(url);
      })
      .catch(() => {});
  }, []);

  // Load projects (browser carries the auth cookie).
  useEffect(() => {
    fetch('/api/projects')
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setProjects(data); })
      .catch(() => {})
      .finally(() => setProjectsLoaded(true));
  }, []);

  // Restore previously-open panes once projects are loaded (one-shot).
  useEffect(() => {
    if (restoredRef.current || !projectsLoaded) return;
    restoredRef.current = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved: { slug: string; machineId: string | null }[] = JSON.parse(raw);
      const restored: Pane[] = [];
      for (const s of saved.slice(0, MAX_PANES)) {
        const project = projects.find(p => p.slug === s.slug);
        if (project) restored.push({ id: `pane-${idCounter.current++}`, project, machineId: s.machineId ?? null });
      }
      if (restored.length) setPanes(restored);
    } catch { /* ignore corrupt state */ }
  }, [projectsLoaded, projects]);

  // Persist open panes (after the initial restore so we don't clobber them).
  useEffect(() => {
    if (!restoredRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(panes.map(p => ({ slug: p.project.slug, machineId: p.machineId }))));
    } catch { /* ignore */ }
  }, [panes]);

  // Track native fullscreen state so the toggle button label stays in sync.
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const urlForMachine = useCallback((machineId: string | null): string => {
    if (!machineId) return localTerminalUrl || DEFAULT_TERMINAL_URL;
    const m = (machines as Machine[]).find(x => x.id === machineId);
    return m?.terminal_url || DEFAULT_TERMINAL_URL;
  }, [machines, localTerminalUrl]);

  const machineFor = useCallback((machineId: string | null): Machine | null => {
    if (!machineId) return null;
    return (machines as Machine[]).find(x => x.id === machineId) || null;
  }, [machines]);

  const addPane = useCallback((project: Project, machineId: string | null) => {
    setPanes(prev => {
      if (prev.length >= MAX_PANES) return prev;
      return [...prev, { id: `pane-${idCounter.current++}`, project, machineId }];
    });
  }, []);

  const removePane = useCallback((id: string) => {
    setPanes(prev => prev.filter(p => p.id !== id));
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const atMax = panes.length >= MAX_PANES;
  // Lay panes out as flex rows so a partially-filled last row stretches its
  // terminals to fill the leftover horizontal space (no empty cells).
  const rowCounts = computeRowCounts(panes.length);

  const handlePick = (project: Project, machineId: string | null) => {
    addPane(project, machineId);
    setPickerOpen(false);
  };

  return (
    <div ref={containerRef} className="fixed inset-0 z-50 bg-gray-950 flex flex-col">
      {/* Top bar */}
      <div className="flex items-center justify-between px-3 h-11 border-b border-gray-800 bg-gray-950 flex-shrink-0">
        <div className="flex items-center gap-2">
          {/* Add-terminal button (top-left) */}
          <div className="relative">
            <button
              onClick={() => !atMax && setPickerOpen(o => !o)}
              disabled={atMax}
              className={`flex items-center gap-1 text-sm px-2 py-1 rounded transition-colors ${
                atMax
                  ? 'bg-gray-800/50 text-gray-600 cursor-not-allowed'
                  : pickerOpen
                  ? 'bg-indigo-600/30 text-indigo-300'
                  : 'bg-gray-800 hover:bg-gray-700 text-gray-200'
              }`}
              title={atMax ? `Max ${MAX_PANES} terminals` : 'Add terminal'}
            >
              <span className="text-base leading-none">+</span>
              <span className="text-xs">Terminal</span>
            </button>
            {pickerOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setPickerOpen(false)} />
                <div className="absolute left-0 top-full mt-1 z-20 w-72">
                  <Picker
                    projects={projects}
                    machines={machines as Machine[]}
                    onPick={handlePick}
                  />
                </div>
              </>
            )}
          </div>
          <span className="text-sm font-semibold text-white tracking-tight">Terminals</span>
          <span className="text-[11px] text-gray-500">
            {panes.length} open{atMax ? ` · max ${MAX_PANES}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleFullscreen}
            className="text-xs px-2.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
            title="Toggle browser fullscreen"
          >
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
          <button
            onClick={() => navigate('/')}
            className="text-xs px-2.5 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
            title="Close terminals"
          >
            ✕ Close
          </button>
        </div>
      </div>

      {/* Terminal area */}
      {panes.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <button
            onClick={() => setPickerOpen(true)}
            className="flex flex-col items-center justify-center text-gray-600 hover:text-indigo-400 transition-colors"
          >
            <span className="text-6xl font-thin leading-none">+</span>
            <span className="text-sm mt-3">Open a terminal</span>
          </button>
        </div>
      ) : (
        <div className="flex-1 flex flex-col gap-1 p-1 min-h-0">
          {rowCounts.map((count, rowIdx) => {
            const start = rowCounts.slice(0, rowIdx).reduce((a, b) => a + b, 0);
            const rowPanes = panes.slice(start, start + count);
            return (
              <div key={rowIdx} className="flex-1 flex gap-1 min-h-0">
                {rowPanes.map(pane => (
                  <TerminalPane
                    key={pane.id}
                    pane={pane}
                    terminalUrl={urlForMachine(pane.machineId)}
                    cwd={translatePath(pane.project.local_directory || '', machineFor(pane.machineId))}
                    machineName={machineFor(pane.machineId)?.display_name || null}
                    onClose={() => removePane(pane.id)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Distribute N panes into balanced rows, filling earlier rows first so a
// partial row sits at the bottom (e.g. 3 → [2,1], 5 → [3,2], 7 → [3,2,2]).
function computeRowCounts(n: number): number[] {
  if (n <= 0) return [];
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const base = Math.floor(n / rows);
  const rem = n % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < rem ? 1 : 0));
}

// ─── A single terminal pane ────────────────────────────────

type ConnectionStatus = TerminalSocketStatus;

function TerminalPane({ pane, terminalUrl, cwd, machineName, onClose }: {
  pane: Pane;
  terminalUrl: string;
  cwd: string;
  machineName: string | null;
  onClose: () => void;
}) {
  const paneRef = useRef<XtermPaneApi>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');

  const statusDot = {
    connecting: 'bg-yellow-400 animate-pulse',
    connected: 'bg-green-400',
    disconnected: 'bg-gray-500',
    error: 'bg-red-400',
  }[status];

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0a0a0f] border border-gray-800 rounded-lg overflow-hidden">
      {/* Pane header */}
      <div className="flex items-center justify-between px-2 h-7 bg-gray-900 border-b border-gray-800 flex-shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${statusDot}`} />
          <span className="text-[11px] flex-shrink-0">{pane.project.icon || '>'}</span>
          <span className="text-[11px] text-gray-300 truncate">{pane.project.name}</span>
          {machineName && (
            <span className="text-[10px] text-indigo-400/80 truncate flex-shrink-0">· {machineName}</span>
          )}
        </div>
        <button
          onClick={onClose}
          className="text-gray-600 hover:text-red-400 transition-colors flex-shrink-0 px-1"
          title="Close this pane — the tmux session keeps running"
        >
          ✕
        </button>
      </div>
      <XtermPane
        // terminalUrl/cwd/slug are fixed for a pane's lifetime; remount if they change.
        key={`${terminalUrl}|${cwd}|${pane.project.slug}|${pane.project.skip_permissions}`}
        ref={paneRef}
        wsUrl={terminalUrl}
        isRemote={!!machineName}
        fontSize={12}
        className="flex-1 min-h-0 overflow-hidden"
        onStatus={setStatus}
        onMessage={(msg, api) => {
          if (msg.type === 'ready') {
            api.send({
              type: 'attach',
              slug: pane.project.slug,
              cwd,
              cols: api.cols() || 100,
              rows: api.rows() || 28,
              skipPermissions: !!pane.project.skip_permissions,
            });
            return true;
          }
          // 'error' falls through to XtermPane's default red [Error: …] write.
        }}
        onBlocked={(url, api) => api.write(`\r\n\x1b[31m[Mixed Content] Cannot reach ${url} from HTTPS.\x1b[0m\r\n`)}
      />
    </div>
  );
}

// ─── Project / machine picker dropdown (anchored to the + button) ──

function Picker({ projects, machines, onPick }: {
  projects: Project[];
  machines: Machine[];
  onPick: (project: Project, machineId: string | null) => void;
}) {
  const [machineId, setMachineId] = useState<string | null>(null);
  const withPath = projects.filter(p => p.local_directory);

  return (
    <div className="flex flex-col max-h-[70vh] border border-gray-700 rounded-lg bg-gray-900 shadow-2xl overflow-hidden">
      <div className="px-3 h-8 flex items-center border-b border-gray-800 flex-shrink-0">
        <span className="text-xs font-semibold text-gray-300">New terminal</span>
      </div>

      {/* Machine selector */}
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-gray-800 flex-shrink-0 overflow-x-auto">
        <button
          onClick={() => setMachineId(null)}
          className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap transition-colors ${
            machineId === null ? 'bg-indigo-600/30 text-indigo-300' : 'text-gray-400 hover:bg-gray-800'
          }`}
        >
          Local
        </button>
        {machines.map(m => (
          <button
            key={m.id}
            onClick={() => setMachineId(m.id)}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] whitespace-nowrap transition-colors ${
              machineId === m.id ? 'bg-indigo-600/30 text-indigo-300' : 'text-gray-400 hover:bg-gray-800'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${m.status === 'online' ? 'bg-green-400' : 'bg-gray-600'}`} />
            {m.display_name}
          </button>
        ))}
      </div>

      {/* Project list */}
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
        {withPath.length === 0 && (
          <p className="text-xs text-gray-600 px-2 py-3 text-center">
            No projects with a local path. Set one in a project's settings first.
          </p>
        )}
        {withPath.map(p => (
          <button
            key={p.id}
            onClick={() => onPick(p, machineId)}
            className="w-full text-left px-2 py-1.5 rounded text-xs text-gray-300 hover:bg-gray-800 transition-colors flex items-center gap-1.5"
          >
            <span className="flex-shrink-0">{p.icon || '>'}</span>
            <span className="truncate">{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
