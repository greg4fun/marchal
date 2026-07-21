// Operator-mode switcher — the mobile counterpart of the web ModeSwitcher.
// A bottom sheet listing every persona this user may wear; selecting one
// re-tints the shell, filters the tab bar, and jumps to the mode's landing tab.
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheet } from '@/components/BottomSheet';
import { useMode } from '@/lib/ModeContext';
import type { MobileMode, MobileTab } from '@/lib/modes';
import { colors, radius, spacing, fontSize, fontWeight } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

const TAB_PATH: Record<MobileTab, string> = {
  board: '/board',
  index: '/',
  projects: '/projects',
  inbox: '/inbox',
  prompts: '/prompts',
  calendar: '/calendar',
  settings: '/settings',
};

export function landingPath(mode: MobileMode): string {
  return TAB_PATH[mode.landing] ?? '/';
}

export function ModeSwitcher() {
  const router = useRouter();
  const { mode, availableModes, setMode, switcherOpen, setSwitcherOpen } = useMode();

  function select(m: MobileMode) {
    if (m.webOnly || m.id === mode.id) {
      if (m.id === mode.id) setSwitcherOpen(false);
      return;
    }
    haptic.select();
    setMode(m.id);
    setSwitcherOpen(false);
    router.navigate(landingPath(m) as any);
  }

  return (
    <BottomSheet visible={switcherOpen} onClose={() => setSwitcherOpen(false)} title="Operator mode">
      {availableModes.map((m) => {
        const active = m.id === mode.id;
        return (
          <Pressable
            key={m.id}
            onPress={() => select(m)}
            disabled={m.webOnly}
            style={({ pressed }) => [
              s.row,
              active && { borderColor: m.accent, backgroundColor: m.accentSoft },
              pressed && !m.webOnly && { opacity: 0.8 },
              m.webOnly && { opacity: 0.45 },
            ]}
          >
            <View style={[s.iconWrap, { backgroundColor: m.accentSoft }]}>
              <Ionicons name={m.icon} size={20} color={m.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[s.label, active && { color: m.accent }]}>{m.label}</Text>
                {m.superuserOnly ? <Text style={s.tag}>superuser</Text> : null}
                {m.isCustom ? <Text style={s.tag}>custom</Text> : null}
                {m.webOnly ? <Text style={s.tag}>web only</Text> : null}
              </View>
              <Text style={s.question} numberOfLines={1}>{m.focusQuestion}</Text>
            </View>
            {active ? <Ionicons name="checkmark-circle" size={22} color={m.accent} /> : null}
          </Pressable>
        );
      })}
      <Text style={s.hint}>Personas mirror the web app. Assignments and custom personas are managed on the web (Admin → Modes).</Text>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    padding: spacing.sm + 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
    marginBottom: spacing.sm,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: colors.text,
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
  },
  question: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    marginTop: 1,
  },
  tag: {
    color: colors.textMuted,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.xs,
    paddingHorizontal: 4,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  hint: {
    color: colors.textDim,
    fontSize: fontSize.xs,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    lineHeight: 16,
  },
});
