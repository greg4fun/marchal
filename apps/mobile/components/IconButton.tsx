import { ReactNode } from 'react';
import { Pressable, StyleSheet, ViewStyle } from 'react-native';
import { colors, radius, hitSlop } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

type Props = {
  children: ReactNode;
  onPress: () => void;
  variant?: 'plain' | 'filled' | 'outline';
  size?: number; // square dimension; default 40
  disabled?: boolean;
  style?: ViewStyle;
  hapticOnPress?: 'tap' | 'press' | 'select' | 'success' | 'none';
  accessibilityLabel?: string;
};

export function IconButton({
  children, onPress, variant = 'plain', size = 40, disabled, style, hapticOnPress = 'tap', accessibilityLabel,
}: Props) {
  return (
    <Pressable
      onPress={() => {
        if (disabled) return;
        if (hapticOnPress !== 'none') haptic[hapticOnPress]();
        onPress();
      }}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        s.base,
        { width: size, height: size, borderRadius: radius.md },
        variant === 'filled' && s.filled,
        variant === 'outline' && s.outline,
        disabled && s.disabled,
        pressed && !disabled && s.pressed,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: {
    backgroundColor: colors.card,
  },
  outline: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
});
