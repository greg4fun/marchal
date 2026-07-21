import { ReactNode } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { colors, spacing, fontSize, fontWeight } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

type Props = {
  title: string;
  subtitle?: string;
  // Shown on the right (button/chip/count).
  trailing?: ReactNode;
  // When set, the whole header becomes pressable (used for collapse/expand).
  onPress?: () => void;
  // Shown before the title (emoji / count).
  leading?: ReactNode;
};

export function SectionHeader({ title, subtitle, trailing, onPress, leading }: Props) {
  const body = (
    <View style={s.row}>
      <View style={s.titleRow}>
        {leading}
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{title}</Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
      </View>
      {trailing ? <View style={s.trailing}>{trailing}</View> : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={() => { haptic.tap(); onPress(); }}
        style={({ pressed }) => pressed ? { opacity: 0.6 } : undefined}
      >
        {body}
      </Pressable>
    );
  }
  return body;
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  title: {
    color: colors.text,
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    marginTop: 2,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
