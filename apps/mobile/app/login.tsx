import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { setToken, setServerUrl, api } from '@/lib/api';
import { colors, spacing, fontSize } from '@/lib/theme';

export default function LoginScreen() {
  const [token, setTokenInput] = useState('');
  const [server, setServer] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleConnect() {
    if (!token.trim()) {
      Alert.alert('Error', 'Paste your API token from Marshal Settings');
      return;
    }
    setLoading(true);
    try {
      if (server.trim()) {
        await setServerUrl(server.trim());
      }
      await setToken(token.trim());
      await api.verifyToken();
      router.replace('/(tabs)');
    } catch (err: any) {
      Alert.alert('Connection Failed', err.message === 'UNAUTHORIZED'
        ? 'Invalid token. Generate a new one in Marshal Settings > Mobile App / API Tokens.'
        : `Could not connect: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.inner}>
        <Text style={s.logo}>Marshal</Text>
        <Text style={s.subtitle}>Connect to your Marshal instance</Text>

        <Text style={s.label}>Server URL (optional)</Text>
        <TextInput
          value={server}
          onChangeText={setServer}
          placeholder="http://localhost:8787"
          placeholderTextColor={colors.textMuted}
          style={s.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />

        <Text style={s.label}>API Token</Text>
        <TextInput
          value={token}
          onChangeText={setTokenInput}
          placeholder="lp_xxxxxxxxxxxxxxxx"
          placeholderTextColor={colors.textMuted}
          style={[s.input, { minHeight: 80 }]}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
        />

        <Text style={s.hint}>
          Generate a token in your Marshal web app:{'\n'}
          Settings → Mobile App / API Tokens → Generate
        </Text>

        <TouchableOpacity
          style={[s.connectBtn, loading && { opacity: 0.6 }]}
          onPress={handleConnect}
          disabled={loading}
        >
          <Text style={s.connectText}>{loading ? 'Connecting...' : 'Connect'}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, justifyContent: 'center', padding: spacing.xl },
  logo: { fontSize: fontSize.xxl, fontWeight: '800', color: colors.text, textAlign: 'center' },
  subtitle: { fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center', marginBottom: spacing.xl },
  label: { fontSize: fontSize.xs, color: colors.textMuted, marginBottom: spacing.xs, marginTop: spacing.md, textTransform: 'uppercase', letterSpacing: 1 },
  input: { backgroundColor: colors.card, borderRadius: 12, padding: spacing.md, color: colors.text, fontSize: fontSize.md, borderWidth: 1, borderColor: colors.cardBorder, fontFamily: 'monospace' },
  hint: { fontSize: fontSize.xs, color: colors.textMuted, marginTop: spacing.md, lineHeight: 18, textAlign: 'center' },
  connectBtn: { backgroundColor: colors.accent, borderRadius: 12, padding: spacing.md, marginTop: spacing.xl, alignItems: 'center' },
  connectText: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' },
});
