import { Tabs, useRouter, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, Alert, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getToken, setToken, setServerUrl, api } from '@/lib/api';
import { colors, spacing, fontSize, radius } from '@/lib/theme';
import { CaptureFAB } from '@/components/CaptureFAB';
import { ModeSwitcher, landingPath } from '@/components/ModeSwitcher';
import { useMode } from '@/lib/ModeContext';
import type { MobileTab } from '@/lib/modes';
import { haptic } from '@/lib/haptics';

// Declaration order = tab bar order. Visibility per operator mode is applied
// via `href: null` (hidden tabs stay routable — deep links keep working).
const TAB_DEFS: { name: MobileTab; title: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'board', title: 'Board', icon: 'briefcase-outline' },
  { name: 'index', title: 'Focus', icon: 'flame-outline' },
  { name: 'projects', title: 'Projects', icon: 'folder-outline' },
  { name: 'inbox', title: 'Inbox', icon: 'mail-outline' },
  { name: 'prompts', title: 'Prompts', icon: 'terminal-outline' },
  { name: 'calendar', title: 'Calendar', icon: 'calendar-outline' },
  { name: 'settings', title: 'Settings', icon: 'settings-outline' },
];

const PATH_TO_TAB: Record<string, MobileTab> = {
  '/': 'index', '/board': 'board', '/projects': 'projects', '/inbox': 'inbox',
  '/prompts': 'prompts', '/calendar': 'calendar', '/settings': 'settings',
};

export default function TabLayout() {
  const [authState, setAuthState] = useState<'loading' | 'login' | 'ready'>('loading');
  const [tokenInput, setTokenInput] = useState('');
  const [serverInput, setServerInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const { mode, visibleTabs, modeSystemActive, setSwitcherOpen } = useMode();
  const router = useRouter();
  const pathname = usePathname();

  // If the active mode hides the tab we're standing on (mode switch, or a
  // persisted mode restored on boot), jump to the mode's landing tab.
  useEffect(() => {
    if (authState !== 'ready' || !modeSystemActive) return;
    const tab = PATH_TO_TAB[pathname];
    if (tab && !visibleTabs.includes(tab)) {
      router.navigate(landingPath(mode) as any);
    }
  }, [authState, mode.id, visibleTabs, pathname, modeSystemActive]);

  useEffect(() => {
    getToken()
      .then(t => setAuthState(t ? 'ready' : 'login'))
      .catch(() => setAuthState('login'));
    const timeout = setTimeout(() => {
      setAuthState(prev => prev === 'loading' ? 'login' : prev);
    }, 3000);
    return () => clearTimeout(timeout);
  }, []);

  async function handleConnect() {
    if (!tokenInput.trim()) {
      Alert.alert('Error', 'Paste your API token from Marshal Settings');
      return;
    }
    setConnecting(true);
    try {
      if (serverInput.trim()) await setServerUrl(serverInput.trim());
      await setToken(tokenInput.trim());
      await api.verifyToken();
      setAuthState('ready');
    } catch (err: any) {
      Alert.alert('Connection Failed', err.message === 'UNAUTHORIZED'
        ? 'Invalid token. Generate a new one in Marshal Settings.'
        : `Could not connect: ${err.message}`);
    } finally {
      setConnecting(false);
    }
  }

  if (authState === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={{ color: colors.textMuted, marginTop: 12, fontSize: 13 }}>Loading...</Text>
      </View>
    );
  }

  if (authState === 'login') {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 32, maxWidth: 500, alignSelf: 'center', width: '100%' }}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, textAlign: 'center' }}>Marshal</Text>
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center', marginBottom: 32 }}>Connect to your Marshal instance</Text>

          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>Server URL (optional)</Text>
          <TextInput
            value={serverInput}
            onChangeText={setServerInput}
            placeholder="http://localhost:8787"
            placeholderTextColor={colors.textMuted}
            style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, color: colors.text, fontSize: 15, borderWidth: 1, borderColor: colors.cardBorder, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), marginBottom: 16 }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />

          <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>API Token</Text>
          <TextInput
            value={tokenInput}
            onChangeText={setTokenInput}
            placeholder="lp_xxxxxxxxxxxxxxxx"
            placeholderTextColor={colors.textMuted}
            style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, color: colors.text, fontSize: 15, borderWidth: 1, borderColor: colors.cardBorder, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), minHeight: 80 }}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
          />

          <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 16, lineHeight: 18, textAlign: 'center' }}>
            Generate a token in your Marshal web app:{'\n'}Settings → Mobile App / API Tokens → Generate
          </Text>

          <TouchableOpacity
            style={{ backgroundColor: colors.accent, borderRadius: 12, padding: 16, marginTop: 24, alignItems: 'center', opacity: connecting ? 0.6 : 1 }}
            onPress={handleConnect}
            disabled={connecting}
          >
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{connecting ? 'Connecting...' : 'Connect'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    );
  }

  const accent = modeSystemActive ? mode.accent : colors.accent;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.cardBorder },
          tabBarActiveTintColor: accent,
          tabBarInactiveTintColor: colors.textMuted,
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerRight: modeSystemActive ? () => (
            <Pressable
              onPress={() => { haptic.select(); setSwitcherOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel={`Operator mode: ${mode.label}. Tap to switch.`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 5,
                marginRight: spacing.md, paddingHorizontal: 10, paddingVertical: 5,
                borderRadius: radius.pill, borderWidth: 1,
                borderColor: accent, backgroundColor: mode.accentSoft,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Ionicons name={mode.icon} size={13} color={accent} />
              <Text style={{ color: accent, fontSize: fontSize.xs, fontWeight: '600' }}>{mode.label}</Text>
              <Ionicons name="chevron-down" size={11} color={accent} />
            </Pressable>
          ) : undefined,
        }}
      >
        {TAB_DEFS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{
              title: t.title,
              // Hidden-in-this-mode tabs get href:null — out of the bar, still routable.
              href: !modeSystemActive || visibleTabs.includes(t.name) ? undefined : null,
              tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} size={size} color={color} />,
            }}
          />
        ))}
      </Tabs>
      {(!modeSystemActive || mode.fab) && <CaptureFAB />}
      <ModeSwitcher />
    </View>
  );
}
