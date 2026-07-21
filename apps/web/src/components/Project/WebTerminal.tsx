import { useEffect, useRef, useState, useCallback } from 'react';
import { authApi } from '../../lib/api';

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
  isolated?: number;
  isolation_mode?: string;
}

type Status = 'loading' | 'live' | 'stale' | 'empty' | 'error';

const POLL_MS = 3000;
// Older than this and the feed is considered stale (agent stopped pushing).
const STALE_AFTER_MS = 20_000;

// D1's datetime('now') yields "YYYY-MM-DD HH:MM:SS" (UTC, space-separated).
// Normalise to a value Date can parse consistently across browsers.
function parseUtc(ts: string): number {
  return new Date(ts.replace(' ', 'T') + 'Z').getTime();
}

/**
 * Read-only, off-LAN preview of the project's live terminal.
 *
 * Unlike the full xterm tab, this does NOT open a WebSocket to the machine — that
 * only works on the same LAN. Instead the fleet agent relays `tmux capture-pane`
 * of the project's agent session up through Cloudflare, and this component simply
 * polls GET /projects/:id/terminal-snapshot. So it works from anywhere (phone,
 * off-LAN) and shows exactly what Claude Code is doing in the tmux pane.
 */
export function WebTerminal({ project }: { project: Project; machines?: Machine[] }) {
  const [content, setContent] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [capturedAt, setCapturedAt] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ session?: string; machine_id?: string }>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  // Send-prompt input (relayed through the cloud → agent → tmux send-keys).
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);

  const preRef = useRef<HTMLPreElement>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval>>();
  const lastContent = useRef<string | null>(null);

  const poll = useCallback(async () => {
    try {
      const snap = await authApi.getTerminalSnapshot(project.id);
      setErrorMsg(null);
      if (snap.content == null) {
        setStatus(prev => (prev === 'loading' ? 'empty' : prev));
        if (lastContent.current == null) setStatus('empty');
        return;
      }
      setMeta({ session: snap.session, machine_id: snap.machine_id });
      setCapturedAt(snap.captured_at);
      if (snap.content !== lastContent.current) {
        lastContent.current = snap.content;
        setContent(snap.content);
      }
      const ageMs = snap.captured_at ? Date.now() - parseUtc(snap.captured_at) : 0;
      setStatus(ageMs > STALE_AFTER_MS ? 'stale' : 'live');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load terminal preview.');
      setStatus('error');
    }
  }, [project.id]);

  useEffect(() => {
    lastContent.current = null;
    setContent(null);
    setStatus('loading');
    poll();
    pollTimer.current = setInterval(poll, POLL_MS);
    return () => clearInterval(pollTimer.current);
  }, [poll]);

  // Tick the clock so the "captured Ns ago" label stays fresh between polls.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Keep the view pinned to the latest output unless the user scrolled up.
  useEffect(() => {
    if (autoScroll && preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [content, autoScroll]);

  const onScroll = () => {
    const el = preRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setAutoScroll(atBottom);
  };

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await authApi.sendTerminalInput(project.id, text);
      setHistory(h => [...h.slice(-49), text]);
      setHistIdx(-1);
      setInput('');
      setSentNote('Sent — it’ll appear in the pane shortly.');
      setAutoScroll(true);
      poll(); // pull a fresh frame soon after sending
      setTimeout(() => setSentNote(null), 4000);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to send. Web terminal may not be enabled for you.');
    } finally {
      setSending(false);
    }
  }, [input, sending, project.id, poll]);

  const sendControl = useCallback(async (control: 'ctrl-c' | 'terminate') => {
    if (sending) return;
    if (status !== 'live' && status !== 'stale') return;
    if (control === 'terminate' &&
        !window.confirm('Terminate this terminal session? This kills the running agent/process in the pane — anything in progress stops.')) {
      return;
    }
    setSending(true);
    setErrorMsg(null);
    try {
      await authApi.sendTerminalControl(project.id, control);
      setSentNote(control === 'ctrl-c'
        ? 'Sent ^C — interrupting the running task…'
        : 'Terminating the session…');
      setAutoScroll(true);
      poll(); // pull a fresh frame soon after
      setTimeout(() => setSentNote(null), 4000);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to send. Web terminal may not be enabled for you.');
    } finally {
      setSending(false);
    }
  }, [sending, status, project.id, poll]);

  const snapshot = useCallback(async () => {
    if (sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      // Snapshot the machine whose terminal we're viewing (where this run's code is).
      await authApi.createSnapshot(project.id, meta.machine_id);
      setSentNote('Snapshot requested — saving your work and pushing to the remote…');
      setTimeout(() => setSentNote(null), 6000);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to create snapshot.');
    } finally {
      setSending(false);
    }
  }, [sending, project.id, meta.machine_id]);

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); send(); return; }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!history.length) return;
      const idx = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(idx); setInput(history[idx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx < 0) return;
      const idx = histIdx + 1;
      if (idx >= history.length) { setHistIdx(-1); setInput(''); }
      else { setHistIdx(idx); setInput(history[idx]); }
    }
  };

  // Input is usable whenever there's a live session to type into.
  const canSend = status === 'live' || status === 'stale';

  const ageLabel = (() => {
    if (!capturedAt) return null;
    const secs = Math.max(0, Math.round((now - parseUtc(capturedAt)) / 1000));
    if (secs < 2) return 'just now';
    if (secs < 60) return `${secs}s ago`;
    const mins = Math.round(secs / 60);
    return `${mins}m ago`;
  })();

  const dot = {
    loading: 'bg-yellow-400 animate-pulse',
    live: 'bg-green-400',
    stale: 'bg-orange-400',
    empty: 'bg-gray-500',
    error: 'bg-red-400',
  }[status];
  const label = {
    loading: 'Connecting…',
    live: 'Live',
    stale: 'Stale (agent idle)',
    empty: 'No activity yet',
    error: 'Error',
  }[status];

  return (
    <div className="flex flex-col h-[calc(100vh-20rem)] min-h-[360px]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-gray-900 border border-gray-800 rounded-t-lg">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
          <span className="text-xs font-medium text-gray-300">{label}</span>
          <span className="text-gray-700 mx-1">·</span>
          <span className="text-xs text-gray-500 font-mono truncate">{meta.session || `lp-agent-${project.slug}`}</span>
          {project.isolated ? (
            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/40 text-emerald-300 border border-emerald-500/30 uppercase tracking-wider shrink-0" title="Isolated container">Isolated</span>
          ) : null}
          {ageLabel && <span className="ml-2 text-[10px] text-gray-600">captured {ageLabel}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!autoScroll && (
            <button
              onClick={() => { setAutoScroll(true); if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight; }}
              className="text-xs px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              ↓ Jump to latest
            </button>
          )}
          <button
            onClick={() => sendControl('ctrl-c')}
            disabled={!canSend || sending}
            title="Send Ctrl+C to interrupt the running task"
            className="text-xs px-2 py-1 rounded bg-amber-700/80 hover:bg-amber-600 text-amber-50 font-mono transition-colors disabled:opacity-40"
          >
            ^C
          </button>
          <button
            onClick={() => sendControl('terminate')}
            disabled={!canSend || sending}
            title="Terminate — kill the live terminal session"
            className="text-xs px-2 py-1 rounded bg-red-800/80 hover:bg-red-700 text-red-50 transition-colors disabled:opacity-40"
          >
            Terminate
          </button>
          <button
            onClick={snapshot}
            disabled={sending}
            title="Save the current state of this project (commit everything and push to the remote, via jj)"
            className="text-xs px-2 py-1 rounded bg-emerald-700/80 hover:bg-emerald-600 text-emerald-50 transition-colors disabled:opacity-40"
          >
            ⤓ Create snapshot
          </button>
          <button onClick={poll} className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors">
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 bg-red-950/40 border-x border-red-900/50 text-xs text-red-300">{errorMsg}</div>
      )}

      {/* Read-only output */}
      <pre
        ref={preRef}
        onScroll={onScroll}
        className="flex-1 bg-[#0a0a0f] border-x border-gray-800 overflow-auto m-0 px-3 py-2 text-[12.5px] leading-[1.45] text-gray-200 font-mono whitespace-pre-wrap break-words"
        style={{ minHeight: 280, tabSize: 4 }}
      >
        {content != null && content.length > 0
          ? content
          : status === 'empty'
            ? '— No terminal activity yet. This shows the live agent session once a prompt is running on the project’s machine. —'
            : status === 'loading'
              ? 'Loading terminal preview…'
              : ''}
      </pre>

      {/* Send-prompt input — relayed through the cloud, so it works off-LAN. */}
      <div className="flex items-center gap-2 px-3 py-2 bg-gray-900 border border-gray-800 border-t-0 rounded-b-lg">
        <span className="text-indigo-400 font-mono text-sm select-none">›</span>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={onInputKey}
          disabled={!canSend || sending}
          placeholder={canSend ? 'Type a prompt and press Enter…' : 'Waiting for a live session…'}
          spellCheck={false}
          autoComplete="off"
          className="flex-1 bg-transparent text-gray-100 font-mono text-sm focus:outline-none placeholder-gray-600 disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={!canSend || sending || !input.trim()}
          className="text-xs px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-40"
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>

      <p className="text-[10px] text-gray-600 mt-1.5 px-1">
        {sentNote
          ? <span className="text-green-500">{sentNote}</span>
          : <>Live preview + send, relayed through the cloud — works off-LAN. Updates every {POLL_MS / 1000}s; your prompt is typed straight into the project’s live terminal session.</>}
      </p>
    </div>
  );
}
