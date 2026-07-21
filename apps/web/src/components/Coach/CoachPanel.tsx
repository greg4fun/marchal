import { useState, useEffect, useRef, useCallback } from 'react';
import {
  useCoachMessages, useSendCoachMessage, useClearCoachHistory,
  useCoachContext, useLatestCheckin, useRefreshAllProjectKnowledge,
} from '../../hooks/useCoach';
import { useStreak } from '../../hooks/useProjects';
import { CoachProfileSetup } from './CoachProfileSetup';

// Voice settings keys
const VOICE_INPUT_KEY = 'coach-voice-input';
const VOICE_OUTPUT_KEY = 'coach-voice-output';
const VOICE_METHOD_KEY = 'coach-voice-method'; // 'browser' | 'whisper'

export function CoachPanel() {
  const [open, setOpen] = useState(() => localStorage.getItem('coach-panel-open') === 'true');

  useEffect(() => {
    function handleOpenCoach() { setOpen(true); }
    window.addEventListener('open-coach-panel', handleOpenCoach);
    return () => window.removeEventListener('open-coach-panel', handleOpenCoach);
  }, []);
  const [input, setInput] = useState('');
  const [showProfile, setShowProfile] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { data: messages } = useCoachMessages();
  const { send, isStreaming, streamingContent, actions } = useSendCoachMessage();
  const clearHistory = useClearCoachHistory();
  const { data: context } = useCoachContext();
  const { data: checkin } = useLatestCheckin();
  const { data: streakData } = useStreak();
  const refreshKnowledge = useRefreshAllProjectKnowledge();

  // Voice state
  const [voiceInputEnabled, setVoiceInputEnabled] = useState(() => localStorage.getItem(VOICE_INPUT_KEY) === 'true');
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(() => localStorage.getItem(VOICE_OUTPUT_KEY) === 'true');
  const [voiceMethod, setVoiceMethod] = useState<'browser' | 'whisper'>(() => (localStorage.getItem(VOICE_METHOD_KEY) as any) || 'browser');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState(() => localStorage.getItem('coach-voice-uri') || '');
  const [speechRate, setSpeechRate] = useState(() => parseFloat(localStorage.getItem('coach-voice-rate') || '1.0'));
  const recognitionRef = useRef<any>(null);
  const lastSpokenRef = useRef<string>('');

  // Load available voices
  useEffect(() => {
    function loadVoices() {
      const voices = window.speechSynthesis?.getVoices() || [];
      setAvailableVoices(voices);
      // If no voice selected yet, pick a good English default
      if (!selectedVoiceUri && voices.length > 0) {
        const preferred = voices.find(v => v.lang.startsWith('en') && v.name.includes('Samantha'))
          || voices.find(v => v.lang.startsWith('en') && v.localService)
          || voices.find(v => v.lang.startsWith('en'))
          || voices[0];
        if (preferred) setSelectedVoiceUri(preferred.voiceURI);
      }
    }
    loadVoices();
    window.speechSynthesis?.addEventListener('voiceschanged', loadVoices);
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', loadVoices);
  }, []);

  // Persist voice settings
  useEffect(() => { localStorage.setItem(VOICE_INPUT_KEY, String(voiceInputEnabled)); }, [voiceInputEnabled]);
  useEffect(() => { localStorage.setItem(VOICE_OUTPUT_KEY, String(voiceOutputEnabled)); }, [voiceOutputEnabled]);
  useEffect(() => { localStorage.setItem(VOICE_METHOD_KEY, voiceMethod); }, [voiceMethod]);
  useEffect(() => { localStorage.setItem('coach-voice-uri', selectedVoiceUri); }, [selectedVoiceUri]);
  useEffect(() => { localStorage.setItem('coach-voice-rate', String(speechRate)); }, [speechRate]);

  // Voice output: speak new assistant messages
  useEffect(() => {
    if (!voiceOutputEnabled || !messages?.length) return;
    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.role === 'assistant' && lastMsg.content !== lastSpokenRef.current) {
      lastSpokenRef.current = lastMsg.content;
      // Strip tool action prefixes from content
      const cleanText = lastMsg.content.replace(/\[.*?\]\n*/g, '').trim();
      if (cleanText) speakText(cleanText);
    }
  }, [messages, voiceOutputEnabled]);

  function speakText(text: string) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = speechRate;
    utterance.pitch = 1.0;
    // Use selected voice
    if (selectedVoiceUri) {
      const voice = availableVoices.find(v => v.voiceURI === selectedVoiceUri);
      if (voice) utterance.voice = voice;
    }
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }

  function stopSpeaking() {
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }

  // Voice input: browser SpeechRecognition
  function startListening() {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Speech recognition not supported in this browser. Try Chrome.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setInput(transcript);
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognition.onerror = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }

  function stopListening() {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsListening(false);
  }

  useEffect(() => {
    localStorage.setItem('coach-panel-open', String(open));
  }, [open]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  async function handleSend() {
    const msg = input.trim();
    if (!msg || isStreaming) return;
    setInput('');
    try {
      await send(msg);
    } catch (err: any) {
      alert(err.message);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleClear() {
    if (confirm('Clear all coach conversation history?')) {
      clearHistory.mutate();
    }
  }

  function formatTime(iso: string) {
    const d = new Date(iso);
    const now = Date.now();
    const diff = Math.floor((now - d.getTime()) / 60000);
    if (diff < 1) return 'just now';
    if (diff < 60) return `${diff}m ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
    return d.toLocaleDateString();
  }

  // Mobile detection
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  return (
    <>
      {/* Tab (always visible when closed) */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-50 w-11 h-[120px] bg-gray-900 border border-r-0 border-gray-700 rounded-l-xl flex flex-col items-center justify-center gap-1 hover:bg-gray-800 transition-colors group"
        >
          <span className="text-lg">&#9889;</span>
          <span className="text-[10px] font-medium text-gray-400 group-hover:text-white writing-mode-vertical"
            style={{ writingMode: 'vertical-rl', textOrientation: 'mixed' }}
          >
            Coach
          </span>
        </button>
      )}

      {/* Backdrop */}
      {open && (
        <div
          className={`fixed inset-0 z-40 transition-all ${isMobile ? 'bg-black/50' : 'bg-black/20 backdrop-blur-[1px]'}`}
          onClick={() => setOpen(false)}
        />
      )}

      {/* Panel */}
      {open && (
        <div
          className={`fixed z-50 bg-gray-950 border-gray-700 flex flex-col transition-transform ${
            isMobile
              ? 'inset-x-0 bottom-0 h-[70vh] border-t rounded-t-2xl'
              : 'right-0 top-0 bottom-0 w-[380px] border-l'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800 flex-shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-lg">&#9889;</span>
              <span className="font-semibold text-white text-sm">Your Coach</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => refreshKnowledge.mutate()}
                disabled={refreshKnowledge.isPending}
                className="p-1.5 rounded text-gray-500 hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors text-xs disabled:opacity-50"
                title={refreshKnowledge.isSuccess ? `Queued refresh for ${refreshKnowledge.data?.queued ?? 0} project(s)` : 'Refresh project knowledge across the fleet'}
              >
                {refreshKnowledge.isPending ? '⟳' : '↻'}
              </button>
              <button
                onClick={handleClear}
                className="p-1.5 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors text-xs"
                title="Clear history"
              >
                &#128465;
              </button>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 rounded text-gray-500 hover:text-white hover:bg-gray-800 transition-colors text-sm"
              >
                &#10005;
              </button>
            </div>
          </div>

          {/* Status bar */}
          <div className="px-4 py-2 border-b border-gray-800/50 flex items-center gap-3 flex-shrink-0">
            {checkin?.energy_level && (
              <span className="text-xs text-gray-400">
                Energy: <span className="text-white">{checkin.energy_level}/10</span>
                {checkin.energy_level >= 7 ? ' &#128293;' : checkin.energy_level >= 4 ? '' : ' &#128148;'}
              </span>
            )}
            {streakData?.current_streak > 0 && (
              <span className="text-xs text-gray-400">
                Streak: <span className="text-orange-400">{streakData.current_streak}d</span>
              </span>
            )}
          </div>

          {/* Context pills */}
          {context && (
            <div className="px-4 py-2 border-b border-gray-800/50 flex items-center gap-1.5 flex-wrap flex-shrink-0">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-800 text-gray-400">
                {context.projectCount} projects
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 text-green-400">
                {context.activeProjects?.length || 0} active
              </span>
              {context.stalledProjects?.length > 0 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400">
                  {context.stalledProjects.length} stalled
                </span>
              )}
              {(() => {
                const k = context.knowledgeFreshness;
                if (!k || k.total_active === 0) return null;
                const stale = (k.stale || 0) + (k.never_refreshed || 0);
                const pending = k.refresh_pending || 0;
                if (stale === 0 && pending === 0) {
                  return (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 text-green-400/80" title="Project memory is fresh across all active projects">
                      memory fresh
                    </span>
                  );
                }
                return (
                  <>
                    {stale > 0 && (
                      <span
                        className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 cursor-pointer hover:bg-amber-500/20"
                        title="Queue a knowledge refresh across all stale projects"
                        onClick={() => refreshKnowledge.mutate()}
                      >
                        {stale} stale memory
                      </span>
                    )}
                    {pending > 0 && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300" title="Fleet agent is refreshing these projects">
                        {pending} refreshing
                      </span>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {(!messages || messages.length === 0) && !isStreaming && (
              <div className="text-center py-8">
                <p className="text-sm text-gray-500">No conversation yet.</p>
                <p className="text-xs text-gray-600 mt-1">Say hi or ask for advice on your projects.</p>
              </div>
            )}

            {messages?.map((msg: any) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-lg px-3 py-2 ${
                  msg.role === 'user'
                    ? 'bg-indigo-600/20 border border-indigo-500/20 text-gray-200'
                    : 'bg-gray-800/50 border border-gray-700/50 text-gray-300'
                }`}>
                  {msg.role === 'assistant' && (
                    <div className="text-[10px] text-gray-500 mb-1">Coach &middot; {formatTime(msg.created_at)}</div>
                  )}
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                </div>
              </div>
            ))}

            {/* Streaming message */}
            {/* Tool actions */}
            {actions.length > 0 && (
              <div className="space-y-1">
                {actions.map((action, i) => (
                  <div key={i} className="flex justify-center">
                    <span className="text-[10px] px-2 py-1 rounded-full bg-green-500/10 text-green-400 border border-green-500/20">
                      {action.type === 'task_created' ? '+ Task' : action.type === 'note_created' ? '+ Note' : action.type === 'task_updated' ? 'Updated' : action.type}: {action.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {isStreaming && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-lg px-3 py-2 bg-gray-800/50 border border-gray-700/50 text-gray-300">
                  <div className="text-[10px] text-gray-500 mb-1">Coach</div>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">
                    {streamingContent || ''}
                    <span className="inline-block w-1.5 h-4 bg-indigo-400 ml-0.5 animate-pulse" />
                  </p>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Profile setup nudge */}
          {context && !context.profileComplete && (
            <div className="px-4 py-2 border-t border-gray-800/50 flex-shrink-0">
              <button
                onClick={() => setShowProfile(true)}
                className="w-full text-xs text-indigo-400 hover:text-indigo-300 py-1.5 rounded-lg hover:bg-indigo-500/10 transition-colors"
              >
                Setup Profile ({context.profileCompletionPct}% complete) — helps your coach give better advice
              </button>
            </div>
          )}

          {/* Voice settings */}
          {showVoiceSettings && (
            <div className="px-4 py-2 border-t border-gray-800 bg-gray-900/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">Voice Input</span>
                <button
                  onClick={() => setVoiceInputEnabled(!voiceInputEnabled)}
                  className={`relative w-8 h-4 rounded-full transition-colors ${voiceInputEnabled ? 'bg-indigo-600' : 'bg-gray-700'}`}
                >
                  <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${voiceInputEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </button>
              </div>
              {voiceInputEnabled && (
                <div className="flex gap-1">
                  <button
                    onClick={() => setVoiceMethod('browser')}
                    className={`px-2 py-1 rounded text-[10px] ${voiceMethod === 'browser' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400'}`}
                  >
                    Browser (local)
                  </button>
                  <button
                    onClick={() => setVoiceMethod('whisper')}
                    className={`px-2 py-1 rounded text-[10px] ${voiceMethod === 'whisper' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-400'}`}
                  >
                    Whisper (server)
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">Voice Output (TTS)</span>
                <button
                  onClick={() => { setVoiceOutputEnabled(!voiceOutputEnabled); if (voiceOutputEnabled) stopSpeaking(); }}
                  className={`relative w-8 h-4 rounded-full transition-colors ${voiceOutputEnabled ? 'bg-indigo-600' : 'bg-gray-700'}`}
                >
                  <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${voiceOutputEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                </button>
              </div>
              {voiceOutputEnabled && availableVoices.length > 0 && (
                <>
                  <div>
                    <span className="text-[10px] text-gray-500">Voice</span>
                    <select
                      value={selectedVoiceUri}
                      onChange={(e) => setSelectedVoiceUri(e.target.value)}
                      className="w-full bg-gray-800 text-xs text-gray-300 rounded px-2 py-1.5 mt-0.5 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {availableVoices.map(v => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang}){v.localService ? '' : ' [online]'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-gray-500 w-8">Speed</span>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      value={speechRate}
                      onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                      className="flex-1 accent-indigo-500 h-1"
                    />
                    <span className="text-[10px] text-gray-400 w-6 text-right">{speechRate}x</span>
                  </div>
                  <button
                    onClick={() => speakText('This is how your coach will sound.')}
                    className="text-[10px] text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    Test voice
                  </button>
                </>
              )}
            </div>
          )}

          {/* Input */}
          <div className="px-4 py-3 border-t border-gray-800 flex-shrink-0">
            {/* Speaking indicator */}
            {isSpeaking && (
              <div className="flex items-center justify-between mb-2 px-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                  <span className="text-[10px] text-green-400">Speaking...</span>
                </div>
                <button onClick={stopSpeaking} className="text-[10px] text-gray-500 hover:text-red-400">Stop</button>
              </div>
            )}
            <div className="flex gap-2">
              {/* Voice settings toggle */}
              <button
                onClick={() => setShowVoiceSettings(!showVoiceSettings)}
                className={`p-2 rounded-lg transition-colors flex-shrink-0 ${showVoiceSettings ? 'bg-indigo-600/20 text-indigo-400' : 'bg-gray-800 text-gray-500 hover:text-gray-300'}`}
                title="Voice settings"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </button>

              {/* Mic button */}
              {voiceInputEnabled && (
                <button
                  onClick={isListening ? stopListening : startListening}
                  disabled={isStreaming}
                  className={`p-2 rounded-lg transition-colors flex-shrink-0 ${
                    isListening
                      ? 'bg-red-600 text-white animate-pulse'
                      : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
                  } disabled:opacity-50`}
                  title={isListening ? 'Stop listening' : 'Start voice input'}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4M12 15a3 3 0 003-3V5a3 3 0 00-6 0v7a3 3 0 003 3z" />
                  </svg>
                </button>
              )}

              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isListening ? 'Listening...' : 'Ask your coach...'}
                className={`flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none ${isListening ? 'border border-red-500/30' : ''}`}
                rows={1}
                disabled={isStreaming}
              />
              <button
                onClick={handleSend}
                disabled={!input.trim() || isStreaming}
                className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50 flex-shrink-0"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile setup overlay */}
      {showProfile && <CoachProfileSetup onClose={() => setShowProfile(false)} />}
    </>
  );
}
