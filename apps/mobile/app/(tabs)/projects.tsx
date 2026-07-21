import { useState, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, RefreshControl, StyleSheet } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Chip, SkeletonRow } from '@/components';

const STATUS_COLORS: Record<string, string> = {
  building: colors.green,
  launched: colors.cyan,
  exploring: colors.amber,
  idea: colors.purple,
  paused: colors.textMuted,
};

const STATUS_ORDER = ['building', 'launched', 'exploring', 'idea', 'paused'];

export default function ProjectsScreen() {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const loadData = useCallback(async () => {
    try {
      const data = await api.getToday();
      setProjects(data.projects || []);
    } catch (err: any) {
      if (err.message === 'UNAUTHORIZED') router.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  // Bucket by status for a lighter IA on long project lists
  const grouped = useMemo(() => {
    const buckets: Record<string, any[]> = {};
    for (const p of projects) {
      const key = p.status || 'other';
      (buckets[key] ||= []).push(p);
    }
    return STATUS_ORDER
      .map(k => ({ status: k, items: buckets[k] || [] }))
      .filter(g => g.items.length > 0);
  }, [projects]);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { haptic.select(); loadData(); }} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Text style={s.h1}>Projects</Text>
          <Text style={s.subtitle}>
            {projects.length} project{projects.length !== 1 ? 's' : ''}
          </Text>
        </View>

        {loading && projects.length === 0 && (
          <View style={{ gap: spacing.sm }}>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </View>
        )}

        {grouped.map(group => {
          let rowIdx = 0;
          return (
            <View key={group.status} style={s.group}>
              <Text style={s.groupLabel}>{group.status}</Text>
              <View style={{ gap: spacing.sm }}>
                {group.items.map((p: any) => {
                  const i = rowIdx++;
                  return (
                    <Animated.View key={p.id} entering={FadeInUp.duration(180).delay(i * 20)}>
                      <Card
                        onPress={() => router.push(`/project/${p.id}`)}
                        padded={false}
                        style={s.card}
                      >
                        <Text style={s.icon}>{p.icon || '🚀'}</Text>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.name} numberOfLines={1}>{p.name}</Text>
                          {p.tagline ? <Text style={s.tagline} numberOfLines={1}>{p.tagline}</Text> : null}
                        </View>
                        <View style={s.rightCol}>
                          <Chip label={p.status} color={STATUS_COLORS[p.status] || colors.textMuted} size="xs" />
                          {p.pending_tasks > 0 ? (
                            <Text style={s.taskCount}>{p.pending_tasks} task{p.pending_tasks !== 1 ? 's' : ''}</Text>
                          ) : null}
                        </View>
                      </Card>
                    </Animated.View>
                  );
                })}
              </View>
            </View>
          );
        })}

        {!loading && projects.length === 0 && (
          <Card><Text style={s.empty}>No projects yet.</Text></Card>
        )}

        <View style={{ height: 140 }} />
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  subtitle: { color: colors.textMuted, fontSize: fontSize.sm, marginTop: 2 },

  group: { marginBottom: spacing.md },
  groupLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.xs + 2,
  },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  icon: { fontSize: 28 },
  name: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  tagline: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 2 },
  rightCol: { alignItems: 'flex-end', gap: spacing.xs },
  taskCount: { color: colors.textMuted, fontSize: 11, fontVariant: ['tabular-nums'] },

  empty: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center' },
});
