import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { useTerminalSocket, TerminalSocketStatus } from '../../hooks/useTerminalSocket';

// The ONE shared xterm surface. Every terminal in the app (Terminal page,
// Terminals grid, Board terminals, Project terminal tab) renders this instead
// of hand-rolling its own xterm + WebSocket code. It owns:
//   - xterm init with the shared 16-colour theme, addons (fit/web-links/search),
//     generous scrollback, and copy-friendly mouse options
//   - ResizeObserver fit-on-resize
//   - WebSocket lifecycle via useTerminalSocket (ping, reconnect, mixed-content
//     guard, cert hint); protocol choreography (attach etc.) stays in the caller
//     via onMessage
//   - Cmd/Ctrl+F search-in-scrollback overlay, Cmd/Ctrl +/- font-size adjust
//     (persisted to localStorage 'xterm-font-size')
//   - the fixed-inset fullscreen mechanism + Esc guard (useEscExitsFullscreen)

export type { TerminalSocketStatus };

// Full 16-colour ANSI palette shared by every terminal surface.
export const XTERM_THEME = {
  background: '#0a0a0f',
  foreground: '#e5e7eb',
  cursor: '#818cf8',
  selectionBackground: '#374151',
  black: '#1f2937',
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
  magenta: '#a855f7',
  cyan: '#06b6d4',
  white: '#e5e7eb',
  brightBlack: '#4b5563',
  brightRed: '#f87171',
  brightGreen: '#4ade80',
  brightYellow: '#facc15',
  brightBlue: '#60a5fa',
  brightMagenta: '#c084fc',
  brightCyan: '#22d3ee',
  brightWhite: '#f9fafb',
};

const FONT_SIZE_KEY = 'xterm-font-size';
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 24;

function storedFontSize(fallback: number): number {
  try {
    const v = parseInt(localStorage.getItem(FONT_SIZE_KEY) || '', 10);
    if (Number.isFinite(v) && v >= MIN_FONT_SIZE && v <= MAX_FONT_SIZE) return v;
  } catch { /* ignore */ }
  return fallback;
}

// Standard fixed-inset fullscreen container classes (surfaces may extend, e.g. add p-2).
export const FULLSCREEN_CONTAINER_CLASS = 'fixed inset-0 z-50 bg-gray-950 flex flex-col';

/**
 * The shared Esc-exits-fullscreen guard: Esc only exits fullscreen when the
 * event target is NOT inside the .xterm container (vim/Claude Code TUIs need
 * Esc) and not inside the search overlay (which handles its own Esc).
 */
