import { useState, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, RefreshControl, StyleSheet, Pressable, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Markdown from 'react-native-markdown-display';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Chip, Button, BottomSheet, SkeletonRow } from '@/components';

type StatusFilter = 'all' | 'under_review' | 'approved' | 'executing' | 'completed' | 'failed';

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Active' },
  { value: 'under_review', label: 'Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'executing', label: 'Running' },
  { value: 'completed', label: 'Done' },
  { value: 'failed', label: 'Failed' },
];

const STATUS_COLORS: Record<string, string> = {
  under_review: colors.amber,
  approved: colors.green,
  executing: colors.cyan,
  completed: colors.textMuted,
  failed: colors.red,
  draft: colors.textMuted,
};

export default function PromptsScreen() {
  const router = useRouter();
  const [prompts, setPrompts] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [selected, setSelected] = useState<any | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [ps, ms] = await Promise.all([
        api.getAllPrompts(),
        api.getMachines().catch(() => []),
      ]);
      setPrompts(ps);
      setMachines(ms);
    } catch (err: any) {
      if (err.message === 'UNAUTHORIZED') { router.replace('/login'); return; }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const visible = useMemo(() => {
    return prompts.filter(p => {
      if (filter === 'all') {
        // "Active" excludes completed + draft
        return p.status !== 'completed' && p.status !== 'draft';
      }
      return p.status === filter;
    });
  }, [prompts, filter]);

  async function approve(p: any, mode: 'manual' | 'auto' = 'manual') {
    setBusyAction(true);
    try {
      await api.updatePrompt(p.id, { status: 'approved', execution_mode: mode });
      haptic.success();
      setSelected(null);
      loadData();
    } catch (err: any) { Alert.alert('Error', err.message); } finally { setBusyAction(false); }
  }

  async function unapprove(p: any) {
    setBusyAction(true);
    try {
      await api.updatePrompt(p.id, { status: 'under_review' });
      haptic.tap();
      setSelected(null);
      loadData();
    } catch (err: any) { Alert.alert('Error', err.message); } finally { setBusyAction(false); }
  }

  async function markComplete(p: any) {
    setBusyAction(true);
    try {
      await api.updatePrompt(p.id, { status: 'completed' });
      haptic.success();
      setSelected(null);
      loadData();
    } catch (err: any) { Alert.alert('Error', err.message); } finally { setBusyAction(false); }
  }

  async function execute(p: any, machineId: string) {
    setBusyAction(true);
    try {
      await api.queueExecution({ project_id: p.project_id, prompt_id: p.id, target_machine_id: machineId });
      haptic.success();
      Alert.alert('Queued', `${p.title} queued on ${machines.find(m => m.id === machineId)?.name || machineId}`);
      setSelected(null);
      loadData();
    } catch (err: any) { Alert.alert('Error', err.message); } finally { setBusyAction(false); }
  }

  const activeCount = prompts.filter(p => p.status !== 'completed' && p.status !== 'draft').length;
  const onlineMachines = machines.filter(m => m.is_online);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { haptic.select(); loadData(); }} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Text style={s.h1}>Prompts</Text>
          <Text style={s.subtitle}>{activeCount} active &middot; {prompts.length} total</Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterRow}>
          {STATUS_FILTERS.map(f => (
            <Chip
              key={f.value}
              label={f.label}
              color={f.value === 'all' ? colors.accent : (STATUS_COLORS[f.value] || colors.textMuted)}
              selected={filter === f.value}
              onPress={() => setFilter(f.value)}
            />
          ))}
        </ScrollView>

        {loading && prompts.length === 0 && (
          <View style={{ gap: spacing.sm }}>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </View>
        )}

        {!loading && visible.length === 0 && (
          <Card>
            <Text style={s.empty}>
              {filter === 'all' ? 'No active prompts. Create them on the web app.' : `No prompts in ${STATUS_FILTERS.find(f => f.value === filter)?.label}.`}
            </Text>
          </Card>
        )}

        {error && <Card style={{ borderColor: colors.red }}><Text style={s.errText}>{error}</Text></Card>}

        <View style={{ gap: spacing.sm }}>
          {visible.map((p, i) => (
            <Animated.View key={p.id} entering={FadeInUp.duration(180).delay(i * 20)}>
              <Card
                accentBorderColor={STATUS_COLORS[p.status] || colors.textMuted}
                onPress={() => setSelected(p)}
                padded={false}
                style={s.card}
              >
                <View style={s.cardTop}>
                  <Text style={s.projectIcon}>{p.project_icon || '🚀'}</Text>
                  <Text style={s.projectName} numberOfLines={1}>{p.project_name}</Text>
                  <Chip label={p.status.replace('_', ' ')} color={STATUS_COLORS[p.status] || colors.textMuted} size="xs" />
                </View>
                <Text style={s.title} numberOfLines={2}>{p.title}</Text>
                {p.phase_number ? (
                  <Text style={s.phase}>Phase {p.phase_number}</Text>
                ) : null}
              </Card>
            </Animated.View>
          ))}
        </View>

        <View style={{ height: 140 }} />
      </ScrollView>

      <BottomSheet
        visible={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.project_name || 'Prompt'}
        large
      >
        {selected && (
          <View style={{ gap: spacing.md }}>
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs }}>
                <Chip label={selected.status.replace('_', ' ')} color={STATUS_COLORS[selected.status] || colors.textMuted} size="xs" />
                {selected.execution_mode ? <Chip label={selected.execution_mode} color={colors.cyan} size="xs" /> : null}
              </View>
              <Text style={s.sheetTitle}>{selected.title}</Text>
            </View>

            <Card variant="flat" style={{ maxHeight: 360 }}>
              <ScrollView>
                <Markdown style={markdownStyles}>{selected.prompt_md || '_(empty)_'}</Markdown>
              </ScrollView>
            </Card>

            {/* Action buttons based on status */}
            {selected.status === 'under_review' && (
              <View style={{ gap: spacing.sm }}>
                <Button
                  label="Approve — manual run"
                  onPress={() => approve(selected, 'manual')}
                  loading={busyAction}
                  leftIcon={<Ionicons name="checkmark" size={16} color="#fff" />}
                  fullWidth
                  hapticOnPress="none"
                />
                <Button
                  label="Approve — auto run"
                  onPress={() => approve(selected, 'auto')}
                  variant="secondary"
                  loading={busyAction}
                  fullWidth
                  hapticOnPress="none"
                />
              </View>
            )}

            {selected.status === 'approved' && (
              <View style={{ gap: spacing.sm }}>
                <Text style={s.sheetLabel}>Run on machine</Text>
                {onlineMachines.length === 0 ? (
                  <Text style={s.dim}>No machines online. Start an agent to execute.</Text>
                ) : (
                  onlineMachines.map(m => (
                    <Button
                      key={m.id}
                      label={`${m.name || 'machine'}${selected.project?.default_machine_id === m.id ? ' · default' : ''}`}
                      onPress={() => execute(selected, m.id)}
                      loading={busyAction}
                      fullWidth
                      leftIcon={<Ionicons name="play" size={14} color="#fff" />}
                      hapticOnPress="none"
                    />
                  ))
                )}
                <Button
                  label="Unapprove"
                  onPress={() => unapprove(selected)}
                  variant="ghost"
                  loading={busyAction}
                  fullWidth
                  hapticOnPress="none"
                />
              </View>
            )}

            {(selected.status === 'executing' || selected.status === 'failed') && (
              <Button
                label="Mark complete"
                onPress={() => markComplete(selected)}
                variant="secondary"
                loading={busyAction}
                fullWidth
                hapticOnPress="none"
              />
            )}

            {selected.status === 'completed' && (
              <Button
                label="Reopen for review"
                onPress={() => unapprove(selected)}
                variant="ghost"
                loading={busyAction}
                fullWidth
                hapticOnPress="none"
              />
            )}
          </View>
        )}
      </BottomSheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { marginBottom: spacing.sm },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  subtitle: { color: colors.textMuted, fontSize: fontSize.sm, marginTop: 2 },
  filterRow: { gap: spacing.xs + 2, paddingVertical: spacing.sm },

  empty: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center' },
  errText: { color: colors.red, fontSize: fontSize.sm },
  dim: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center', paddingVertical: spacing.sm },

  card: { padding: spacing.md, gap: spacing.xs + 2 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  projectIcon: { fontSize: 16 },
  projectName: { color: colors.textSecondary, fontSize: fontSize.xs, flex: 1 },
  title: { color: colors.text, fontSize: fontSize.sm, fontWeight: fontWeight.medium, lineHeight: 20 },
  phase: { color: colors.textMuted, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.6 },

  sheetTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold, lineHeight: 26 },
  sheetLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
});

