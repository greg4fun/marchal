import { ReactNode } from 'react';
import { Pressable, Text, StyleSheet, ViewStyle, TextStyle, ActivityIndicator, View } from 'react-native';
import { colors, radius, spacing, fontSize, fontWeight, minTouchTarget } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
  // Small icon node rendered before the label.
  leftIcon?: ReactNode;
  style?: ViewStyle;
  fullWidth?: boolean;
  // Haptic preset on press. Override if an action deserves stronger/weaker feedback.
  hapticOnPress?: 'tap' | 'press' | 'select' | 'success' | 'warning' | 'error' | 'none';
};

export function Button({
  label, onPress, variant = 'primary', size = 'md',
  disabled, loading, leftIcon, style, fullWidth, hapticOnPress = 'tap',
}: Props) {
  const isIdle = !disabled && !loading;

  return (
    <Pressable
      onPress={() => {
        if (!isIdle) return;
        if (hapticOnPress !== 'none') haptic[hapticOnPress]();
        onPress();
      }}
      disabled={!isIdle}
      style={({ pressed }) => [
        s.base,
        s[`size_${size}`],
        s[`variant_${variant}`],
        fullWidth && s.fullWidth,
        (disabled || loading) && s.disabled,
        pressed && isIdle && s.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? '#fff' : colors.text} size="small" />
      ) : (
        <View style={s.content}>
          {leftIcon}
          <Text style={[s.label, s[`label_${variant}`], s[`label_size_${size}`]]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  fullWidth: { width: '100%' },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },

  // Sizes
  size_sm: { paddingVertical: spacing.xs + 2, paddingHorizontal: spacing.sm + 2, minHeight: 32 },
  size_md: { paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.md, minHeight: 40 },
  size_lg: { paddingVertical: spacing.sm + 6, paddingHorizontal: spacing.lg, minHeight: minTouchTarget },

  // Variants
  variant_primary: { backgroundColor: colors.accent },
  variant_secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorderStrong },
  variant_ghost: { backgroundColor: 'transparent' },
  variant_danger: { backgroundColor: colors.redSoft, borderWidth: 1, borderColor: colors.red },

  // Label
  label: { fontWeight: fontWeight.semibold },
  label_primary: { color: '#fff' },
  label_secondary: { color: colors.text },
  label_ghost: { color: colors.textSecondary },
  label_danger: { color: colors.red },
  label_size_sm: { fontSize: fontSize.xs },
  label_size_md: { fontSize: fontSize.sm },
  label_size_lg: { fontSize: fontSize.md },
});