export function useEscExitsFullscreen(active: boolean, exit: () => void) {
  const exitRef = useRef(exit);
  exitRef.current = exit;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      // Don't steal Esc while typing inside the terminal — vim/Claude Code TUIs need it.
      if (target?.closest?.('.xterm')) return;
      if (target?.closest?.('[data-xterm-search]')) return;
      exitRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

export interface XtermPaneApi {
  term: () => XTerm | null;
  write: (text: string) => void;
  clear: () => void;
  fit: () => void;
  focus: () => void;
  cols: () => number;
  rows: () => number;
  send: (msg: Record<string, unknown>) => void;
  sendInput: (data: string) => void;
  /** Send a kill-session message over the socket. */
  killSession: (slug: string, sessionType?: string) => void;
  getWebSocket: () => WebSocket | null;
  connect: () => void;
  disconnect: () => void;
}

export interface XtermPaneProps {
  /** ws:// or wss:// URL. null = not resolved yet. */
  wsUrl: string | null;
  /** Connect automatically when the url resolves. Default true. */
  autoConnect?: boolean;
  /** Reconnect pacing hint: remote 15s, local 3s. Inferred from url when omitted. */
  isRemote?: boolean;
  reconnectDelayMs?: number;
  keepErrorStatusOnClose?: boolean;
  certHint?: boolean;
  /** Base font size before the persisted user adjustment. Default 13. */
  fontSize?: number;
  /** Classes for the pane container in normal (non-fullscreen) mode. */
  className?: string;
  style?: React.CSSProperties;
  /** Apply the fixed-inset fullscreen container to the pane itself. */
  fullscreen?: boolean;
  onStatus?: (status: TerminalSocketStatus) => void;
  /**
   * Server messages, minus 'output' and 'pong' which are handled internally.
   * Return true when fully handled; unhandled 'error' messages get the default
   * red "[Error: …]" write.
   */
  onMessage?: (msg: any, api: XtermPaneApi) => boolean | void;
  onOpen?: (api: XtermPaneApi) => void;
  onClose?: (api: XtermPaneApi) => void;
  onSocketError?: (api: XtermPaneApi) => void;
  /** Mixed-content block. When omitted, a default message is written to the terminal. */
  onBlocked?: (url: string, api: XtermPaneApi) => void;
  /** Extra passthrough for user keystrokes (they are always also sent as input messages). */
  onData?: (data: string) => void;
}

export const XtermPane = forwardRef<XtermPaneApi, XtermPaneProps>(function XtermPane(props, ref) {
  const {
    wsUrl, autoConnect, isRemote, reconnectDelayMs, keepErrorStatusOnClose, certHint,
    fontSize: fontSizeProp, className, style, fullscreen,
  } = props;

  const termRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);

  const [fontSize, setFontSize] = useState(() => storedFontSize(fontSizeProp ?? 13));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Latest callbacks, so identity changes never force a reconnect.
  const onMessageRef = useRef(props.onMessage); onMessageRef.current = props.onMessage;
  const onOpenRef = useRef(props.onOpen); onOpenRef.current = props.onOpen;
  const onCloseRef = useRef(props.onClose); onCloseRef.current = props.onClose;
  const onSocketErrorRef = useRef(props.onSocketError); onSocketErrorRef.current = props.onSocketError;
  const onBlockedRef = useRef(props.onBlocked); onBlockedRef.current = props.onBlocked;
  const onStatusRef = useRef(props.onStatus); onStatusRef.current = props.onStatus;
  const onDataRef = useRef(props.onData); onDataRef.current = props.onData;

  // Stable imperative API (functions only dereference refs).
  const socketRef = useRef<ReturnType<typeof useTerminalSocket> | null>(null);
  const apiRef = useRef<XtermPaneApi | null>(null);
  if (!apiRef.current) {
    apiRef.current = {
      term: () => xtermRef.current,
      write: (text) => xtermRef.current?.write(text),
      clear: () => xtermRef.current?.clear(),
      fit: () => { try { fitRef.current?.fit(); } catch { /* not laid out yet */ } },
      focus: () => xtermRef.current?.focus(),
      cols: () => xtermRef.current?.cols || 0,
      rows: () => xtermRef.current?.rows || 0,
      send: (msg) => socketRef.current?.send(msg),
      sendInput: (data) => socketRef.current?.sendInput(data),
      killSession: (slug, sessionType) => socketRef.current?.send({ type: 'kill-session', slug, sessionType }),
      getWebSocket: () => socketRef.current?.getWebSocket() ?? null,
      connect: () => socketRef.current?.connect(),
      disconnect: () => socketRef.current?.disconnect(),
    };
  }
  const api = apiRef.current;

  const socket = useTerminalSocket({
    url: wsUrl,
    autoConnect,
    isRemote,
    reconnectDelayMs,
    keepErrorStatusOnClose,
    certHint,
    write: (text) => xtermRef.current?.write(text),
    onStatusChange: (s) => onStatusRef.current?.(s),
    onOpen: () => onOpenRef.current?.(api),
    onClose: () => onCloseRef.current?.(api),
    onError: () => onSocketErrorRef.current?.(api),
    onBlocked: props.onBlocked ? (url) => onBlockedRef.current?.(url, api) : undefined,
    onMessage: (msg) => {
      if (msg?.type === 'output') { xtermRef.current?.write(msg.data); return; }
      if (msg?.type === 'pong') return;
      const handled = onMessageRef.current?.(msg, api);
      if (!handled && msg?.type === 'error') {
        xtermRef.current?.write(`\r\n\x1b[31m[Error: ${msg.message}]\x1b[0m\r\n`);
      }
    },
  });
  socketRef.current = socket;

  useImperativeHandle(ref, () => api, [api]);

  const adjustFont = useCallback((delta: number) => {
    setFontSize(s => {
      const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, s + delta));
      try { localStorage.setItem(FONT_SIZE_KEY, String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Create the terminal once per mount.
  useEffect(() => {
    if (!termRef.current) return;

    const term = new XTerm({
      cursorBlink: true,
      fontSize: storedFontSize(fontSizeProp ?? 13),
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      theme: XTERM_THEME,
      scrollback: 10000,
      // Agent TUIs (claude code) enable mouse reporting, which otherwise eats
      // click-drag so you can't select text to copy. Option+drag forces a real
      // selection (same convention as iTerm/Terminal.app); right-click selects a word.
      macOptionClickForcesSelection: true,
      rightClickSelectsWord: true,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());
    term.loadAddon(searchAddon);
    term.open(termRef.current);
    requestAnimationFrame(() => { try { fitAddon.fit(); } catch { /* not laid out yet */ } });

    xtermRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;

    term.onData((data) => {
      socketRef.current?.sendInput(data);
      onDataRef.current?.(data);
    });
    term.onResize(({ cols, rows }) => {
      socketRef.current?.send({ type: 'resize', cols, rows });
    });

    // Cmd/Ctrl+F search overlay, Cmd/Ctrl +/- font-size adjust.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      if (!(e.metaKey || e.ctrlKey)) return true;
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); setSearchOpen(true); return false; }
      if (e.key === '=' || e.key === '+') { e.preventDefault(); adjustFont(1); return false; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); adjustFont(-1); return false; }
      return true;
    });

    const handleResize = () => { try { fitAddon.fit(); } catch { /* ignore */ } };
    window.addEventListener('resize', handleResize);
    const observer = new ResizeObserver(handleResize);
    observer.observe(termRef.current);

    return () => {
      window.removeEventListener('resize', handleResize);
      observer.disconnect();
      term.dispose();
      xtermRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply font-size changes live.
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;
    term.options.fontSize = fontSize;
    try { fitRef.current?.fit(); } catch { /* ignore */ }
  }, [fontSize]);

  // Refit when fullscreen toggles (ResizeObserver usually catches it, but an
  // explicit fit on the next frame avoids a brief blank/clipped state).
  useEffect(() => {
    const id = requestAnimationFrame(() => { try { fitRef.current?.fit(); } catch { /* ignore */ } });
    return () => cancelAnimationFrame(id);
  }, [fullscreen]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const findNext = useCallback((incremental = false) => {
    const q = searchInputRef.current?.value ?? '';
    if (q) searchRef.current?.findNext(q, { incremental });
  }, []);
  const findPrevious = useCallback(() => {
    const q = searchInputRef.current?.value ?? '';
    if (q) searchRef.current?.findPrevious(q);
  }, []);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
    try { searchRef.current?.clearDecorations(); } catch { /* ignore */ }
    xtermRef.current?.focus();
  }, []);

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      // Close the overlay only — stopPropagation so a fullscreen Esc guard never sees it.
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) findPrevious();
      else findNext();
    }
  };

  return (
    <div
      className={fullscreen ? FULLSCREEN_CONTAINER_CLASS : `relative ${className || ''}`}
      style={fullscreen ? undefined : style}
    >
      <div ref={termRef} className={fullscreen ? 'flex-1 min-h-0 w-full overflow-hidden' : 'w-full h-full overflow-hidden'} />
      {searchOpen && (
        <div
          data-xterm-search
          className="absolute top-2 right-3 z-10 flex items-center gap-1 bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 shadow-xl"
        >
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); findNext(true); }}
            onKeyDown={onSearchKeyDown}
            placeholder="Search scrollback…"
            spellCheck={false}
            autoComplete="off"
            className="bg-gray-800 text-gray-200 text-xs font-mono rounded px-2 py-1 w-44 focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder-gray-600"
          />
          <button
            onClick={findPrevious}
            className="text-gray-400 hover:text-white text-xs px-1.5 py-1 rounded hover:bg-gray-800 transition-colors"
            title="Previous match (Shift+Enter)"
          >
            ↑
          </button>
          <button
            onClick={() => findNext()}
            className="text-gray-400 hover:text-white text-xs px-1.5 py-1 rounded hover:bg-gray-800 transition-colors"
            title="Next match (Enter)"
          >
            ↓
          </button>
          <button
            onClick={closeSearch}
            className="text-gray-500 hover:text-red-400 text-xs px-1.5 py-1 rounded hover:bg-gray-800 transition-colors"
            title="Close (Esc)"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
});
