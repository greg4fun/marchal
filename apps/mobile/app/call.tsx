import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet, ScrollView, ActivityIndicator, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { useKeepAwake } from 'expo-keep-awake';
import Markdown from 'react-native-markdown-display';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { speak, speakTail, speakAll, stopSpeaking } from '@/lib/speech';
import { parseDecisionBlock, stripDecisionBlock, useTerminalApprovals } from '@/lib/decisions';
import { ApprovalCard } from '@/components/board/ApprovalCard';
import { DecisionCard } from '@/components/board/DecisionCard';

// Voice call with a board member (chairman for now — Phase 2 opens the rest
// of the roster). Tap-to-talk: record → Whisper transcribe → chairman chat
// turn → reply spoken aloud. Fleet approval dialogs and chairman decision
// blocks render as tappable cards inside the call transcript.

type CallState = 'idle' | 'recording' | 'transcribing' | 'waiting' | 'speaking';

interface Msg {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  status: 'pending' | 'processing' | 'complete' | 'error';
  error?: string | null;
  source?: string;
  created_at: string;
}

function turnPending(msgs: Msg[]): boolean {
  if (!msgs.length) return false;
  const last = msgs[msgs.length - 1];
  return last.role !== 'assistant' && (last.status === 'pending' || last.status === 'processing');
}

// Chairman turns run a full Claude CLI session — 20-60s is normal. Rotate
// status lines so the wait reads as work, not a hang.
const WAIT_LINES = [
  'Chairman is thinking…',
  'Reviewing the portfolio…',
  'Consulting the numbers…',
  'Typically 20–60 seconds…',
  'Still working on it…',
];

