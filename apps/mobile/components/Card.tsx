import { ReactNode } from 'react';
import { View, StyleSheet, ViewStyle, Pressable } from 'react-native';
import { colors, radius, spacing } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

type Props = {
  children: ReactNode;
  style?: ViewStyle | ViewStyle[];
  // Optional. When set, the card becomes pressable.
  onPress?: () => void;
  onLongPress?: () => void;
  // Visual weight — default: subtle outlined card; 'flat' removes the border
  // for use inside nested sections; 'accent' adds an indigo glow edge.
  variant?: 'default' | 'flat' | 'accent';
  // Adds a left-border color strip (priority, area color, etc.)
  accentBorderColor?: string;
  padded?: boolean; // default true
};

export function Card({ children, style, onPress, onLongPress, variant = 'default', accentBorderColor, padded = true }: Props) {
  const base: ViewStyle[] = [
    s.card,
    padded && s.padded,
    variant === 'flat' && s.flat,
    variant === 'accent' && s.accent,
    accentBorderColor ? { borderLeftWidth: 3, borderLeftColor: accentBorderColor } : null,
  ].filter(Boolean) as ViewStyle[];

  if (onPress || onLongPress) {
    return (
      <Pressable
        onPress={() => { haptic.tap(); onPress?.(); }}
        onLongPress={onLongPress}
        style={({ pressed }) => [...base, style as ViewStyle, pressed && s.pressed]}
      >
        {children}
      </Pressable>
    );
  }

  return <View style={[...base, style as ViewStyle]}>{children}</View>;
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
  },
  padded: {
    padding: spacing.md,
  },
  flat: {
    borderWidth: 0,
    backgroundColor: colors.bgElevated,
  },
  accent: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  pressed: {
    opacity: 0.7,
  },
});
