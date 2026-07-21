import { useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { DecisionBlock, DecisionOption } from '@/lib/decisions';

// The chairman asked a discrete question via a ```decision block — render its
// options as buttons. The tapped choice is posted back as a plain natural-
// language user message ("Decision on \"…\": …"), so the chairman session
// needs no protocol awareness and the transcript stays readable.

interface Props {
  decision: DecisionBlock;
  // Only the latest unanswered decision is active; older ones render dimmed.
  active: boolean;
  onPick: (message: string, label: string) => Promise<void>;
}

export function DecisionCard({ decision, active, onPick }: Props) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  async function pick(option: DecisionOption) {
    if (busy || picked || !active) return;
    setBusy(true);
    haptic.press();
    try {
      await onPick(`Decision on "${decision.question}": ${option.label}`, option.label);
      setPicked(option.label);
      haptic.success();
    } catch (err: any) {
      Alert.alert('Could not send decision', err.message || 'Try again');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[s.card, !active && s.cardInactive]}>
      <View style={s.headerRow}>
        <Ionicons name="help-circle-outline" size={14} color={active ? colors.accentLight : colors.textDim} />
        <Text style={[s.headerText, !active && { color: colors.textDim }]}>Chairman asks</Text>
      </View>
      <Text style={[s.question, !active && { color: colors.textMuted }]}>{decision.question}</Text>

      {picked ? (
        <View style={s.sentRow}>
          <Ionicons name="checkmark-circle" size={16} color={colors.green} />
          <Text style={s.sentText}>You chose "{picked}"</Text>
        </View>
      ) : (
        <View style={s.options}>
          {decision.options.map(o => (
            <Pressable
              key={o.id}
              onPress={() => pick(o)}
              disabled={busy || !active}
              style={({ pressed }) => [
                s.optionBtn,
                pressed && active && s.optionPressed,
                (!active || busy) && { opacity: 0.45 },
              ]}
            >
              {busy
                ? <ActivityIndicator size="small" color={colors.accentLight} />
                : <Text style={s.optionText}>{o.label}</Text>}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1,
    borderColor: colors.accent, padding: spacing.md, gap: spacing.sm,
  },
  cardInactive: { borderColor: colors.cardBorder },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerText: {
    color: colors.accentLight, fontSize: fontSize.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  question: { color: colors.text, fontSize: fontSize.sm, lineHeight: 20 },
  options: { gap: spacing.xs },
  optionBtn: {
    backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accent,
    borderRadius: radius.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    alignItems: 'center',
  },
  optionPressed: { backgroundColor: colors.accent },
  optionText: { color: colors.text, fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  sentRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sentText: { color: colors.textSecondary, fontSize: fontSize.sm },
});
