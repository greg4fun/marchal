import { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { getToken, clearToken, getServerUrl, setServerUrl, api } from '@/lib/api';
import { getQueue, getSyncErrors, clearSyncErrors, processQueue } from '@/lib/sync';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Button, Input } from '@/components';
import { useMode } from '@/lib/ModeContext';

export default function SettingsScreen() {
  const router = useRouter();
  const { mode, modeSystemActive, setSwitcherOpen } = useMode();
  const [tokenPrefix, setTokenPrefix] = useState('');
  const [serverUrl, setServerUrlState] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [apiVersion, setApiVersion] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [autoTranscribe, setAutoTranscribe] = useState(true);

  useEffect(() => { loadInfo(); }, []);

  async function loadInfo() {
    const token = await getToken();
    setTokenPrefix(token ? token.substring(0, 10) + '…' : 'Not set');
    setServerUrlState(await getServerUrl());
    setPendingCount((await getQueue()).length);
    setSyncErrors(await getSyncErrors());
    try {
      const v = await api.getVersion();
      setApiVersion(v.api_version);
    } catch { setApiVersion(null); }
    const at = await AsyncStorage.getItem('marshal_auto_transcribe');
    if (at !== null) setAutoTranscribe(at === 'true');
  }

  async function handleLogout() {
    haptic.warning();
    Alert.alert('Sign Out', 'Remove API token from this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out', style: 'destructive',
        onPress: async () => { await clearToken(); router.replace('/login'); },
      },
    ]);
  }

  async function handleForceSync() {
    setSyncing(true);
    const result = await processQueue();
    setPendingCount((await getQueue()).length);
    setSyncErrors(await getSyncErrors());
    setSyncing(false);
    haptic.success();
    Alert.alert('Sync', `Processed: ${result.processed}, Failed: ${result.failed}, Expired: ${result.expired}`);
  }

  async function handleSaveServer() {
    await setServerUrl(serverUrl);
    haptic.success();
    Alert.alert('Saved', 'Server URL updated');
    loadInfo();
  }

  function toggleAutoTranscribe() {
    const next = !autoTranscribe;
    haptic.select();
    setAutoTranscribe(next);
    AsyncStorage.setItem('marshal_auto_transcribe', String(next));
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Text style={s.h1}>Settings</Text>
        </View>

        {modeSystemActive && (
          <>
            <SectionLabel text="Operator mode" />
            <Card>
              <Pressable
                onPress={() => { haptic.select(); setSwitcherOpen(true); }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
              >
                <View style={{
                  width: 36, height: 36, borderRadius: radius.sm,
                  backgroundColor: mode.accentSoft, alignItems: 'center', justifyContent: 'center',
                }}>
                  <Ionicons name={mode.icon} size={18} color={mode.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.label, { color: mode.accent }]}>{mode.label}</Text>
                  <Text style={s.hint} numberOfLines={1}>{mode.focusQuestion}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
              </Pressable>
            </Card>
          </>
        )}

        <SectionLabel text="Connection" />
        <Card>
          <Row label="API token" value={tokenPrefix} mono />
          <Separator />
          <Row label="API version" value={apiVersion || 'Unreachable'} valueColor={apiVersion ? colors.green : colors.red} mono />
          <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
            <Input
              label="Server URL"
              value={serverUrl}
              onChangeText={setServerUrlState}
              placeholder="http://localhost:8787"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Button label="Save URL" onPress={handleSaveServer} size="sm" variant="secondary" />
          </View>
        </Card>

        <SectionLabel text="Sync" />
        <Card>
          <Row label="Pending items" value={String(pendingCount)} valueColor={pendingCount > 0 ? colors.amber : colors.text} />
          <View style={{ marginTop: spacing.sm }}>
            <Button
              label={syncing ? 'Syncing…' : 'Force sync now'}
              onPress={handleForceSync}
              loading={syncing}
              leftIcon={<Ionicons name="sync" size={16} color="#fff" />}
              fullWidth
            />
          </View>
        </Card>

        {syncErrors.length > 0 && (
          <>
            <SectionLabel text="Sync issues" />
            <Card style={{ borderColor: colors.red + '66' }}>
              <View style={{ gap: spacing.xs }}>
                {syncErrors.slice(-5).map((e, i) => (
                  <Text key={i} style={s.errText}>{e}</Text>
                ))}
              </View>
              <Pressable
                onPress={async () => { await clearSyncErrors(); setSyncErrors([]); haptic.tap(); }}
                style={{ marginTop: spacing.sm }}
              >
                <Text style={s.clearLink}>Clear errors</Text>
              </Pressable>
            </Card>
          </>
        )}

        <SectionLabel text="Voice" />
        <Card>
          <View style={s.toggleRow}>
            <View style={{ flex: 1, paddingRight: spacing.sm }}>
              <Text style={s.label}>Auto-transcribe</Text>
              <Text style={s.hint}>Run Whisper on new voice memos automatically.</Text>
            </View>
            <Pressable onPress={toggleAutoTranscribe} hitSlop={8}>
              <View style={[s.toggle, autoTranscribe && s.toggleOn]}>
                <View style={[s.toggleKnob, autoTranscribe && s.toggleKnobOn]} />
              </View>
            </Pressable>
          </View>
        </Card>

        <SectionLabel text="Account" />
        <Button
          label="Sign out"
          onPress={handleLogout}
          variant="danger"
          leftIcon={<Ionicons name="log-out-outline" size={18} color={colors.red} />}
          fullWidth
          hapticOnPress="none"
        />

        <Text style={s.footer}>Marshal Mobile v1.0.0</Text>
        <View style={{ height: 140 }} />
      </ScrollView>
    </Screen>
  );
}

function SectionLabel({ text }: { text: string }) {
  return <Text style={s.sectionLabel}>{text}</Text>;
}

function Row({ label, value, mono, valueColor }: { label: string; value: string; mono?: boolean; valueColor?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.value, mono && s.mono, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

function Separator() {
  return <View style={s.sep} />;
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },

  sectionLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },

  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  sep: { height: 1, backgroundColor: colors.cardBorder, marginVertical: spacing.xs },
  label: { color: colors.textSecondary, fontSize: fontSize.sm },
  value: { color: colors.text, fontSize: fontSize.sm },
  hint: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 2 },
  mono: { fontFamily: 'monospace' },

  errText: { color: colors.red, fontSize: fontSize.xs, lineHeight: 18 },
  clearLink: { color: colors.textMuted, fontSize: fontSize.xs },

  toggleRow: { flexDirection: 'row', alignItems: 'center' },
  toggle: {
    width: 46, height: 26, borderRadius: 13,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorderStrong,
    padding: 2, justifyContent: 'center',
  },
  toggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  toggleKnob: {
    width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff',
    alignSelf: 'flex-start',
  },
  toggleKnobOn: { alignSelf: 'flex-end' },

  footer: { textAlign: 'center', color: colors.textMuted, fontSize: fontSize.xs, marginTop: spacing.xl },
});