const markdownStyles = {
  body: { color: colors.text, fontSize: fontSize.sm, lineHeight: 22 },
  heading1: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' as const, marginTop: 8, marginBottom: 8 },
  heading2: { color: colors.text, fontSize: fontSize.md, fontWeight: '600' as const, marginTop: 8, marginBottom: 6 },
  heading3: { color: colors.text, fontSize: fontSize.sm, fontWeight: '600' as const, marginTop: 6, marginBottom: 4 },
  paragraph: { color: colors.text, marginTop: 0, marginBottom: 8, lineHeight: 22 },
  code_inline: { backgroundColor: colors.card, color: colors.accentLight, paddingHorizontal: 4, borderRadius: radius.sm },
  code_block: { backgroundColor: colors.card, color: colors.text, padding: spacing.sm, borderRadius: radius.sm },
  fence: { backgroundColor: colors.card, color: colors.text, padding: spacing.sm, borderRadius: radius.sm },
  bullet_list: { color: colors.text },
  ordered_list: { color: colors.text },
  list_item: { color: colors.text, marginBottom: 4 },
  link: { color: colors.accentLight },
  hr: { backgroundColor: colors.cardBorder },
  blockquote: { backgroundColor: colors.card, borderLeftColor: colors.accent, paddingHorizontal: spacing.sm },
};
