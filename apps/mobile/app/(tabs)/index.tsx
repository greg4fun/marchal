import { useState, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, RefreshControl, StyleSheet, Pressable, TextInput } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius, priorityColor } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Chip, Button, SectionHeader, BottomSheet, IconButton, SkeletonRow, Input } from '@/components';

type FocusItem = {
  id: string;
  _type: 'task' | 'inbox';
  title: string;
  status: string;
  priority?: string;
  focus_area_id: string | null;
  project_icon?: string;
  project_name?: string;
  due_date?: string;
};

type FocusArea = {
  id: string;
  name: string;
  color?: string;
};

export default function FocusScreen() {
  const router = useRouter();
  const [board, setBoard] = useState<{ areas: FocusArea[]; tasks: any[]; inboxItems: any[] } | null>(null);
  const [today, setToday] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [todayCollapsed, setTodayCollapsed] = useState(true);
  const [moveTarget, setMoveTarget] = useState<FocusItem | null>(null);
  const [addTarget, setAddTarget] = useState<FocusArea | null>(null);
  const [addText, setAddText] = useState('');
  const [addProjectId, setAddProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [b, t] = await Promise.all([
        api.getFocusBoard(),
        api.getTodayTasks().catch(() => null),
      ]);
      setBoard(b);
      setToday(t);
    } catch (err: any) {
      if (err.message === 'UNAUTHORIZED') { router.replace('/login'); return; }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [router]);

  function openAdd(area: FocusArea) {
    haptic.tap();
    setAddTarget(area);
    setAddText('');
    setAddProjectId(null);
    if (projects.length === 0) {
      api.getToday().then(d => setProjects(d.projects || [])).catch(() => {});
    }
  }

  async function submitAdd() {
    if (!addTarget || !addText.trim() || submittingAdd) return;
    setSubmittingAdd(true);
    haptic.success();
    try {
      const text = addText.trim();
      const areaId = addTarget.id;
      if (addProjectId) {
        const task = await api.createTask(addProjectId, { title: text });
        if (task?.id) await api.setTaskFocusArea(task.id, areaId);
      } else {
        const item = await api.captureInbox(text);
        if (item?.id) await api.setInboxFocusArea(item.id, areaId);
      }
      setAddTarget(null);
      setAddText('');
      setAddProjectId(null);
      // Ensure the area is expanded so the new item is visible
      setCollapsed(c => ({ ...c, [areaId]: false }));
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmittingAdd(false);
    }
  }

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const itemsByArea = useMemo(() => {
    const map = new Map<string | null, FocusItem[]>();
    if (!board) return map;
    map.set(null, []);
    for (const a of board.areas) map.set(a.id, []);
    for (const t of board.tasks) {
      const item: FocusItem = { ...t, _type: 'task' };
      const key = t.focus_area_id || null;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    for (const i of board.inboxItems) {
      const item: FocusItem = {
        ...i, _type: 'inbox',
        title: i.content,
        status: 'todo',
        priority: 'medium',
      };
      const key = i.focus_area_id || null;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return map;
  }, [board]);

  async function toggleTask(item: FocusItem) {
    haptic.success();
    try {
      if (item._type === 'inbox') {
        await api.processInbox(item.id, { action: 'complete' });
      } else {
        await api.updateTask(item.id, { status: item.status === 'done' ? 'todo' : 'done' });
      }
      loadData();
    } catch {}
  }

  async function moveItem(item: FocusItem, toAreaId: string | null) {
    haptic.press();
    try {
      if (item._type === 'inbox') await api.setInboxFocusArea(item.id, toAreaId);
      else await api.setTaskFocusArea(item.id, toAreaId);
      setMoveTarget(null);
      loadData();
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (loading && !board) {
    return (
      <Screen>
        <View style={s.content}>
          <View style={s.header}>
            <Text style={s.h1}>Focus</Text>
          </View>
          <View style={{ gap: spacing.sm }}>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </View>
        </View>
      </Screen>
    );
  }

  if (error && !board) {
    return (
      <Screen>
        <View style={s.center}>
          <Text style={s.error}>{error}</Text>
          <Button label="Retry" onPress={loadData} variant="secondary" />
        </View>
      </Screen>
    );
  }

  const areas = board?.areas || [];
  const totalItems = (board?.tasks.length || 0) + (board?.inboxItems.length || 0);
  const todayCount = (today?.overdue?.length || 0) + (today?.today?.length || 0) + (today?.tomorrow?.length || 0) + (today?.backlog?.length || 0);

  return (
    <Screen edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { haptic.select(); loadData(); }} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Text style={s.h1}>Focus</Text>
          <Text style={s.subtitle}>
            {areas.length} area{areas.length !== 1 ? 's' : ''} &middot; {totalItems} item{totalItems !== 1 ? 's' : ''}
          </Text>
        </View>

        {areas.length === 0 ? (
          <Card>
            <Text style={s.empty}>No focus areas yet. Create one on the web app to start organising your work.</Text>
          </Card>
        ) : (
          areas.map(area => {
            const items = itemsByArea.get(area.id) || [];
            const isCollapsed = collapsed[area.id];
            return (
              <View key={area.id} style={s.areaBlock}>
                <Pressable
                  onPress={() => { haptic.tap(); setCollapsed(c => ({ ...c, [area.id]: !c[area.id] })); }}
                >
                  <View style={s.areaHeader}>
                    <View style={[s.dot, { backgroundColor: area.color || colors.accent }]} />
                    <Text style={s.areaName}>{area.name}</Text>
                    <Text style={s.areaCount}>{items.length}</Text>
                    <Ionicons
                      name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
                      size={16}
                      color={colors.textMuted}
                    />
                  </View>
                </Pressable>

                {!isCollapsed && (
                  <View style={{ gap: spacing.xs + 2 }}>
                    {items.length === 0 ? (
                      <Text style={s.areaEmpty}>Empty</Text>
                    ) : (
                      items.map((item, i) => (
                        <Animated.View
                          key={`${item._type}-${item.id}`}
                          entering={FadeInUp.duration(180).delay(i * 20)}
                        >
                          <ItemRow
                            item={item}
                            onToggle={() => toggleTask(item)}
                            onMove={() => setMoveTarget(item)}
                          />
                        </Animated.View>
                      ))
                    )}
                    <Pressable
                      onPress={() => openAdd(area)}
                      style={({ pressed }) => [s.addRow, pressed && { opacity: 0.6 }]}
                    >
                      <Ionicons name="add" size={16} color={colors.accent} />
                      <Text style={s.addRowText}>Add task or note</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })
        )}

        {/* Today section */}
        {today && todayCount > 0 && (
          <View style={{ marginTop: spacing.lg }}>
            <SectionHeader
              title="Today"
              subtitle={`${todayCount} item${todayCount !== 1 ? 's' : ''}`}
              onPress={() => setTodayCollapsed(c => !c)}
              trailing={<Ionicons name={todayCollapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={colors.textMuted} />}
            />
            {!todayCollapsed && (
              <View style={{ gap: spacing.sm }}>
                <TodayGroup label="Overdue" tasks={today.overdue} color={colors.red} onToggle={(t) => toggleTask({ ...t, _type: 'task' })} />
                <TodayGroup label="Today" tasks={today.today} onToggle={(t) => toggleTask({ ...t, _type: 'task' })} />
                <TodayGroup label="Tomorrow" tasks={today.tomorrow} dim onToggle={(t) => toggleTask({ ...t, _type: 'task' })} />
                <TodayGroup label="Backlog" tasks={today.backlog} dim onToggle={(t) => toggleTask({ ...t, _type: 'task' })} />
              </View>
            )}
          </View>
        )}

        <View style={{ height: 140 }} />
      </ScrollView>

      {/* Add bottom sheet */}
      <BottomSheet
        visible={!!addTarget}
        onClose={() => { setAddTarget(null); setAddText(''); setAddProjectId(null); }}
        title={addTarget ? `Add to ${addTarget.name}` : 'Add'}
      >
        <View style={{ gap: spacing.md, paddingBottom: spacing.sm }}>
          <Input
            placeholder="What do you want to capture?"
            value={addText}
            onChangeText={setAddText}
            autoFocus
            multiline
            blurOnSubmit
            returnKeyType="done"
            onSubmitEditing={submitAdd}
            style={{ minHeight: 60, textAlignVertical: 'top' }}
          />
          <View>
            <Text style={s.addLabel}>
              {addProjectId ? 'Creates a task in:' : 'Creates an inbox note (no project)'}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.chipRow}
            >
              <Pressable onPress={() => { haptic.select(); setAddProjectId(null); }}>
                <View style={[s.projChip, addProjectId === null && s.projChipActive]}>
                  <Ionicons name="file-tray-outline" size={14} color={addProjectId === null ? colors.accent : colors.textMuted} />
                  <Text style={[s.projChipText, addProjectId === null && s.projChipTextActive]}>Inbox</Text>
                </View>
              </Pressable>
              {projects.map(p => (
                <Pressable key={p.id} onPress={() => { haptic.select(); setAddProjectId(p.id); }}>
                  <View style={[s.projChip, addProjectId === p.id && s.projChipActive]}>
                    {p.icon ? <Text style={{ fontSize: 14 }}>{p.icon}</Text> : null}
                    <Text style={[s.projChipText, addProjectId === p.id && s.projChipTextActive]} numberOfLines={1}>
                      {p.name}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <Button
            label={submittingAdd ? 'Adding…' : 'Add'}
            onPress={submitAdd}
            disabled={!addText.trim() || submittingAdd}
          />
        </View>
      </BottomSheet>

      {/* Move bottom sheet */}
      <BottomSheet
        visible={!!moveTarget}
        onClose={() => setMoveTarget(null)}
        title="Move to focus area"
      >
        {moveTarget && areas.filter(a => a.id !== moveTarget.focus_area_id).map(a => (
          <Pressable
            key={a.id}
            onPress={() => moveItem(moveTarget, a.id)}
            style={({ pressed }) => [s.moveRow, pressed && { opacity: 0.7 }]}
          >
            <View style={[s.dot, { backgroundColor: a.color || colors.accent }]} />
            <Text style={s.moveRowText}>{a.name}</Text>
          </Pressable>
        ))}
        {moveTarget?.focus_area_id && (
          <Pressable
            onPress={() => moveItem(moveTarget, null)}
            style={({ pressed }) => [s.moveRow, pressed && { opacity: 0.7 }]}
          >
            <View style={[s.dot, { backgroundColor: colors.textMuted }]} />
            <Text style={[s.moveRowText, { color: colors.textSecondary }]}>Unassign</Text>
          </Pressable>
        )}
      </BottomSheet>
    </Screen>
  );
}

function ItemRow({ item, onToggle, onMove }: { item: FocusItem; onToggle: () => void; onMove: () => void }) {
  const isInbox = item._type === 'inbox';
  const done = item.status === 'done';
  const barColor = isInbox ? colors.amber : (priorityColor[item.priority || 'medium'] || colors.textMuted);

  return (
    <Card
      accentBorderColor={barColor}
      padded={false}
      onLongPress={onMove}
      style={{ paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.sm + 2 }}
    >
      <View style={s.itemRow}>
        <Pressable
          onPress={onToggle}
          hitSlop={8}
          style={[s.check, done && s.checkDone, isInbox && !done && { borderColor: colors.amber }]}
        >
          {done && <Ionicons name="checkmark" size={14} color="#fff" />}
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.itemTitle, done && s.itemDone]} numberOfLines={2}>
            {item.title}
          </Text>
          <View style={s.itemMeta}>
            {isInbox ? (
              <Chip label="inbox" color={colors.amber} size="xs" />
            ) : (
              <>
                {item.project_icon ? (
                  <Text style={s.metaIcon}>{item.project_icon}</Text>
                ) : null}
                {item.priority ? (
                  <Text style={[s.metaText, { color: priorityColor[item.priority] }]}>{item.priority}</Text>
                ) : null}
              </>
            )}
            {item.due_date ? <Text style={s.metaText}>{item.due_date}</Text> : null}
          </View>
        </View>
        <IconButton onPress={onMove} size={32} accessibilityLabel="Move to another focus area">
          <Ionicons name="swap-vertical" size={16} color={colors.textMuted} />
        </IconButton>
      </View>
    </Card>
  );
}

function TodayGroup({ label, tasks, color, dim, onToggle }: { label: string; tasks: any[] | undefined; color?: string; dim?: boolean; onToggle: (t: any) => void }) {
  if (!tasks || tasks.length === 0) return null;
  return (
    <View>
      <Text style={[s.todayGroupLabel, color ? { color } : null, dim && { color: colors.textMuted }]}>{label}</Text>
      <View style={{ gap: spacing.xs + 2 }}>
        {tasks.map((t: any) => (
          <Card
            key={t.id}
            accentBorderColor={priorityColor[t.priority] || colors.textMuted}
            padded={false}
            style={{ paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.sm + 2 }}
          >
            <View style={s.itemRow}>
              <Pressable
                onPress={() => onToggle(t)}
                hitSlop={8}
                style={[s.check, t.status === 'done' && s.checkDone]}
              >
                {t.status === 'done' && <Ionicons name="checkmark" size={14} color="#fff" />}
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.itemTitle, t.status === 'done' && s.itemDone]} numberOfLines={2}>{t.title}</Text>
                <View style={s.itemMeta}>
                  {t.project_icon ? <Text style={s.metaIcon}>{t.project_icon}</Text> : null}
                  {t.priority ? <Text style={[s.metaText, { color: priorityColor[t.priority] }]}>{t.priority}</Text> : null}
                  {t.due_date ? <Text style={s.metaText}>{t.due_date}</Text> : null}
                </View>
              </View>
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  muted: { color: colors.textMuted, fontSize: fontSize.sm },
  error: { color: colors.red, fontSize: fontSize.md, textAlign: 'center' },

  header: { marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  subtitle: { color: colors.textMuted, fontSize: fontSize.sm, marginTop: 2 },

  empty: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center' },

  areaBlock: { marginBottom: spacing.md },
  areaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
    marginBottom: spacing.sm,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  areaName: { flex: 1, color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  areaCount: { color: colors.textMuted, fontSize: fontSize.xs, fontVariant: ['tabular-nums'] },
  areaEmpty: { color: colors.textDim, fontSize: fontSize.xs, fontStyle: 'italic', paddingVertical: spacing.sm, paddingLeft: spacing.md },

  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  check: {
    width: 20, height: 20, borderRadius: radius.sm,
    borderWidth: 2, borderColor: colors.textMuted,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 1,
  },
  checkDone: { backgroundColor: colors.green, borderColor: colors.green },
  itemTitle: { color: colors.text, fontSize: fontSize.sm, lineHeight: 20 },
  itemDone: { color: colors.textMuted, textDecorationLine: 'line-through' },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, marginTop: 4, flexWrap: 'wrap' },
  metaText: { color: colors.textMuted, fontSize: 11 },
  metaIcon: { fontSize: 12 },

  todayGroupLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },

  moveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  moveRowText: { color: colors.text, fontSize: fontSize.md },

  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder,
    marginTop: 2,
  },
  addRowText: { color: colors.accent, fontSize: fontSize.sm, fontWeight: fontWeight.medium },

  addLabel: { color: colors.textMuted, fontSize: fontSize.xs, marginBottom: spacing.xs },
  chipRow: { flexDirection: 'row', gap: spacing.xs + 2, paddingRight: spacing.md },
  projChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
    maxWidth: 180,
  },
  projChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent + '22',
  },
  projChipText: { color: colors.textSecondary, fontSize: fontSize.sm },
  projChipTextActive: { color: colors.accent, fontWeight: fontWeight.medium },
});
