import { useEffect, useRef, useState, useCallback } from 'react';
import { defaultTerminalUrl } from '../../lib/api';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useMachines, useUpdateSyncState } from '../../hooks/useProjects';
import { sendPagifyToWebSocket } from '../../lib/pagify';
import { XtermPane, XtermPaneApi, TerminalSocketStatus } from '../Shared/XtermPane';

const DEFAULT_TERMINAL_URL = defaultTerminalUrl();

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

interface TmuxSession {
  name: string;
  slug: string;
  type: 'interactive' | 'agent';
  attached: number;
  activity: string;
  path: string;
}

interface Prompt {
  id: string;
  title: string;
  prompt_md: string;
  status: string;
  execution_mode: string;
  task_ids: string;
  created_at: string;
  last_executed_at: string | null;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  energy_required: string;
}

type ConnectionStatus = TerminalSocketStatus;

export function TerminalPage() {
  const paneRef = useRef<XtermPaneApi>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<TmuxSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [terminalUrl, setTerminalUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [panelOpen, setPanelOpen] = useState(true);
  const [executing, setExecuting] = useState<string | null>(null);
  const qc = useQueryClient();

  // Fleet state
  const { data: machines = [] } = useMachines();
  const [activeMachineId, setActiveMachineId] = useState<string | null>(null); // null = local
  const hasFleet = machines.length > 0;
  const localTerminalUrlRef = useRef<string | null>(null); // stash the original local URL
  const sessionPollTimer = useRef<ReturnType<typeof setInterval>>();
  const pendingAttach = useRef<{ slug: string; cwd: string; skipPermissions?: boolean } | null>(null);

  // Load terminal URL from settings
  useEffect(() => {
    fetch('/api/settings')
      .then(r => r.json())
      .then((settings: any[]) => {
        const urlSetting = settings.find(s => s.key === 'terminal_url');
        const url = urlSetting?.value || DEFAULT_TERMINAL_URL;
        setTerminalUrl(url);
        localTerminalUrlRef.current = url;
      })
      .catch(() => { setTerminalUrl(DEFAULT_TERMINAL_URL); localTerminalUrlRef.current = DEFAULT_TERMINAL_URL; });
  }, []);

  const getWsUrl = useCallback(() => terminalUrl || DEFAULT_TERMINAL_URL, [terminalUrl]);
  const getHttpUrl = useCallback(() => {
    const url = terminalUrl || DEFAULT_TERMINAL_URL;
    if (url.startsWith('wss://')) return url.replace(/^wss:\/\//, 'https://');
    return url.replace(/^ws:\/\//, 'http://');
  }, [terminalUrl]);

  // Fetch ALL projects from the main API (browser has auth cookie)
  const refreshProjects = useCallback(() => {
    fetch('/api/projects')
      .then(r => r.json())
      .then((data: any) => {
        if (Array.isArray(data)) setProjects(data);
      })
      .catch(() => {});
  }, []);

  // Fetch tmux sessions from terminal server
  const refreshSessions = useCallback(() => {
    if (!terminalUrl) return;
    const httpUrl = getHttpUrl();
    // Skip fetch if HTTPS page trying to hit HTTP remote (mixed content)
    if (window.location.protocol === 'https:' && httpUrl.startsWith('http://') && !httpUrl.includes('localhost') && !httpUrl.includes('127.0.0.1')) {
      return;
    }
    fetch(`${httpUrl}/sessions`)
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setSessions(data); })
      .catch(() => setSessions([]));
  }, [terminalUrl, getHttpUrl]);

  // Fetch prompts + tasks for active project
  const activeProject = projects.find(p => p.slug === activeSession);
  useEffect(() => {
    if (!activeProject) { setPrompts([]); setTasks([]); return; }
    fetch(`/api/projects/${activeProject.id}/command-prompts`)
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setPrompts(data); })
      .catch(() => setPrompts([]));
    fetch(`/api/projects/${activeProject.id}/tasks`)
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setTasks(data); })
      .catch(() => setTasks([]));
  }, [activeProject?.id]);

  useEffect(() => {
    refreshProjects();
    refreshSessions();
  }, [refreshProjects, refreshSessions]);

  // Poll sessions every 5s
  useEffect(() => {
    sessionPollTimer.current = setInterval(refreshSessions, 5000);
    return () => clearInterval(sessionPollTimer.current);
  }, [refreshSessions]);

  // Send input to the terminal PTY
  const sendInput = useCallback((data: string) => {
    paneRef.current?.sendInput(data);
  }, []);

  // Execute: paste content into the terminal then submit
  // Claude Code uses bracketed paste mode — send text first, Enter after a delay
  const executeText = useCallback((id: string, text: string) => {
    if (!activeSession) return;
    setExecuting(id);
    sendInput(text);
    setTimeout(() => {
      sendInput('\r');
      setExecuting(null);
    }, 200);
  }, [activeSession, sendInput]);

  // Queue: paste content into the terminal WITHOUT submitting, so multiple
  // tasks can be stacked in the input before the user presses Enter.
  // Trailing \n inserts a newline in Claude Code's input (Ctrl+J) without running.
  const queueText = useCallback((id: string, text: string) => {
    if (!activeSession) return;
    setExecuting(id);
    sendInput(text + '\n');
    setTimeout(() => setExecuting(null), 200);
  }, [activeSession, sendInput]);

  // Once a task has been handed to the terminal, mark it done so it leaves the queue
  const markTaskDone = useCallback((taskId: string) => {
    fetch(`/api/tasks/${taskId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    }).then(() => {
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: 'done' } : t));
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['today-tasks'] });
    }).catch(() => {});
  }, [qc]);

  // Scan a project: terminal server reads files → browser sends to API
  const scanProject = useCallback(async (projectId: string, localDirectory: string) => {
    if (!terminalUrl) return;
    const project = projects.find(p => p.id === projectId);
    const label = project ? `${project.icon || '>'} ${project.name}` : projectId;
    setScanning(projectId);

    const write = (text: string) => paneRef.current?.write(text);
    write(`\r\n\x1b[36m━━━ Scanning ${label} ━━━\x1b[0m\r\n`);
    write(`\x1b[90m  dir: ${localDirectory}\x1b[0m\r\n`);

    try {
      write(`\x1b[90m  Reading local files...\x1b[0m\r\n`);
      const scanRes = await fetch(`${getHttpUrl()}/scan-dir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: localDirectory }),
      });
      const scanData = await scanRes.json();

      if (scanData.error) {
        write(`\x1b[31m  Error: ${scanData.error}\x1b[0m\r\n`);
        setScanning(null);
        return;
      }

      const fileCount = scanData.specs?.length || 0;
      write(`\x1b[32m  Found ${fileCount} markdown file${fileCount !== 1 ? 's' : ''}\x1b[0m\r\n`);

      if (scanData.specs?.length) {
        for (const spec of scanData.specs.slice(0, 15)) {
          write(`\x1b[90m    ${spec.file_path} (${formatSize(spec.size_bytes)})\x1b[0m\r\n`);
        }
        if (scanData.specs.length > 15) {
          write(`\x1b[90m    ... and ${scanData.specs.length - 15} more\x1b[0m\r\n`);
        }

        write(`\x1b[90m  Syncing to cloud...\x1b[0m\r\n`);
        await fetch(`/api/projects/${projectId}/local-specs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ specs: scanData.specs }),
        });
        write(`\x1b[32m  ✓ Synced ${fileCount} files\x1b[0m\r\n`);
      } else {
        write(`\x1b[33m  No markdown files found in this directory\x1b[0m\r\n`);
      }
    } catch (err: any) {
      write(`\x1b[31m  Scan failed: ${err.message}\x1b[0m\r\n`);
    }
    write(`\x1b[36m━━━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m\r\n`);
    setScanning(null);
  }, [terminalUrl, getHttpUrl, projects]);

  const connect = useCallback(() => {
    paneRef.current?.connect();
  }, []);

  const disconnect = useCallback(() => {
    paneRef.current?.disconnect();
    setActiveSession(null);
  }, []);

  // Translate macOS paths to Linux paths for WSL/Linux machines only
  const translatePath = useCallback((cwd: string): string => {
    if (!activeMachineId) return cwd; // local machine, no translation
    const machine = machines.find((m: Machine) => m.id === activeMachineId);
    if (!machine) return cwd;
    // Only translate for machines that are likely Linux/WSL
    // Check tags for indicators like 'gpu', 'wsl', 'linux', or hostname patterns
    const tags: string[] = (() => { try { return JSON.parse(machine.tags || '[]'); } catch { return []; } })();
    const isLinux = tags.some(t => ['gpu', 'wsl', 'linux', 'model-training'].includes(t.toLowerCase()))
      || machine.hostname.toLowerCase().includes('power')
      || machine.hostname.toLowerCase().includes('wsl');
    if (!isLinux) return cwd; // macOS remote — same path structure
    // e.g. /Users/<name>/... → /home/<name>/...
    const macToLinux = cwd.match(/^\/Users\/([^/]+)\/(.*)/);
    if (macToLinux) {
      return `/home/${macToLinux[1]}/${macToLinux[2]}`;
    }
    return cwd;
  }, [activeMachineId, machines]);

  const attachToSession = useCallback((slug: string, cwd: string, skipPermissions?: boolean) => {
    const pane = paneRef.current;
    const translatedCwd = translatePath(cwd);
    const ws = pane?.getWebSocket();
    if (!pane || !ws || ws.readyState !== WebSocket.OPEN) {
      pendingAttach.current = { slug, cwd: translatedCwd, skipPermissions };
      return;
    }
    pane.clear();
    const cols = pane.cols() || 120;
    const rows = pane.rows() || 30;
    pane.send({ type: activeSession ? 'switch-session' : 'attach', slug, cwd: translatedCwd, cols, rows, skipPermissions });
  }, [activeSession, translatePath]);

  // Restore the last session from localStorage. Returns true when the restore is
  // settled (attached, nothing to restore, or a definitive miss with projects
  // loaded); false when projects haven't arrived yet and we should retry later.
  const tryRestoreSession = useCallback((): boolean => {
    const lastSession = localStorage.getItem('marshal-terminal-session');
    if (!lastSession) return true;
    try {
      const { slug, cwd } = JSON.parse(lastSession);
      const p = projects.find(pr => pr.slug === slug && pr.local_directory === cwd);
      if (p) { attachToSession(slug, cwd, !!p.skip_permissions); return true; }
      return projects.length > 0;
    } catch { return true; /* invalid */ }
  }, [projects, attachToSession]);

  // If 'ready' arrived before the projects list loaded, retry the restore once
  // projects are available (previously this worked because the socket was
  // recreated whenever the projects list changed).
  const restorePendingRef = useRef(false);
  useEffect(() => {
    if (!restorePendingRef.current || projects.length === 0) return;
    if (status !== 'connected' || activeSession) return;
    restorePendingRef.current = false;
    tryRestoreSession();
  }, [projects, status, activeSession, tryRestoreSession]);

  // Server messages beyond output/pong — attach choreography lives here.
  const handleSocketMessage = useCallback((msg: any): boolean | void => {
    switch (msg.type) {
      case 'ready':
        if (msg.sessions) setSessions(msg.sessions);
        if (pendingAttach.current) {
          const { slug, cwd, skipPermissions } = pendingAttach.current;
          pendingAttach.current = null;
          attachToSession(slug, cwd, skipPermissions);
        } else if (!tryRestoreSession()) {
          restorePendingRef.current = true;
        }
        return true;
      case 'session-attached':
        setActiveSession(msg.session);
        localStorage.setItem('marshal-terminal-session', JSON.stringify({ slug: msg.session, cwd: msg.cwd }));
        refreshSessions();
        return true;
      case 'session-detached':
        setActiveSession(null);
        return true;
      // 'error' falls through to XtermPane's default red [Error: …] write.
    }
  }, [attachToSession, tryRestoreSession, refreshSessions]);

  const killSession = useCallback(async (slug: string) => {
    try {
      await fetch(`${getHttpUrl()}/sessions/${encodeURIComponent(slug)}`, { method: 'DELETE' });
      refreshSessions();
      if (activeSession === slug) {
        setActiveSession(null);
      }
    } catch { /* ignore */ }
  }, [getHttpUrl, refreshSessions, activeSession]);

  // Refit terminal when panel toggles
  useEffect(() => {
    setTimeout(() => paneRef.current?.fit(), 50);
  }, [panelOpen]);

  // Split projects: with path vs without
  const withPath = projects.filter(p => p.local_directory);
  const withoutPath = projects.filter(p => !p.local_directory);

  const statusColor = {
    connecting: 'text-yellow-400',
    connected: 'text-green-400',
    disconnected: 'text-gray-500',
    error: 'text-red-400',
  }[status];

  const statusDot = {
    connecting: 'bg-yellow-400 animate-pulse',
    connected: 'bg-green-400',
    disconnected: 'bg-gray-500',
    error: 'bg-red-400',
  }[status];

  const activePrompts = prompts.filter(p => p.status !== 'completed' && p.status !== 'executing' && p.status !== 'failed');
  const activeTasks = tasks.filter(t => t.status !== 'done');
  const panelItemCount = activePrompts.length + activeTasks.length;
  const hasPanelItems = panelItemCount > 0;

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      {/* Machine tab bar */}
      {hasFleet && (
        <div className="flex items-center gap-1 px-2 py-1.5 bg-gray-900 border border-gray-800 rounded-t-lg border-b-0">
          {/* Local machine tab */}
          <button
            onClick={() => {
              if (activeMachineId === null) return;
              setActiveMachineId(null);
              disconnect();
              setTerminalUrl(localTerminalUrlRef.current || DEFAULT_TERMINAL_URL);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-t text-xs font-medium transition-colors ${
              activeMachineId === null
                ? 'bg-gray-800 text-white border-t border-x border-gray-700'
                : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${status === 'connected' && activeMachineId === null ? 'bg-green-400' : 'bg-gray-500'}`} />
            Local
          </button>
          {/* Remote machine tabs */}
          {machines.map((m: Machine) => {
            const isActive = activeMachineId === m.id;
            const isOnline = m.status === 'online';
            return (
              <button
                key={m.id}
                onClick={() => {
                  if (activeMachineId === m.id) return;
                  setActiveMachineId(m.id);
                  disconnect();
                  setTerminalUrl(m.terminal_url);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-t text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-gray-800 text-white border-t border-x border-gray-700'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/50'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-green-400' : 'bg-gray-600'}`} />
                {m.display_name}
              </button>
            );
          })}
        </div>
      )}

      {/* Toolbar */}
      <div className={`flex items-center justify-between px-3 py-2 bg-gray-900 border border-gray-800 gap-2 ${hasFleet ? '' : 'rounded-t-lg'}`}>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${statusDot}`} />
            <span className={`text-xs font-medium ${statusColor}`}>
              {status === 'connecting' ? 'Connecting...' : status === 'connected' ? (activeSession ? `${activeProject?.icon || ''} ${activeProject?.name || activeSession}` : 'Connected') : status === 'error' ? 'Server offline' : 'Disconnected'}
            </span>
          </div>
          {(status === 'disconnected' || status === 'error') && (
            <button onClick={connect} className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors">
              Reconnect
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {activeSession && hasPanelItems && (
            <button
              onClick={() => setPanelOpen(!panelOpen)}
              className={`text-xs px-2 py-1 rounded transition-colors ${
                panelOpen ? 'bg-indigo-600/20 text-indigo-300' : 'bg-gray-800 text-gray-400 hover:text-gray-300'
              }`}
            >
              Queue ({panelItemCount})
            </button>
          )}
          <button
            onClick={() => sendPagifyToWebSocket(paneRef.current?.getWebSocket())}
            disabled={status !== 'connected' || !activeSession}
            className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors disabled:opacity-40"
            title="Ask the agent to turn its last output into a self-contained HTML page"
          >
            get pagify
          </button>
          <span className="text-[10px] text-gray-600 hidden lg:inline font-mono">{terminalUrl || DEFAULT_TERMINAL_URL}</span>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Session sidebar */}
        <div className="w-48 sm:w-56 bg-gray-900 border-l border-b border-gray-800 overflow-y-auto flex-shrink-0">
          <div className="p-2 space-y-1">
            {/* Projects with local_directory */}
            <div className="text-[10px] uppercase tracking-wider text-gray-600 font-semibold px-2 py-1">Projects</div>
            {withPath.length === 0 && withoutPath.length === 0 && (
              <p className="text-xs text-gray-600 px-2 py-2">No projects yet</p>
            )}
            {withPath.map(p => {
              const hasSession = sessions.some(s => s.slug === p.slug);
              const isActive = activeSession === p.slug;
              return (
                <div key={p.id} className="group">
                  <button
                    onClick={() => attachToSession(p.slug, p.local_directory!, !!p.skip_permissions)}
                    disabled={status !== 'connected'}
                    className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                        : hasSession
                        ? 'text-green-300 hover:bg-gray-800'
                        : 'text-gray-300 hover:bg-gray-800'
                    } disabled:opacity-40`}
                  >
                    <span className="flex-shrink-0">{p.icon || '>'}</span>
                    <span className="truncate flex-1">{p.name}</span>
                    {hasSession && (
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isActive ? 'bg-indigo-400' : 'bg-green-400'}`} />
                    )}
                  </button>
                  {/* Action buttons on hover */}
                  <div className="hidden group-hover:flex items-center gap-1 px-2 pb-1">
                    <button
                      onClick={() => scanProject(p.id, p.local_directory!)}
                      disabled={scanning === p.id}
                      className="text-[10px] text-gray-500 hover:text-blue-400 transition-colors"
                      title="Scan local files"
                    >
                      {scanning === p.id ? 'scanning...' : 'scan'}
                    </button>
                    {hasSession && !isActive && (
                      <button
                        onClick={() => killSession(p.slug)}
                        className="text-[10px] text-gray-500 hover:text-red-400 transition-colors"
                        title="Kill tmux session"
                      >
                        kill
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Projects without local_directory */}
            {withoutPath.length > 0 && (
              <>
                <div className="text-[10px] uppercase tracking-wider text-gray-600 font-semibold px-2 py-1 mt-3">No Local Path</div>
                {withoutPath.map(p => (
                  <div key={p.id} className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-gray-600">
                    <span className="flex-shrink-0">{p.icon || '>'}</span>
                    <span className="truncate flex-1">{p.name}</span>
                    <Link
                      to={`/project/${p.slug}`}
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 flex-shrink-0"
                      title="Edit project to add local path"
                    >
                      set path
                    </Link>
                  </div>
                ))}
              </>
            )}

            {/* Agent Sessions */}
            {sessions.filter(s => s.type === 'agent').length > 0 && (
              <>
                <div className="text-[10px] uppercase tracking-wider text-gray-600 font-semibold px-2 py-1 mt-3 flex items-center gap-1">
                  <svg className="w-3 h-3 text-cyan-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  Agent Sessions
                </div>
                {sessions.filter(s => s.type === 'agent').map(s => {
                  const project = projects.find(p => p.slug === s.slug);
                  const isActive = activeSession === `agent:${s.slug}`;
                  return (
                    <div key={s.name} className="group">
                      <button
                        onClick={() => {
                          if (project?.local_directory) {
                            const pane = paneRef.current;
                            const ws = pane?.getWebSocket();
                            if (!pane || !ws || ws.readyState !== WebSocket.OPEN) return;
                            pane.clear();
                            const cols = pane.cols() || 120;
                            const rows = pane.rows() || 30;
                            pane.send({ type: activeSession ? 'switch-session' : 'attach', slug: s.slug, cwd: project.local_directory, cols, rows, sessionType: 'agent' });
                          }
                        }}
                        disabled={status !== 'connected'}
                        className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-cyan-600/20 text-cyan-300 border border-cyan-500/30'
                            : 'text-cyan-300/70 hover:bg-gray-800'
                        } disabled:opacity-40`}
                      >
                        <svg className="w-3 h-3 flex-shrink-0 text-cyan-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                        </svg>
                        <span className="truncate flex-1">{project?.name || s.slug}</span>
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isActive ? 'bg-cyan-400' : 'bg-cyan-400/50'}`} />
                      </button>
                      <div className="hidden group-hover:flex items-center gap-1 px-2 pb-1">
                        <button
                          onClick={async () => {
                            try {
                              await fetch(`${getHttpUrl()}/sessions/${encodeURIComponent(s.slug)}?type=agent`, { method: 'DELETE' });
                              refreshSessions();
                              if (activeSession === `agent:${s.slug}`) setActiveSession(null);
                            } catch { /* ignore */ }
                          }}
                          className="text-[10px] text-gray-500 hover:text-red-400 transition-colors"
                          title="Kill agent session"
                        >
                          kill
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {/* Active sessions count */}
            {sessions.length > 0 && (
              <div className="text-[10px] text-gray-600 px-2 pt-2 border-t border-gray-800 mt-2">
                {sessions.filter(s => s.type === 'interactive').length} interactive, {sessions.filter(s => s.type === 'agent').length} agent session{sessions.filter(s => s.type === 'agent').length !== 1 ? 's' : ''}
              </div>
            )}
          </div>
        </div>

        {/* Terminal */}
        <div className="flex-1 flex flex-col min-w-0 relative">
          {/* The pane stays mounted (it owns the WebSocket) — the placeholder overlays it. */}
          <XtermPane
            key={terminalUrl || 'pending'}
            ref={paneRef}
            wsUrl={terminalUrl}
            isRemote={activeMachineId !== null}
            fontSize={13}
            className="flex-1 bg-[#0a0a0f] border-b border-r border-gray-800 overflow-hidden"
            style={{ minHeight: 200 }}
            onStatus={setStatus}
            onMessage={handleSocketMessage}
            onClose={() => setActiveSession(null)}
            onBlocked={(url, api) => api.write(
              `\r\n\x1b[31m[Mixed Content] Cannot connect to ${url} from HTTPS.\x1b[0m\r\n` +
              `\x1b[33mOptions:\x1b[0m\r\n` +
              `\x1b[90m  1. Access marshal via http://localhost:5173 (dev server)\x1b[0m\r\n` +
              `\x1b[90m  2. Set up a reverse proxy with TLS on the remote machine\x1b[0m\r\n` +
              `\x1b[90m  3. Use the fleet queue to execute — prompts run via the agent, no direct WS needed\x1b[0m\r\n`
            )}
          />
          {!activeSession && status === 'connected' && (
            <div className="absolute inset-0 bg-[#0a0a0f] border-b border-r border-gray-800 flex items-center justify-center">
              <div className="text-center">
                <p className="text-gray-500 text-sm mb-2">Select a project to open a terminal session</p>
                <p className="text-gray-600 text-xs">Each project gets its own persistent tmux session</p>
                <p className="text-gray-600 text-xs mt-1">Sessions survive browser disconnects</p>
              </div>
            </div>
          )}
        </div>

        {/* Right panel — prompts + tasks */}
        {activeSession && panelOpen && (
          <div className="w-72 lg:w-80 bg-gray-900 border-b border-r border-gray-800 overflow-y-auto flex-shrink-0">
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Execute Queue</h3>
                <button
                  onClick={() => setPanelOpen(false)}
                  className="text-gray-600 hover:text-gray-400 transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Auto-run toggle */}
              {activeProject && (
                <div className="flex items-center justify-between py-1.5 px-1 mb-1 rounded bg-gray-800/50">
                  <div className="flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5 text-cyan-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                    <span className="text-[10px] text-gray-300 font-medium">Run Automatically</span>
                  </div>
                  <button
                    onClick={() => {
                      fetch(`/api/projects/${activeProject.id}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ auto_run: activeProject.auto_run ? 0 : 1 }),
                      }).then(() => refreshProjects()).catch(() => {});
                    }}
                    className={`relative w-7 h-3.5 rounded-full transition-colors ${activeProject.auto_run ? 'bg-cyan-600' : 'bg-gray-700'}`}
                  >
                    <div className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-transform ${activeProject.auto_run ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
              )}

              {/* Feature Specs */}
              {activePrompts.length > 0 && (
                <>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold px-1">
                    Feature Specs ({activePrompts.length})
                  </div>
                  {activePrompts.map(p => (
                    <PromptItem
                      key={p.id}
                      prompt={p}
                      executing={executing === p.id}
                      onExecute={() => {
                        executeText(p.id, p.prompt_md);
                        // Mark prompt as executing and record timestamp
                        fetch(`/api/command-prompts/${p.id}`, {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ status: 'executing' }),
                        }).then(() => {
                          // Remove from local list immediately
                          setPrompts(prev => prev.map(pr => pr.id === p.id ? { ...pr, status: 'executing' } : pr));
                          qc.invalidateQueries({ queryKey: ['command-prompts'] });
                          qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
                        }).catch(() => {});
                      }}
                    />
                  ))}
                </>
              )}

              {/* Tasks */}
              {activeTasks.length > 0 && (
                <>
                  <div className={`text-[10px] text-gray-500 uppercase tracking-wider font-semibold px-1 ${activePrompts.length > 0 ? 'pt-2 border-t border-gray-800 mt-2' : ''}`}>
                    Tasks ({activeTasks.length})
                  </div>
                  {activeTasks.map(t => (
                    <TaskItem
                      key={t.id}
                      task={t}
                      executing={executing === t.id}
                      onExecute={() => {
                        executeText(t.id, t.title);
                        markTaskDone(t.id);
                      }}
                      onQueue={() => {
                        queueText(t.id, t.title);
                        markTaskDone(t.id);
                      }}
                    />
                  ))}
                </>
              )}

              {panelItemCount === 0 && (
                <p className="text-xs text-gray-600 py-4 text-center">
                  No specs or tasks yet.<br />
                  <Link to={activeProject ? `/project/${activeProject.slug}` : '/'} className="text-indigo-400 hover:text-indigo-300">
                    Go to project
                  </Link>
                </p>
              )}

              {/* Executing prompts */}
              {prompts.filter(p => p.status === 'executing').length > 0 && (
                <div className="border-t border-gray-800 pt-2 mt-2">
                  <p className="text-[10px] text-blue-400/80 uppercase tracking-wider mb-1 font-semibold">
                    Executing ({prompts.filter(p => p.status === 'executing').length})
                  </p>
                  {prompts.filter(p => p.status === 'executing').map(p => (
                    <div key={p.id} className="px-2 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-lg mb-1">
                      <p className="text-xs text-blue-300 truncate">{p.title}</p>
                      {p.last_executed_at && (
                        <p className="text-[10px] text-blue-400/60 mt-0.5">
                          started {new Date(p.last_executed_at).toLocaleTimeString()}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Failed prompts */}
              {prompts.filter(p => p.status === 'failed').length > 0 && (
                <div className="border-t border-gray-800 pt-2 mt-2">
                  <p className="text-[10px] text-red-400/80 uppercase tracking-wider mb-1 font-semibold">
                    Failed ({prompts.filter(p => p.status === 'failed').length})
                  </p>
                  {prompts.filter(p => p.status === 'failed').map(p => (
                    <div key={p.id} className="px-2 py-1.5 bg-red-500/10 border border-red-500/20 rounded-lg mb-1 flex items-center justify-between">
                      <p className="text-xs text-red-300 truncate">{p.title}</p>
                      <button
                        onClick={() => {
                          fetch(`/api/command-prompts/${p.id}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ status: 'under_review' }),
                          }).then(() => {
                            setPrompts(prev => prev.map(pr => pr.id === p.id ? { ...pr, status: 'under_review' } : pr));
                            qc.invalidateQueries({ queryKey: ['command-prompts'] });
                          }).catch(() => {});
                        }}
                        className="text-[10px] text-amber-400 hover:text-amber-300 flex-shrink-0 ml-2"
                      >
                        Retry
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Completed prompts */}
              {prompts.filter(p => p.status === 'completed').length > 0 && (
                <div className="border-t border-gray-800 pt-2 mt-2">
                  <p className="text-[10px] text-gray-600 uppercase tracking-wider mb-1">
                    Implemented ({prompts.filter(p => p.status === 'completed').length})
                  </p>
                  {prompts.filter(p => p.status === 'completed').map(p => (
                    <div key={p.id} className="px-2 py-1 text-xs text-gray-600 line-through truncate" title={p.last_executed_at ? `Last ran: ${new Date(p.last_executed_at).toLocaleString()}` : undefined}>
                      {p.title}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-1 pt-1.5">
        <p className="text-xs text-gray-600">
          Run <code className="text-gray-500">npm run dev:terminal</code> to start the local server
        </p>
        <div className="flex items-center gap-3">
          <p className="text-xs text-gray-600">Sessions persist in tmux</p>
          <a href="/settings" className="text-xs text-indigo-400 hover:text-indigo-300">Settings</a>
        </div>
      </div>
    </div>
  );
}

// ─── Prompt item in sidebar ────────────────────────────────

function PromptItem({ prompt, executing, onExecute }: {
  prompt: Prompt;
  executing: boolean;
  onExecute: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isAuto = prompt.execution_mode === 'auto';

  const taskCount = (() => {
    try { return JSON.parse(prompt.task_ids || '[]').length; }
    catch { return 0; }
  })();

  return (
    <div className="bg-gray-800/50 border border-gray-700/50 rounded-lg overflow-hidden">
      <div className="px-3 py-2 flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-left w-full"
          >
            <p className="text-xs font-medium text-gray-200 leading-tight line-clamp-2">
              {isAuto && prompt.status === 'approved' && (
                <svg className="w-3 h-3 inline mr-1 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              )}
              {prompt.title}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5">
              {taskCount} task{taskCount !== 1 ? 's' : ''} &middot; {new Date(prompt.created_at).toLocaleDateString()}
              {prompt.status === 'under_review' && (
                <span className="ml-1 text-amber-400">review</span>
              )}
              {prompt.status === 'approved' && (
                <span className="ml-1 text-green-400">{isAuto ? 'auto' : 'approved'}</span>
              )}
              {prompt.status === 'executing' && (
                <span className="ml-1 text-blue-400">executing</span>
              )}
              {prompt.status === 'failed' && (
                <span className="ml-1 text-red-400">failed</span>
              )}
            </p>
          </button>
        </div>
        {prompt.status !== 'executing' && prompt.status !== 'completed' && (
          <button
            onClick={onExecute}
            disabled={executing}
            className={`flex-shrink-0 px-2 py-1 rounded text-[10px] font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap flex items-center gap-1 ${
              prompt.status === 'approved'
                ? 'bg-green-600 hover:bg-green-500'
                : 'bg-red-600 hover:bg-red-500'
            }`}
            title={prompt.status === 'approved' ? `Execute ${isAuto ? 'auto' : 'manual'} prompt` : 'Prompt is under review — approve first in Command Centre'}
          >
            {executing ? '...' : (
              <>
                {isAuto && prompt.status === 'approved' && (
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                )}
                Execute
              </>
            )}
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-gray-700/50 px-3 py-2">
          <pre className="text-[11px] text-gray-400 whitespace-pre-wrap font-mono leading-relaxed max-h-60 overflow-y-auto">
            {prompt.prompt_md}
          </pre>
        </div>
      )}
    </div>
  );
}

// ─── Task item in sidebar ──────────────────────────────────

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

function TaskItem({ task, executing, onExecute, onQueue }: {
  task: Task;
  executing: boolean;
  onExecute: () => void;
  onQueue?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-gray-800/30 border border-gray-700/30 rounded-lg overflow-hidden">
      <div className="flex items-start gap-2 px-2 py-1.5">
        <span className={`text-[9px] font-medium uppercase mt-0.5 ${PRIORITY_COLORS[task.priority] || 'text-gray-500'}`}>
          {task.priority?.slice(0, 3)}
        </span>
        <button
          onClick={() => setExpanded(!expanded)}
          className={`text-xs text-gray-300 flex-1 text-left hover:text-gray-100 transition-colors ${expanded ? 'whitespace-normal' : 'truncate'}`}
        >
          <span className="text-gray-500 mr-1 text-[10px]">{expanded ? '▼' : '▶'}</span>
          {task.title}
        </button>
        {onQueue && (
          <button
            onClick={onQueue}
            disabled={executing}
            className="flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors disabled:opacity-50"
            title="Add task to the terminal input without running — stack multiple tasks, then press Enter"
          >
            +
          </button>
        )}
        <button
          onClick={onExecute}
          disabled={executing}
          className="flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-600 hover:bg-green-500 text-white transition-colors disabled:opacity-50"
          title="Send task to claude"
        >
          {executing ? '...' : 'Run'}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-gray-700/30 px-3 py-2">
          {task.description ? (
            <pre className="text-[11px] text-gray-400 whitespace-pre-wrap font-mono leading-relaxed max-h-60 overflow-y-auto">
              {task.description}
            </pre>
          ) : (
            <p className="text-[11px] text-gray-500 italic">No description</p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Helpers ───────────────────────────────────────────────

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
