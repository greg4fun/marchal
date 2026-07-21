import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadow } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { useMode } from '@/lib/ModeContext';

// Routes where the FAB should NOT appear (e.g. on the capture screen itself,
// on login, or on full-screen detail screens). Tuned with the 5-tab layout in
// mind: Focus/Projects/Inbox/Calendar/Settings.
const HIDDEN_PATHS = ['/capture', '/login'];
const HIDDEN_PREFIXES = ['/project/'];

export function CaptureFAB() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { mode, modeSystemActive } = useMode();
  const accent = modeSystemActive ? mode.accent : colors.accent;

  const hidden = HIDDEN_PATHS.includes(pathname) ||
    HIDDEN_PREFIXES.some(p => pathname.startsWith(p));
  if (hidden) return null;

  // Tab bar is ~49pt tall + bottom inset. Place FAB just above it.
  const bottom = (insets.bottom || 0) + 49 + 12;

  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom }]}>
      <Pressable
        onPress={() => { haptic.press(); router.push('/capture'); }}
        accessibilityRole="button"
        accessibilityLabel="Capture"
        style={({ pressed }) => [s.fab, { backgroundColor: accent }, pressed && s.pressed]}
      >
        <Ionicons name="add" size={28} color="#fff" />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 16,
    left: 0,
    // `bottom` set inline based on safe-area
    alignItems: 'flex-end',
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.lg,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
