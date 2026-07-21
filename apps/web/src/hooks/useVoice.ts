import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

// Voice input/output for chat surfaces. Self-contained: browser SpeechRecognition
// (primary) or server Whisper via MediaRecorder → /transcribe (alternative), plus
// speechSynthesis TTS with a "speak only the reply's tail/question" mode.
// Prefs persist to localStorage under `${storagePrefix}-*` (mirrors coach-voice-*).

export interface UseVoiceOptions {
  storagePrefix: string;
  onTranscript: (text: string) => void;
  onAutoSend: (finalText: string) => void;
}

// Strip [action] pill prefixes, code fences and markdown noise before speaking.
export function cleanForSpeech(content: string): string {
  return content
    .replace(/\[.*?\]\n*/g, '')
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/[*_#`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Pick the reply's closing question (or last paragraph tail) for auto-TTS.
export function extractSpeechTail(content: string): string {
  const paragraphs = content.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const cleaned = cleanForSpeech(content);
  if (!cleaned) return '';
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  // Last sentence ending in '?' that sits in the final quarter of the text.
  for (let i = sentences.length - 1; i >= 0; i--) {
    const s = sentences[i];
    if (s.endsWith('?')) {
      const pos = cleaned.lastIndexOf(s);
      if (pos >= cleaned.length * 0.75 - s.length) {
        return (s.length < 40 && i > 0 ? `${sentences[i - 1]} ${s}` : s);
      }
      break;
    }
  }
  // Fallback: tail of the last paragraph, capped at 2 sentences / ~300 chars.
  const lastPara = cleanForSpeech(paragraphs[paragraphs.length - 1] || cleaned);
  const tailSentences = lastPara.split(/(?<=[.!?])\s+/).filter(Boolean).slice(-2).join(' ');
  return tailSentences.length > 300 ? tailSentences.slice(-300) : tailSentences;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function useVoice({ storagePrefix, onTranscript, onAutoSend }: UseVoiceOptions) {
  const key = (suffix: string) => `${storagePrefix}-${suffix}`;

  // ── prefs (persisted) ──
  const [method, setMethod] = useState<'browser' | 'whisper'>(
    () => (localStorage.getItem(key('method')) as 'browser' | 'whisper') || 'browser'
  );
  const [autoSend, setAutoSend] = useState(() => localStorage.getItem(key('autosend')) === 'true');
  const [ttsEnabled, setTtsEnabled] = useState(() => localStorage.getItem(key('output')) !== 'false');
  const [voiceUri, setVoiceUri] = useState(() => localStorage.getItem(key('uri')) || '');
  const [rate, setRate] = useState(() => parseFloat(localStorage.getItem(key('rate')) || '1'));
  useEffect(() => { localStorage.setItem(key('method'), method); }, [method]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem(key('autosend'), String(autoSend)); }, [autoSend]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem(key('output'), String(ttsEnabled)); }, [ttsEnabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (voiceUri) localStorage.setItem(key('uri'), voiceUri); }, [voiceUri]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem(key('rate'), String(rate)); }, [rate]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── TTS ──
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  useEffect(() => {
    const load = () => {
      const list = window.speechSynthesis?.getVoices() || [];
      setVoices(list);
      setVoiceUri(prev => {
        if (prev) return prev;
        const preferred = list.find(v => v.name === 'Samantha') || list.find(v => v.lang.startsWith('en'));
        return preferred?.voiceURI || '';
      });
    };
    load();
    window.speechSynthesis?.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', load);
  }, []);

  const stopSpeaking = useCallback(() => {
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  }, []);

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    const voice = voices.find(v => v.voiceURI === voiceUri);
    if (voice) utterance.voice = voice;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, [rate, voiceUri, voices]);

  const speakTail = useCallback((content: string) => speak(extractSpeechTail(content)), [speak]);

  // ── STT ──
  const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const sttSupported = !!SpeechRecognitionCtor || !!navigator.mediaDevices?.getUserMedia;
  const [isListening, setIsListening] = useState(false);
  const [sttError, setSttError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const finalRef = useRef('');
  const manualStopRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // Keep latest callbacks/flags without re-creating recognition handlers.
  const cbRef = useRef({ onTranscript, onAutoSend, autoSend });
  useEffect(() => { cbRef.current = { onTranscript, onAutoSend, autoSend }; }, [onTranscript, onAutoSend, autoSend]);

  const startBrowserListening = useCallback(() => {
    if (!SpeechRecognitionCtor) { setSttError('Speech recognition not supported in this browser'); return; }
    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    finalRef.current = '';
    manualStopRef.current = false;
    recognition.onresult = (event: any) => {
      let finals = '';
      let full = '';
      for (let i = 0; i < event.results.length; i++) {
        full += event.results[i][0].transcript;
        if (event.results[i].isFinal) finals += event.results[i][0].transcript;
      }
      finalRef.current = finals;
      cbRef.current.onTranscript(full);
    };
    recognition.onend = () => {
      setIsListening(false);
      const finalText = finalRef.current.trim();
      // Auto-send only on a natural end with a final result — manual stop or
      // interim-only garble leaves the text in the input for editing.
      if (cbRef.current.autoSend && !manualStopRef.current && finalText) {
        cbRef.current.onAutoSend(finalText);
      }
    };
    recognition.onerror = (event: any) => {
      setIsListening(false);
      if (event.error === 'not-allowed') setSttError('Microphone access denied — allow it in the browser settings');
      // 'no-speech' and 'aborted' are silent no-ops.
    };
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, [SpeechRecognitionCtor]);

  const startWhisperListening = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      chunksRef.current = [];
      manualStopRef.current = false;
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setIsListening(false);
        const wasManualStop = manualStopRef.current;
        try {
          const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
          if (blob.size < 1000) return;
          const base64 = await blobToBase64(blob);
          const { transcription } = await api.transcribeAudio(base64);
          const text = (transcription || '').trim();
          if (!text) return;
          cbRef.current.onTranscript(text);
          // Whisper mode records until the user taps stop, so the mic tap IS the
          // natural end — auto-send applies unless it errored.
          if (cbRef.current.autoSend && !wasManualStop) cbRef.current.onAutoSend(text);
        } catch {
          setSttError('Transcription failed — try again');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      setSttError('Microphone access denied — allow it in the browser settings');
      setIsListening(false);
    }
  }, []);

  const startListening = useCallback(() => {
    setSttError(null);
    stopSpeaking(); // never let TTS feed the mic
    if (method === 'whisper') void startWhisperListening();
    else startBrowserListening();
  }, [method, startBrowserListening, startWhisperListening, stopSpeaking]);

  const stopListening = useCallback((opts?: { cancel?: boolean }) => {
    // Browser mode: a manual stop always means "let me edit" — no auto-send
    // (natural silence end is what auto-sends). Whisper mode: the stop tap IS
    // the natural end, so auto-send applies unless cancel=true.
    if (opts?.cancel || method === 'browser') manualStopRef.current = true;
    recognitionRef.current?.stop();
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
  }, [method]);

  useEffect(() => () => {
    recognitionRef.current?.abort?.();
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    window.speechSynthesis?.cancel();
  }, []);

  return {
    // STT
    isListening, startListening, stopListening, sttSupported, sttError,
    method, setMethod, autoSend, setAutoSend,
    // TTS
    isSpeaking, speak, speakTail, stopSpeaking,
    ttsEnabled, setTtsEnabled, voices, voiceUri, setVoiceUri, rate, setRate,
  };
}
