import { useCallback, useEffect, useRef, useState } from 'react';
import { BoardSessionTerminal } from '../Board/BoardPage';
import { ChairmanMessage, isTurnPending, useChairmanMessages, useSendChairmanMessage } from '../../hooks/useChairmanChat';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { cleanForSpeech, useVoice } from '../../hooks/useVoice';

const TERMINAL_OPEN_KEY = 'chairman-chat-terminal-open';

const SOURCE_HEADERS: Record<string, string> = {
  checkin: '🤵 Scheduled check-in',
  ai_news: '📰 AI News Digest',
  board_meeting: '🏛 Weekly Board Meeting',
};

function parseDbDate(s: string): Date {
  // D1 datetime('now') is UTC without a zone marker.
  return new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
}

function ElapsedCounter({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.floor((now - parseDbDate(since).getTime()) / 1000));
  const label = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
  return (
    <span className={`text-[10px] ${secs > 300 ? 'text-amber-400' : 'text-gray-500'}`}>
      {label}{secs > 300 ? ' · taking unusually long' : ''}
      {secs > 60 && secs <= 300 ? ' · long turns are normal — peek at the terminal to watch it work' : ''}
    </span>
  );
}

export function ChairmanChat({ terminalUrl }: { terminalUrl: string }) {
  const { data: messages = [], isLoading } = useChairmanMessages();
  const sendMessage = useSendChairmanMessage();
  const pending = isTurnPending(messages);

  const [input, setInput] = useState('');
  const [showTerminal, setShowTerminal] = useState(() => localStorage.getItem(TERMINAL_OPEN_KEY) === 'true');
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef(pending);
  useEffect(() => { pendingRef.current = pending; }, [pending]);

  useEffect(() => { localStorage.setItem(TERMINAL_OPEN_KEY, String(showTerminal)); }, [showTerminal]);

  const doSend = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || pendingRef.current) return;
    sendMessage.mutate(trimmed);
    setInput('');
  }, [sendMessage]);

  const voice = useVoice({
    storagePrefix: 'chairman-voice',
    onTranscript: setInput,
    onAutoSend: (finalText) => doSend(finalText),
  });

  // Auto-speak only NEW assistant replies (never history on mount), tail only.
  const lastSpokenIdRef = useRef<string | null>(null);
  useEffect(() => {
    const assistants = messages.filter(m => m.role === 'assistant' && m.status !== 'error');
    const newest = assistants[assistants.length - 1];
    if (!newest) return;
    if (lastSpokenIdRef.current === null) { lastSpokenIdRef.current = newest.id; return; }
    if (newest.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = newest.id;
      if (voice.ttsEnabled) voice.speakTail(newest.content);
    }
  }, [messages, voice]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pending]);

  const lastMessage = messages[messages.length - 1];

  function renderBubble(msg: ChairmanMessage) {
    const isUser = msg.role === 'user';
    const isSystem = msg.role === 'system';
    if (isSystem) {
      return (
        <div key={msg.id} className="flex justify-center">
          <div className="text-[10px] text-gray-600 bg-gray-900/60 border border-gray-800 rounded-full px-3 py-1 max-w-[80%] truncate" title={msg.content}>
            🤵 check-in triggered · {parseDbDate(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      );
    }
    const sourceHeader = !isUser ? SOURCE_HEADERS[msg.source] : undefined;
    return (
      <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
        <div className={`max-w-[85%] rounded-lg px-4 py-2.5 border text-sm break-words ${
          isUser
            ? 'bg-indigo-600/20 border-indigo-500/20 text-gray-100 whitespace-pre-wrap'
            : msg.status === 'error'
              ? 'bg-red-900/20 border-red-500/30 text-red-200'
              : 'bg-gray-800/50 border-gray-700/50 text-gray-200'
        }`}>
          {sourceHeader && <div className="text-[10px] font-semibold text-indigo-300 mb-1">{sourceHeader}</div>}
          {isUser ? msg.content : <MarkdownPreview content={msg.content} />}
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[10px] text-gray-500">
              {parseDbDate(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            {!isUser && (
              voice.isSpeaking ? (
                <button onClick={voice.stopSpeaking} className="text-[10px] text-amber-400 hover:text-amber-300" title="Stop reading">⏹ stop</button>
              ) : (
                <button onClick={() => voice.speak(cleanForSpeech(msg.content))} className="text-[10px] text-gray-500 hover:text-white" title="Read the full reply aloud">🔊 read full reply</button>
              )
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gray-900 border border-indigo-500/30 rounded-lg overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-gray-800 bg-indigo-950/20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-sm font-bold">C</div>
          <div>
            <h3 className="text-sm font-semibold text-white">Chairman of the Board</h3>
            <p className="text-[10px] text-gray-400">Replies arrive via the studio bridge — usually 10–60s</p>
          </div>
        </div>
        <button
          onClick={() => setShowTerminal(v => !v)}
          className="text-[11px] text-gray-400 hover:text-white px-2 py-1 rounded hover:bg-gray-800 transition-colors"
        >
          {showTerminal ? '▾ Hide terminal' : '▸ Peek at terminal'}
        </button>
      </div>

      {/* Terminal peek (WS only connects while expanded) */}
      {showTerminal && (
        <BoardSessionTerminal
          sessionName="chairman"
          terminalUrl={terminalUrl}
          label="Chairman · live"
          height="h-64"
        />
      )}

      {/* Messages */}
      <div className="h-[480px] overflow-y-auto px-4 py-3 space-y-3">
        {isLoading && <p className="text-xs text-gray-500 text-center py-8">Loading history…</p>}
        {!isLoading && messages.length === 0 && (
          <p className="text-xs text-gray-500 text-center py-8">
            No messages yet. Ask the Chairman anything — portfolio status, priorities, blockers.
          </p>
        )}
        {messages.map(renderBubble)}
        {pending && lastMessage && (
          <div className="flex justify-start">
            <div className="bg-gray-800/50 border border-gray-700/50 rounded-lg px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="flex gap-1">
                  {[0, 150, 300].map(delay => (
                    <span key={delay} className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-pulse" style={{ animationDelay: `${delay}ms` }} />
                  ))}
                </span>
                <span className="text-xs text-gray-400">Chairman is thinking…</span>
                <ElapsedCounter since={lastMessage.created_at} />
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Voice settings popover */}
      {showVoiceSettings && (
        <div className="px-4 py-3 border-t border-gray-800 bg-gray-950/60 space-y-2">
          <div className="flex items-center gap-4 flex-wrap text-xs text-gray-300">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={voice.ttsEnabled} onChange={e => voice.setTtsEnabled(e.target.checked)} />
              Auto-read replies (tail only)
            </label>
            <label className="flex items-center gap-1.5">
              Input:
              <select value={voice.method} onChange={e => voice.setMethod(e.target.value as 'browser' | 'whisper')} className="bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 text-xs">
                <option value="browser">Browser (instant)</option>
                <option value="whisper">Whisper (server)</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Voice:
              <select value={voice.voiceUri} onChange={e => voice.setVoiceUri(e.target.value)} className="bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 text-xs max-w-[160px]">
                {voice.voices.filter(v => v.lang.startsWith('en')).map(v => (
                  <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Speed:
              <input type="range" min="0.7" max="1.6" step="0.1" value={voice.rate} onChange={e => voice.setRate(parseFloat(e.target.value))} className="w-20" />
              <span className="text-gray-500">{voice.rate.toFixed(1)}×</span>
            </label>
          </div>
        </div>
      )}

      {/* Input row */}
      <div className="px-4 py-3 border-t border-gray-800 bg-gray-950/40">
        {voice.sttError && <p className="text-[10px] text-amber-400 mb-1.5">{voice.sttError}</p>}
        <div className="flex items-end gap-2">
          <button
            onClick={() => setShowVoiceSettings(v => !v)}
            className={`p-2 rounded-lg transition-colors ${showVoiceSettings ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-white hover:bg-gray-800'}`}
            title="Voice settings"
          >
            ⚙️
          </button>
          <button
            onClick={() => (voice.isListening ? voice.stopListening() : voice.startListening())}
            disabled={!voice.sttSupported || pending}
            className={`p-2 rounded-lg transition-colors disabled:opacity-40 ${
              voice.isListening ? 'bg-red-600/30 text-red-300 animate-pulse' : 'text-gray-500 hover:text-white hover:bg-gray-800'
            }`}
            title={voice.isListening
              ? (voice.method === 'browser' ? 'Stop listening (keeps text for editing)' : 'Stop recording and transcribe')
              : 'Speak your message'}
          >
            🎙️
          </button>
          <button
            onClick={() => voice.setAutoSend(!voice.autoSend)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              voice.autoSend ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/40' : 'text-gray-500 border border-gray-700 hover:text-gray-300'
            }`}
            title={voice.autoSend ? 'Auto-send after you finish speaking: ON' : 'Auto-send after you finish speaking: OFF (press Send yourself)'}
          >
            ⚡ auto
          </button>
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                doSend(input);
              }
            }}
            placeholder={pending ? 'Waiting for the Chairman…' : 'Message the Chairman… (Enter to send)'}
            rows={1}
            className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 resize-none focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={() => doSend(input)}
            disabled={!input.trim() || pending}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
