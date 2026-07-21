import { useCallback, useState } from 'react';
import {
  View, Text, TextInput, ScrollView, StyleSheet, Pressable,
  RefreshControl, ActivityIndicator, Alert,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius, priorityColor } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

interface Task {
  id: string;
  title: string;
  priority?: string;
  status?: string;
  due_date?: string;
  source?: string;
  project_id?: string;
  project_name?: string;
  project_icon?: string;
}

interface Section { key: string; label: string; tone: string; items: Task[] }

function todayStr() { return new Date().toISOString().split('T')[0]; }

export function TodayView() {
  const [sections, setSections] = useState<Section[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [dest, setDest] = useState<string | null>(null); // project id, or null = Inbox
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [data, today] = await Promise.all([api.getTodayTasks(), api.getToday()]);
      const projs = today.projects || [];
      setProjects(projs);
      setDest(prev => prev ?? (projs[0]?.id ?? null));
      setSections([
        { key: 'overdue', label: 'Overdue', tone: colors.red, items: (data.overdue || []) as Task[] },
        { key: 'today', label: 'Today', tone: colors.accent, items: (data.today || []) as Task[] },
        { key: 'tomorrow', label: 'Tomorrow', tone: colors.blue, items: (data.tomorrow || []) as Task[] },
      ]);
    } catch {
      /* keep prior */
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function addTask() {
    const title = text.trim();
    if (!title || adding) return;
    setAdding(true);
    haptic.press();
    try {
      if (dest) {
        await api.createTask(dest, { title, due_date: todayStr() });
      } else {
        await api.captureInbox(title, 'text', todayStr());
      }
      setText('');
      haptic.success();
      await load(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not add task');
    } finally {
      setAdding(false);
    }
  }

  async function toggleDone(t: Task) {
    if (t.source === 'inbox') return;
    haptic.tap();
    // optimistic
    setSections(secs => secs.map(sec => ({
      ...sec,
      items: sec.items.map(it => it.id === t.id ? { ...it, status: it.status === 'done' ? 'todo' : 'done' } : it),
    })));
    try {
      await api.updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' });
      load(true);
    } catch { load(true); }
  }

  function removeTask(t: Task) {
    Alert.alert('Remove', `Delete "${t.title.slice(0, 60)}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          haptic.warning();
          setSections(secs => secs.map(sec => ({ ...sec, items: sec.items.filter(it => it.id !== t.id) })));
          try {
            if (t.source === 'inbox') await api.deleteInbox(t.id);
            else await api.deleteTask(t.id);
          } catch (e: any) { Alert.alert('Error', e.message); load(true); }
        },
      },
    ]);
  }

  const total = sections.reduce((n, s) => n + s.items.length, 0);

  return (
    <View style={{ flex: 1 }}>
      {/* Add row */}
      <View style={s.addWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.destRow}>
          <DestChip label="📥 Inbox" active={dest === null} onPress={() => { haptic.select(); setDest(null); }} tone={colors.amber} />
          {projects.map(p => (
            <DestChip
              key={p.id}
              label={`${p.icon || '🚀'} ${p.name}`}
              active={dest === p.id}
              onPress={() => { haptic.select(); setDest(p.id); }}
              tone={colors.accent}
            />
          ))}
        </ScrollView>
        <View style={s.addRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={dest ? 'Add a task for today…' : 'Capture to inbox…'}
            placeholderTextColor={colors.textMuted}
            style={s.addInput}
            onSubmitEditing={addTask}
            returnKeyType="done"
          />
          <Pressable style={[s.addBtn, (!text.trim() || adding) && { opacity: 0.4 }]} onPress={addTask} disabled={!text.trim() || adding}>
            {adding ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="add" size={24} color="#fff" />}
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xxl }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => load()} tintColor={colors.accent} />}
        >
          {total === 0 && (
            <View style={s.emptyState}>
              <Text style={{ fontSize: 34 }}>✅</Text>
              <Text style={s.emptyTitle}>Nothing due</Text>
              <Text style={s.emptyBody}>You're all clear for today. Add something above.</Text>
            </View>
          )}

          {sections.map(sec => sec.items.length > 0 && (
            <View key={sec.key} style={{ marginBottom: spacing.md }}>
              <View style={s.secHeader}>
                <View style={[s.secDot, { backgroundColor: sec.tone }]} />
                <Text style={s.secLabel}>{sec.label}</Text>
                <Text style={s.secCount}>{sec.items.length}</Text>
              </View>
              {sec.items.map(t => {
                const done = t.status === 'done';
                return (
                  <View key={t.id} style={s.taskCard}>
                    <Pressable onPress={() => toggleDone(t)} hitSlop={8} disabled={t.source === 'inbox'}>
                      <View style={[s.checkbox, done && s.checkboxDone, t.source === 'inbox' && s.checkboxInbox]}>
                        {done && <Ionicons name="checkmark" size={14} color="#fff" />}
                        {t.source === 'inbox' && !done && <Text style={{ fontSize: 10 }}>📥</Text>}
                      </View>
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.taskTitle, done && s.taskDone]} numberOfLines={2}>{t.title}</Text>
                      <View style={s.taskMeta}>
                        {t.project_name && (
                          <Text style={s.projTag}>{t.project_icon || '🚀'} {t.project_name}</Text>
                        )}
                        {t.priority && (
                          <Text style={[s.prio, { color: priorityColor[t.priority] || colors.textMuted }]}>{t.priority}</Text>
                        )}
                      </View>
                    </View>
                    <Pressable onPress={() => removeTask(t)} hitSlop={8} style={s.trashBtn}>
                      <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function DestChip({ label, active, onPress, tone }: { label: string; active: boolean; onPress: () => void; tone: string }) {
  return (
    <Pressable onPress={onPress} style={[s.destChip, { borderColor: tone }, active && { backgroundColor: tone }]}>
      <Text style={[s.destLabel, { color: active ? '#fff' : tone }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  addWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.cardBorder, paddingBottom: spacing.sm },
  destRow: { gap: spacing.xs + 2, paddingVertical: spacing.xs },
  destChip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs, maxWidth: 180 },
  destLabel: { fontSize: fontSize.xs, fontWeight: fontWeight.medium },
  addRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  addInput: {
    flex: 1, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: colors.text, fontSize: fontSize.md,
  },
  addBtn: { width: 46, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xxl },
  emptyState: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.xs },
  emptyTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  emptyBody: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center' },

  secHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  secDot: { width: 8, height: 8, borderRadius: 4 },
  secLabel: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold, flex: 1 },
  secCount: { color: colors.textMuted, fontSize: fontSize.sm },

  taskCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder,
    padding: spacing.md, marginBottom: spacing.sm,
  },
  checkbox: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checkboxDone: { backgroundColor: colors.green, borderColor: colors.green },
  checkboxInbox: { borderColor: colors.amber, borderStyle: 'dashed' },
  taskTitle: { color: colors.text, fontSize: fontSize.md, lineHeight: 20 },
  taskDone: { textDecorationLine: 'line-through', color: colors.textMuted },
  taskMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 3 },
  projTag: { color: colors.textSecondary, fontSize: fontSize.xs },
  prio: { fontSize: fontSize.xs, fontWeight: fontWeight.medium },
  trashBtn: { padding: spacing.xs },
});
