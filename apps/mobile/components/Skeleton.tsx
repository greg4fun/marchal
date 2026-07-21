import { useEffect } from 'react';
import { StyleSheet, ViewStyle, View } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import { colors, radius, spacing } from '@/lib/theme';

type Props = {
  width?: number | `${number}%`;
  height?: number;
  style?: ViewStyle;
  // Round the corners more (pill) if true.
  pill?: boolean;
};

export function Skeleton({ width = '100%', height = 16, style, pill }: Props) {
  const pulse = useSharedValue(0);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.4, 0.85]),
  }));

  return (
    <Animated.View
      style={[
        s.base,
        { width, height, borderRadius: pill ? 9999 : radius.sm },
        style,
        animatedStyle,
      ]}
    />
  );
}

// Preset for a single card-shaped row used in Focus / Inbox lists.
export function SkeletonRow() {
  return (
    <View style={s.rowCard}>
      <Skeleton width={20} height={20} style={{ borderRadius: 4 }} />
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Skeleton width="80%" height={14} />
        <Skeleton width="40%" height={10} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  base: { backgroundColor: colors.cardBorderStrong },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.sm + 2,
  },
});
