import { useCallback, useEffect, useRef, useState } from 'react';

// Shared WebSocket lifecycle for every xterm surface (Terminal page, Terminals
// grid, Board terminals, Project terminal tab). Encapsulates what those
// surfaces used to duplicate: connect, 30s keep-alive ping, status tracking,
// auto-reconnect (3s local / 15s remote), the HTTPS mixed-content guard and
// the self-signed-cert hint for remote wss:// servers.
//
// Protocol notes (see scripts/terminal-server.ts):
//   client → server: {type:'input',data} {type:'resize',cols,rows} {type:'ping'}
//                    {type:'attach'|'switch-session', slug, cwd, cols, rows,
//                     skipPermissions?, sessionType?, cliCommand?, agent?}
//                    {type:'kill-session', slug, sessionType?} {type:'write-brief', ...}
//   server → client: output | ready | pong | error | session-attached |
//                    session-detached | session-killed | brief-written | brief-error | blocked
// Attach/session semantics differ per surface, so this hook forwards every
// parsed message to `onMessage` and leaves the protocol choreography to the caller.

export type TerminalSocketStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface TerminalSocketOptions {
  /** ws:// or wss:// URL. null = not resolved yet (connect() is a no-op). */
  url: string | null;
  /** Connect automatically when the url resolves. Default true. */
  autoConnect?: boolean;
  /** Reconnect pacing: remote gets 15s, local 3s. Inferred from url when omitted. */
  isRemote?: boolean;
  /** Fixed reconnect delay override (ms). */
  reconnectDelayMs?: number;
  /** Keep status 'error' when the socket closes after an error (instead of 'disconnected'). */
  keepErrorStatusOnClose?: boolean;
  /** Write the self-signed-cert hint into the terminal on error for remote wss:// URLs. Default true. */
  certHint?: boolean;
  /** Every parsed JSON message from the server. */
  onMessage?: (msg: any) => void;
  onOpen?: () => void;
  onClose?: () => void;
  onError?: () => void;
  /** Mixed-content block (HTTPS page → ws:// remote). When omitted, a default message is written. */
  onBlocked?: (url: string) => void;
  /** Write text into the terminal (used for the mixed-content / cert hints). */
  write?: (text: string) => void;
  /** Called synchronously on every status transition. */
  onStatusChange?: (status: TerminalSocketStatus) => void;
}

export interface TerminalSocket {
  status: TerminalSocketStatus;
  connect: () => void;
  /** Intentional disconnect — cancels any pending auto-reconnect. */
  disconnect: () => void;
  send: (msg: Record<string, unknown>) => void;
  sendInput: (data: string) => void;
  getWebSocket: () => WebSocket | null;
}

function isLocalUrl(url: string): boolean {
  return url.includes('localhost') || url.includes('127.0.0.1');
}

export function useTerminalSocket(options: TerminalSocketOptions): TerminalSocket {
  // Always read the latest options so callbacks never go stale without forcing reconnects.
  const optsRef = useRef(options);
  optsRef.current = options;

  const wsRef = useRef<WebSocket | null>(null);
  const pingTimer = useRef<ReturnType<typeof setInterval>>();
  const reconnectTimer = useRef<ReturnType<typeof setTimeout>>();
  const statusRef = useRef<TerminalSocketStatus>('disconnected');
  const [status, setStatusState] = useState<TerminalSocketStatus>('disconnected');

  const setStatus = useCallback((s: TerminalSocketStatus) => {
    statusRef.current = s;
    setStatusState(s);
    optsRef.current.onStatusChange?.(s);
  }, []);

  // connect() reschedules itself via this ref from the onclose reconnect timer.
  const connectRef = useRef<() => void>(() => {});

  const connect = useCallback(() => {
    const o = optsRef.current;
    const url = o.url;
    if (!url) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    // A manual connect supersedes any pending auto-reconnect.
    clearTimeout(reconnectTimer.current);
    reconnectTimer.current = undefined;

    // Mixed-content guard: an HTTPS page cannot open ws:// to a non-localhost host.
    const pageIsHttps = window.location.protocol === 'https:';
    if (pageIsHttps && url.startsWith('ws://') && !isLocalUrl(url)) {
      setStatus('error');
      if (o.onBlocked) o.onBlocked(url);
      else o.write?.(`\r\n\x1b[31m[Mixed Content] Cannot connect to ${url} from HTTPS.\x1b[0m\r\n`);
      return;
    }

    setStatus('connecting');
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('connected');
      optsRef.current.onOpen?.();
      pingTimer.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 30000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        optsRef.current.onMessage?.(msg);
      } catch { /* ignore malformed frames */ }
    };

    ws.onclose = () => {
      const o2 = optsRef.current;
      clearInterval(pingTimer.current);
      setStatus(o2.keepErrorStatusOnClose && statusRef.current === 'error' ? 'error' : 'disconnected');
      o2.onClose?.();
      // Auto-reconnect: slower for remote machines (15s), faster for local (3s).
      const isRemote = o2.isRemote ?? !isLocalUrl(o2.url || url);
      const delay = o2.reconnectDelayMs ?? (isRemote ? 15000 : 3000);
      reconnectTimer.current = setTimeout(() => connectRef.current(), delay);
    };

    ws.onerror = () => {
      const o2 = optsRef.current;
      setStatus('error');
      // Cert hint for remote wss:// servers with self-signed certificates.
      if (o2.certHint !== false && url.startsWith('wss://') && !isLocalUrl(url)) {
        const httpsUrl = url.replace('wss://', 'https://').replace(/\/$/, '') + '/health';
        o2.write?.(
          `\r\n\x1b[33m[Certificate not accepted] Visit ${httpsUrl} in your browser and accept the self-signed certificate, then try again.\x1b[0m\r\n`
        );
      }
      o2.onError?.();
    };
  }, [setStatus]);
  connectRef.current = connect;

  const teardown = useCallback(() => {
    clearTimeout(reconnectTimer.current);
    reconnectTimer.current = undefined;
    clearInterval(pingTimer.current);
    if (wsRef.current) {
      wsRef.current.onclose = null; // suppress the auto-reconnect path
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const disconnect = useCallback(() => {
    teardown();
    setStatus('disconnected');
  }, [teardown, setStatus]);

  const send = useCallback((msg: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const sendInput = useCallback((data: string) => send({ type: 'input', data }), [send]);

  const getWebSocket = useCallback(() => wsRef.current, []);

  // Connect on mount / when the url resolves or changes.
  const prevUrlRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const prev = prevUrlRef.current;
    const url = options.url;
    if (prev === url) return;
    prevUrlRef.current = url;
    const hadSocket = !!wsRef.current || !!reconnectTimer.current;
    if (prev !== undefined && hadSocket) {
      // URL changed under a live/pending connection — move to the new URL.
      teardown();
      if (url) connect();
      else setStatus('disconnected');
      return;
    }
    if (url && optsRef.current.autoConnect !== false) connect();
  }, [options.url, connect, teardown, setStatus]);

  // Teardown on unmount.
  useEffect(() => teardown, [teardown]);

  return { status, connect, disconnect, send, sendInput, getWebSocket };
}