export default function CallScreen() {
  useKeepAwake();
  const params = useLocalSearchParams<{ agent?: string }>();
  const agentName = params.agent || 'Chairman';

  const [callState, setCallState] = useState<CallState>('idle');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const recordingRef = useRef<Audio.Recording | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);
  const knownApprovalIdsRef = useRef<Set<string> | null>(null);
  const stateRef = useRef<CallState>('idle');
  stateRef.current = callState;

  const { approvals, answer: answerApproval } = useTerminalApprovals();

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const rows = await api.getChairmanMessages(60) as Msg[];
      setMessages(rows);
    } catch { /* keep prior */ } finally {
      setLoading(false);
    }
  }, []);

  // On mount: load history and mark the newest assistant message as already
  // spoken so we never TTS old history when joining the call.
  useEffect(() => {
    (async () => {
      try {
        const rows = await api.getChairmanMessages(60) as Msg[];
        const lastAssistant = [...rows].reverse().find(m => m.role === 'assistant');
        lastSpokenIdRef.current = lastAssistant?.id || null;
        setMessages(rows);
      } catch { /* empty call */ } finally {
        setLoading(false);
      }
    })();
    return () => { stopSpeaking(); };
  }, []);

  // Poll while a turn is in flight (chairman bridge is async).
  useEffect(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (turnPending(messages)) {
      pollRef.current = setInterval(() => load(true), 3000);
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [messages, load]);

  // Elapsed-seconds counter while waiting for the chairman.
  useEffect(() => {
    if (waitTimerRef.current) { clearInterval(waitTimerRef.current); waitTimerRef.current = null; }
    if (callState === 'waiting') {
      setWaitSeconds(0);
      waitTimerRef.current = setInterval(() => setWaitSeconds(sec => sec + 1), 1000);
    }
    return () => { if (waitTimerRef.current) clearInterval(waitTimerRef.current); };
  }, [callState]);

  // Speak newly arrived assistant replies (tail only) and settle the state machine.
  useEffect(() => {
    const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant' && m.status !== 'error');
    if (!lastAssistant || lastAssistant.id === lastSpokenIdRef.current) {
      if (!turnPending(messages) && stateRef.current === 'waiting') setCallState('idle');
      return;
    }
    lastSpokenIdRef.current = lastAssistant.id;
    haptic.success();
    setCallState('speaking');
    speakTail(lastAssistant.content, { onDone: () => setCallState('idle') });
  }, [messages]);

  // Announce approvals that appear mid-call; the first fetch just baselines.
  useEffect(() => {
    if (knownApprovalIdsRef.current === null) {
      if (approvals.length || messages.length) knownApprovalIdsRef.current = new Set(approvals.map(a => a.id));
      return;
    }
    const fresh = approvals.filter(a => !knownApprovalIdsRef.current!.has(a.id));
    if (fresh.length) {
      fresh.forEach(a => knownApprovalIdsRef.current!.add(a.id));
      haptic.press();
      if (stateRef.current === 'idle') {
        speak(`New approval needed: ${fresh[0].question}`);
      }
    }
  }, [approvals, messages.length]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [messages, approvals]);

  async function startRecording() {
    try {
      haptic.press();
      await stopSpeaking();
      await Audio.requestPermissionsAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = recording;
      setCallState('recording');
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => setRecordSeconds(sec => sec + 1), 1000);
    } catch {
      Alert.alert('Microphone error', 'Could not start recording');
      setCallState('idle');
    }
  }

  async function stopRecordingAndSend() {
    if (!recordingRef.current) return;
    haptic.tap();
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    setCallState('transcribing');
    try {
      await recordingRef.current.stopAndUnloadAsync();
      const uri = recordingRef.current.getURI();
      recordingRef.current = null;
      if (!uri) { setCallState('idle'); return; }
      const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const { transcription } = await api.transcribeAudio(base64);
      const text = (transcription || '').trim();
      if (!text) {
        setCallState('idle');
        Alert.alert('Nothing heard', 'Try speaking again');
        return;
      }
      await sendText(text);
    } catch (err: any) {
      setCallState('idle');
      Alert.alert('Voice error', err.message || 'Transcription failed');
    }
  }

  async function sendText(text: string) {
    const optimistic: Msg = {
      id: `tmp-${Date.now()}`, role: 'user', content: text, status: 'pending',
      source: 'user', created_at: new Date().toISOString(),
    };
    setMessages(m => [...m, optimistic]);
    setCallState('waiting');
    try {
      await api.sendChairmanMessage(text);
      await load(true);
    } catch (err: any) {
      setMessages(m => m.filter(x => x.id !== optimistic.id));
      setCallState('idle');
      Alert.alert('Send failed', err.message || 'Could not reach the Chairman');
    }
  }

  function endCall() {
    haptic.tap();
    stopSpeaking();
    if (recordingRef.current) recordingRef.current.stopAndUnloadAsync().catch(() => {});
    router.back();
  }

  function micTap() {
    if (callState === 'recording') void stopRecordingAndSend();
    else if (callState === 'idle' || callState === 'speaking') void startRecording();
  }

  // Transcript: recent context plus everything that arrives during the call.
  // (Server timestamps are SQLite UTC strings — don't compare against ISO.)
  const visible = messages.slice(-30);

  // The latest assistant decision block is the only active one.
  const lastDecisionMsgId = [...messages].reverse()
    .find(m => m.role === 'assistant' && parseDecisionBlock(m.content))?.id;

  const waitLine = WAIT_LINES[Math.min(Math.floor(waitSeconds / 12), WAIT_LINES.length - 1)];
  const micDisabled = callState === 'transcribing' || callState === 'waiting';

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={s.header}>
        <View style={s.headerLeft}>
          <View style={s.avatar}><Text style={{ fontSize: 20 }}>🎩</Text></View>
          <View>
            <Text style={s.name}>{agentName}</Text>
            <Text style={s.status}>
              {callState === 'recording' && `Listening… ${recordSeconds}s`}
              {callState === 'transcribing' && 'Transcribing…'}
              {callState === 'waiting' && `${waitLine} ${waitSeconds}s`}
              {callState === 'speaking' && 'Speaking…'}
              {callState === 'idle' && 'On call'}
            </Text>
          </View>
        </View>
        <Pressable onPress={endCall} style={s.endBtn}>
          <Ionicons name="call" size={20} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
        </Pressable>
      </View>

      {/* Transcript */}
      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={s.list}>
          {approvals.map(a => (
            <ApprovalCard key={a.id} approval={a} onAnswer={answerApproval} />
          ))}

          {visible.map(m => {
            const isUser = m.role === 'user';
            const decision = m.role === 'assistant' ? parseDecisionBlock(m.content) : null;
            const prose = decision ? stripDecisionBlock(m.content) : m.content;
            if (m.role === 'system') return null;
            return (
              <View key={m.id} style={{ gap: spacing.sm }}>
                <View style={[s.bubbleRow, isUser ? s.rowRight : s.rowLeft]}>
                  <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleAsst, m.status === 'error' && s.bubbleError]}>
                    {isUser ? (
                      <Text style={s.userText}>{m.content}</Text>
                    ) : (
                      <>
                        <Markdown style={mdStyles}>{prose || '…'}</Markdown>
                        <Pressable onPress={() => { setCallState('speaking'); void speakAll(m.content, { onDone: () => setCallState('idle') }); }} hitSlop={8} style={s.readAll}>
                          <Ionicons name="volume-high-outline" size={14} color={colors.textMuted} />
                          <Text style={s.readAllText}>Read all</Text>
                        </Pressable>
                      </>
                    )}
                    {m.status === 'error' && m.error && <Text style={s.errText}>{m.error}</Text>}
                  </View>
                </View>
                {decision && (
                  <DecisionCard
                    decision={decision}
                    active={m.id === lastDecisionMsgId && !turnPending(messages)}
                    onPick={(msg) => sendText(msg)}
                  />
                )}
              </View>
            );
          })}

          {turnPending(messages) && (
            <View style={[s.bubbleRow, s.rowLeft]}>
              <View style={[s.bubble, s.bubbleAsst, s.typing]}>
                <ActivityIndicator size="small" color={colors.accentLight} />
                <Text style={s.typingText}>{waitLine}</Text>
              </View>
            </View>
          )}
          <View style={{ height: spacing.lg }} />
        </ScrollView>
      )}

      {/* Mic */}
      <View style={s.micBar}>
        {callState === 'speaking' && (
          <Pressable onPress={() => { void stopSpeaking(); setCallState('idle'); }} style={s.stopSpeech}>
            <Ionicons name="stop-circle-outline" size={18} color={colors.textSecondary} />
            <Text style={s.stopSpeechText}>Stop speaking</Text>
          </Pressable>
        )}
        <Pressable
          onPress={micTap}
          disabled={micDisabled}
          style={[
            s.micBtn,
            callState === 'recording' && s.micRecording,
            micDisabled && { opacity: 0.4 },
          ]}
        >
          {callState === 'transcribing' || callState === 'waiting'
            ? <ActivityIndicator color="#fff" />
            : <Ionicons name={callState === 'recording' ? 'stop' : 'mic'} size={30} color="#fff" />}
        </Pressable>
        <Text style={s.micHint}>
          {callState === 'recording' ? 'Tap to send' : micDisabled ? 'You can still tap cards above' : 'Tap to speak'}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.cardBorder,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.accentSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  status: { color: colors.textMuted, fontSize: fontSize.xs },
  endBtn: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.red,
    alignItems: 'center', justifyContent: 'center',
  },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.md, gap: spacing.sm, flexGrow: 1 },

  bubbleRow: { flexDirection: 'row' },
  rowRight: { justifyContent: 'flex-end' },
  rowLeft: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '86%', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  bubbleUser: { backgroundColor: colors.accent, borderBottomRightRadius: radius.xs },
  bubbleAsst: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder, borderBottomLeftRadius: radius.xs },
  bubbleError: { borderColor: colors.red },
  userText: { color: '#fff', fontSize: fontSize.md, lineHeight: 21 },
  errText: { color: colors.red, fontSize: fontSize.xs, marginTop: 4 },
  readAll: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  readAllText: { color: colors.textMuted, fontSize: fontSize.xs },

  typing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typingText: { color: colors.textMuted, fontSize: fontSize.sm },

  micBar: { alignItems: 'center', paddingVertical: spacing.md, gap: spacing.sm },
  micBtn: {
    width: 72, height: 72, borderRadius: 36, backgroundColor: colors.accent,
    alignItems: 'center', justifyContent: 'center',
  },
  micRecording: { backgroundColor: colors.red },
  micHint: { color: colors.textMuted, fontSize: fontSize.xs },
  stopSpeech: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stopSpeechText: { color: colors.textSecondary, fontSize: fontSize.sm },
});

