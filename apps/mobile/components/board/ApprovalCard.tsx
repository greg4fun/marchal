import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { TerminalApproval, DecisionOption, approvalOptions } from '@/lib/decisions';

// A fleet Claude Code session is stuck on an interactive dialog — render the
// dialog's own options as buttons. Options come from terminal_approvals
// options_json (parsed from the actual tmux pane), never from LLM output.
// Answering queues the keystroke; the fleet agent injects it within ~5s.

interface Props {
  approval: TerminalApproval;
  onAnswer: (id: string, option: DecisionOption) => Promise<void>;
}

export function ApprovalCard({ approval, onAnswer }: Props) {
  const [busy, setBusy] = useState(false);
  const options = approvalOptions(approval);
  const answered = approval.status === 'answer_pending';
  const target = approval.project_name || approval.slug || approval.session_name;

  async function pick(option: DecisionOption) {
    if (busy || answered) return;
    setBusy(true);
    haptic.press();
    try {
      await onAnswer(approval.id, option);
      haptic.success();
    } catch (err: any) {
      Alert.alert('Could not send answer', err.message || 'Try again');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={s.card}>
      <View style={s.headerRow}>
        <Ionicons name="terminal-outline" size={14} color={colors.amber} />
        <Text style={s.headerText} numberOfLines={1}>
          {approval.project_icon ? `${approval.project_icon} ` : ''}{target} needs a decision
        </Text>
      </View>
      <Text style={s.question}>{approval.question}</Text>

      {answered ? (
        <View style={s.sentRow}>
          <Ionicons name="checkmark-circle" size={16} color={colors.green} />
          <Text style={s.sentText}>
            "{approval.answer_label || approval.answer}" sent to {target}
          </Text>
        </View>
      ) : options.length ? (
        <View style={s.options}>
          {options.map(o => (
            <Pressable
              key={o.id}
              onPress={() => pick(o)}
              disabled={busy}
              style={({ pressed }) => [s.optionBtn, pressed && s.optionPressed, busy && { opacity: 0.5 }]}
            >
              {busy
                ? <ActivityIndicator size="small" color={colors.accentLight} />
                : <Text style={s.optionText}>{o.id}. {o.label}</Text>}
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={s.noOptions}>Options unavailable — answer from the web terminal.</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1,
    borderColor: '#f59e0b55', padding: spacing.md, gap: spacing.sm,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerText: {
    color: colors.textMuted, fontSize: fontSize.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 1,
  },
  question: { color: colors.text, fontSize: fontSize.sm, lineHeight: 20 },
  options: { gap: spacing.xs },
  optionBtn: {
    backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.cardBorder,
    borderRadius: radius.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  optionPressed: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  optionText: { color: colors.accentLight, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  sentRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sentText: { color: colors.textSecondary, fontSize: fontSize.sm, flexShrink: 1 },
  noOptions: { color: colors.textMuted, fontSize: fontSize.xs, fontStyle: 'italic' },
});
