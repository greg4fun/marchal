import * as Speech from 'expo-speech';
import { Audio } from 'expo-av';

// TTS for board calls/chat. Ported from apps/web/src/hooks/useVoice.ts
// (cleanForSpeech/extractSpeechTail) with mobile-specific handling: decision
// blocks are stripped (they render as buttons, not prose), long text is
// chunked for Android's utterance cap, and the audio session is flipped out
// of recording mode so iOS routes speech to the speaker, not the earpiece.

// Strip ```decision blocks, other code fences and markdown noise before speaking.
export function cleanForSpeech(content: string): string {
  return content
    .replace(/```decision\s*\n[\s\S]*?```/g, ' ')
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
  const lastPara = cleanForSpeech(paragraphs[paragraphs.length - 1] || cleaned);
  const tailSentences = lastPara.split(/(?<=[.!?])\s+/).filter(Boolean).slice(-2).join(' ');
  return tailSentences.length > 300 ? tailSentences.slice(-300) : tailSentences;
}

// Android hard-caps utterances around 4000 chars — split on sentence
// boundaries well under that and chain the chunks via onDone.
const CHUNK_LIMIT = 3000;

function chunkForSpeech(text: string): string[] {
  if (text.length <= CHUNK_LIMIT) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > CHUNK_LIMIT) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

let speaking = false;
let cancelled = false;

export function isSpeaking(): boolean {
  return speaking;
}

export async function stopSpeaking(): Promise<void> {
  cancelled = true;
  speaking = false;
  try { await Speech.stop(); } catch { /* already stopped */ }
}

export interface SpeakOptions {
  rate?: number;
  onDone?: () => void;
}

export async function speak(text: string, opts: SpeakOptions = {}): Promise<void> {
  const cleaned = text.trim();
  if (!cleaned) { opts.onDone?.(); return; }

  // Leaving the audio session in recording mode makes iOS play TTS through
  // the earpiece at whisper volume — flip it before every speak.
  try {
    await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
  } catch { /* non-fatal */ }

  await stopSpeaking();
  cancelled = false;
  speaking = true;

  const chunks = chunkForSpeech(cleaned);
  const speakChunk = (i: number) => {
    if (cancelled || i >= chunks.length) {
      speaking = false;
      if (!cancelled) opts.onDone?.();
      return;
    }
    Speech.speak(chunks[i], {
      language: 'en-US',
      rate: opts.rate ?? 1,
      onDone: () => speakChunk(i + 1),
      onStopped: () => { speaking = false; },
      onError: () => { speaking = false; opts.onDone?.(); },
    });
  };
  speakChunk(0);
}

// Speak only the reply's closing question/tail — calls are conversational,
// full replies can be thousands of chars of markdown.
export function speakTail(content: string, opts: SpeakOptions = {}): Promise<void> {
  return speak(extractSpeechTail(content), opts);
}

// Speak the whole reply (the per-message "Read all" action).
export function speakAll(content: string, opts: SpeakOptions = {}): Promise<void> {
  return speak(cleanForSpeech(content), opts);
}