const mdStyles = {
  body: { color: colors.text, fontSize: fontSize.md },
  paragraph: { color: colors.text, lineHeight: 21, marginTop: 0, marginBottom: 6 },
  heading1: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' as const, marginBottom: 6 },
  heading2: { color: colors.text, fontSize: fontSize.md, fontWeight: '700' as const, marginBottom: 4 },
  heading3: { color: colors.text, fontSize: fontSize.md, fontWeight: '600' as const, marginBottom: 4 },
  strong: { color: colors.text, fontWeight: '700' as const },
  em: { fontStyle: 'italic' as const },
  bullet_list: { marginBottom: 4 },
  ordered_list: { marginBottom: 4 },
  list_item: { color: colors.text, marginBottom: 2 },
  code_inline: { backgroundColor: colors.bg, color: colors.accentLight, paddingHorizontal: 4, borderRadius: 3, fontFamily: 'monospace' as any },
  fence: { backgroundColor: colors.bg, color: colors.textSecondary, padding: 10, borderRadius: 8, fontFamily: 'monospace' as any, fontSize: fontSize.xs },
  code_block: { backgroundColor: colors.bg, color: colors.textSecondary, padding: 10, borderRadius: 8, fontFamily: 'monospace' as any, fontSize: fontSize.xs },
  link: { color: colors.accentLight },
  blockquote: { backgroundColor: colors.bg, borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 10, paddingVertical: 2, marginVertical: 4 },
};
