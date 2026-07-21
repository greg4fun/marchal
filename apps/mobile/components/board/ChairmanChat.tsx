import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, ScrollView, StyleSheet, Pressable,
  ActivityIndicator, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Markdown from 'react-native-markdown-display';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { parseDecisionBlock, stripDecisionBlock, useTerminalApprovals } from '@/lib/decisions';
import { ApprovalCard } from '@/components/board/ApprovalCard';
import { DecisionCard } from '@/components/board/DecisionCard';

interface Msg {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  status: 'pending' | 'processing' | 'complete' | 'error';
  error?: string | null;
  source?: string;
  created_at: string;
}

// A turn is in flight when the newest user/system row hasn't been answered.
function turnPending(msgs: Msg[]): boolean {
  if (!msgs.length) return false;
  const last = msgs[msgs.length - 1];
  return last.role !== 'assistant' && (last.status === 'pending' || last.status === 'processing');
}

const SOURCE_LABEL: Record<string, string> = {
  checkin: 'Check-in',
  ai_news: 'AI News',
  reading_list: 'Reading list',
  open_tabs: 'Open tabs',
  board_meeting: 'Board meeting',
  meeting_actionable: 'Actionable',
  system: 'System',
};

export function ChairmanChat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { approvals, answer: answerApproval } = useTerminalApprovals();

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const rows = await api.getChairmanMessages(200);
      setMessages(rows as Msg[]);
    } catch {
      /* keep prior */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Poll only while a reply is being generated (chairman bridge is async).
  useEffect(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (turnPending(messages)) {
      pollRef.current = setInterval(() => load(true), 3000);
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [messages, load]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [messages]);

  async function sendContent(content: string) {
    if (!content || sending) return;
    setSending(true);
    haptic.press();
    const optimistic: Msg = {
      id: `tmp-${Date.now()}`, role: 'user', content, status: 'pending',
      source: 'user', created_at: new Date().toISOString(),
    };
    setMessages(m => [...m, optimistic]);
    try {
      await api.sendChairmanMessage(content);
      await load(true);
    } catch (err: any) {
      setMessages(m => m.filter(x => x.id !== optimistic.id));
      Alert.alert('Send failed', err.message || 'Could not reach the Chairman');
      throw err;
    } finally {
      setSending(false);
    }
  }

  async function send() {
    const content = input.trim();
    if (!content) return;
    setInput('');
    await sendContent(content).catch(() => setInput(content));
  }

  function confirmClear() {
    Alert.alert('Clear chat', 'Delete the entire Chairman conversation?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear', style: 'destructive', onPress: async () => {
          try { await api.clearChairmanMessages(); setMessages([]); haptic.success(); }
          catch (e: any) { Alert.alert('Error', e.message); }
        },
      },
    ]);
  }

  const pending = turnPending(messages);
  // Only the newest decision block stays tappable — older ones dim.
  const lastDecisionMsgId = [...messages].reverse()
    .find(m => m.role === 'assistant' && parseDecisionBlock(m.content))?.id;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <View style={s.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <View style={s.avatar}><Text style={{ fontSize: 16 }}>🎩</Text></View>
          <View>
            <Text style={s.headerTitle}>Chairman</Text>
            <Text style={s.headerSub}>{pending ? 'Thinking…' : 'Board orchestrator'}</Text>
          </View>
        </View>
        {messages.length > 0 && (
          <Pressable onPress={confirmClear} hitSlop={10}>
            <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={s.list}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 && (
            <View style={s.center}>
              <Text style={{ fontSize: 40, marginBottom: spacing.sm }}>🎩</Text>
              <Text style={s.emptyTitle}>Talk to your Chairman</Text>
              <Text style={s.emptyBody}>Ask about the portfolio, revenue plan, or what the board should do next.</Text>
            </View>
          )}

          {messages.map(m => {
            if (m.role === 'system' || (m.source && m.source !== 'user' && m.role !== 'assistant')) {
              return (
                <View key={m.id} style={s.systemRow}>
                  <View style={s.systemPill}>
                    {m.source && SOURCE_LABEL[m.source] && (
                      <Text style={s.systemSource}>{SOURCE_LABEL[m.source]}</Text>
                    )}
                    <Text style={s.systemText}>{m.content}</Text>
                  </View>
                </View>
              );
            }
            const isUser = m.role === 'user';
            const decision = m.role === 'assistant' ? parseDecisionBlock(m.content) : null;
            const prose = decision ? stripDecisionBlock(m.content) : m.content;
            return (
              <View key={m.id} style={{ gap: spacing.sm }}>
                <View style={[s.bubbleRow, isUser ? s.rowRight : s.rowLeft]}>
                  <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleAsst, m.status === 'error' && s.bubbleError]}>
                    {isUser ? (
                      <Text style={s.userText}>{m.content}</Text>
                    ) : (
                      <Markdown style={mdStyles}>{prose || '…'}</Markdown>
                    )}
                    {m.status === 'error' && m.error && (
                      <Text style={s.errText}>{m.error}</Text>
                    )}
                  </View>
                </View>
                {decision && (
                  <DecisionCard
                    decision={decision}
                    active={m.id === lastDecisionMsgId && !pending}
                    onPick={(msg) => sendContent(msg)}
                  />
                )}
              </View>
            );
          })}

          {approvals.map(a => (
            <ApprovalCard key={a.id} approval={a} onAnswer={answerApproval} />
          ))}

          {pending && (
            <View style={[s.bubbleRow, s.rowLeft]}>
              <View style={[s.bubble, s.bubbleAsst, s.typing]}>
                <ActivityIndicator size="small" color={colors.accentLight} />
                <Text style={s.typingText}>Chairman is replying…</Text>
              </View>
            </View>
          )}
          <View style={{ height: spacing.md }} />
        </ScrollView>
      )}

      <View style={s.inputBar}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="Message the Chairman…"
          placeholderTextColor={colors.textMuted}
          style={s.input}
          multiline
          onSubmitEditing={send}
          blurOnSubmit={false}
        />
        <Pressable
          onPress={send}
          disabled={!input.trim() || sending}
          style={[s.sendBtn, (!input.trim() || sending) && { opacity: 0.4 }]}
        >
          {sending
            ? <ActivityIndicator size="small" color="#fff" />
            : <Ionicons name="arrow-up" size={20} color="#fff" />}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  headerRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.cardBorder,
  },
  avatar: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accentSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  headerSub: { color: colors.textMuted, fontSize: fontSize.xs },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold, marginBottom: spacing.xs },
  emptyBody: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center', lineHeight: 20 },

  list: { padding: spacing.md, gap: spacing.sm, flexGrow: 1 },

  bubbleRow: { flexDirection: 'row', marginBottom: 2 },
  rowRight: { justifyContent: 'flex-end' },
  rowLeft: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '86%', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  bubbleUser: { backgroundColor: colors.accent, borderBottomRightRadius: radius.xs },
  bubbleAsst: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder, borderBottomLeftRadius: radius.xs },
  bubbleError: { borderColor: colors.red },
  userText: { color: '#fff', fontSize: fontSize.md, lineHeight: 21 },
  errText: { color: colors.red, fontSize: fontSize.xs, marginTop: 4 },

  systemRow: { alignItems: 'center', marginVertical: spacing.xs },
  systemPill: {
    backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.cardBorder,
    borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, maxWidth: '92%',
  },
  systemSource: {
    color: colors.accentLight, fontSize: 10, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 2,
  },
  systemText: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },

  typing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typingText: { color: colors.textMuted, fontSize: fontSize.sm },

  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm,
    padding: spacing.sm, borderTopWidth: 1, borderTopColor: colors.cardBorder,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1, backgroundColor: colors.card, borderRadius: radius.lg,
    borderWidth: 1, borderColor: colors.cardBorder,
    paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm,
    color: colors.text, fontSize: fontSize.md, maxHeight: 120,
  },
  sendBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accent,
    alignItems: 'center', justifyContent: 'center',
  },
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
