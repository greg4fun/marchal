import { ReactNode } from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

type Props = {
  label: string;
  // Fill tint — any color token from theme. Chip will render a transparent
  // tinted bg + coloured border + coloured text, so you can use a single
  // accent colour and get a cohesive pill.
  color?: string;
  // If true, the chip is solid-filled rather than tinted. Use for selected states.
  selected?: boolean;
  onPress?: () => void;
  leftIcon?: ReactNode;
  size?: 'xs' | 'sm';
  style?: ViewStyle;
};

export function Chip({ label, color = colors.textSecondary, selected, onPress, leftIcon, size = 'sm', style }: Props) {
  const body = (
    <View style={[s.body]}>
      {leftIcon}
      <Text style={[
        s.label,
        size === 'xs' && s.labelXs,
        { color: selected ? '#fff' : color },
      ]}>{label}</Text>
    </View>
  );

  const chipStyle: ViewStyle[] = [
    s.chip,
    ...(size === 'xs' ? [s.chipXs] : []),
    { borderColor: color },
    selected ? { backgroundColor: color } : { backgroundColor: 'transparent' },
    ...(style ? [style as ViewStyle] : []),
  ];

  if (onPress) {
    return (
      <Pressable
        onPress={() => { haptic.select(); onPress(); }}
        style={({ pressed }) => [...chipStyle, pressed && s.pressed]}
      >
        {body}
      </Pressable>
    );
  }
  return <View style={chipStyle}>{body}</View>;
}

const s = StyleSheet.create({
  chip: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
  chipXs: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  body: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  label: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  labelXs: {
    fontSize: 10,
  },
  pressed: { opacity: 0.7 },
});
