import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Modal, ActivityIndicator, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

// Member picker for starting a board call. Only the chairman has a persistent
// conversational session today — other members unlock in Phase 2 (per-agent
// sessions, migration 0084).

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function CallMemberSheet({ visible, onClose }: Props) {
  const [agents, setAgents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    api.getBoardAgents()
      .then(rows => setAgents(rows || []))
      .catch(() => setAgents([]))
      .finally(() => setLoading(false));
  }, [visible]);

  function callChairman(name?: string) {
    haptic.press();
    onClose();
    router.push({ pathname: '/call', params: name ? { agent: name } : {} });
  }

  const chairman = agents.find(a => a.is_chairman);
  const members = agents.filter(a => !a.is_chairman);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <View style={s.handle} />
        <Text style={s.title}>Call a board member</Text>

        {loading ? (
          <ActivityIndicator color={colors.accent} style={{ marginVertical: spacing.lg }} />
        ) : (
          <ScrollView style={{ maxHeight: 420 }}>
            <Pressable style={s.row} onPress={() => callChairman(chairman?.name)}>
              <View style={s.avatar}><Text style={{ fontSize: 18 }}>🎩</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{chairman?.name || 'Chairman'}</Text>
                <Text style={s.role}>{chairman?.role || 'Board orchestrator'}</Text>
              </View>
              <View style={s.callIcon}><Ionicons name="call" size={16} color="#fff" /></View>
            </Pressable>

            {members.map(a => (
              <View key={a.id} style={[s.row, { opacity: 0.45 }]}>
                <View style={s.avatar}><Text style={{ fontSize: 18 }}>👤</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{a.name}</Text>
                  <Text style={s.role} numberOfLines={1}>{a.role || a.agent_type || 'Director'}</Text>
                </View>
                <Text style={s.soon}>Soon</Text>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bgElevated, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.md, paddingBottom: spacing.xl, paddingTop: spacing.sm,
    borderWidth: 1, borderColor: colors.cardBorder,
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.cardBorderStrong, alignSelf: 'center', marginBottom: spacing.sm },
  title: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.cardBorder,
  },
  avatar: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: colors.accentSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.medium },
  role: { color: colors.textMuted, fontSize: fontSize.xs },
  callIcon: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: colors.green,
    alignItems: 'center', justifyContent: 'center',
  },
  soon: { color: colors.textDim, fontSize: fontSize.xs, fontWeight: fontWeight.medium },
});
