import { useState, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, RefreshControl, Alert, StyleSheet, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Chip, Button, BottomSheet, SkeletonRow } from '@/components';

type Filter = 'all' | 'text' | 'voice';

export default function InboxScreen() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<any[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [actionItem, setActionItem] = useState<any | null>(null);
  const [quickText, setQuickText] = useState('');
  const [capturing, setCapturing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [inbox, today] = await Promise.all([
        api.getInbox(),
        api.getToday(),
      ]);
      setItems(inbox);
      // Exclude the system Inbox project from destination lists — you can't move
      // an Inbox item *into* Inbox.
      setProjects((today.projects || []).filter((p: any) => p.slug !== 'inbox'));
    } catch (err: any) {
      if (err.message === 'UNAUTHORIZED') router.replace('/login');
    }
    setLoading(false);
  }, [router]);

  async function handleQuickCapture() {
    const text = quickText.trim();
    if (!text || capturing) return;
    setCapturing(true);
    try {
      await api.captureInbox(text, 'text');
      haptic.success();
      setQuickText('');
      loadData();
    } catch (err: any) {
      Alert.alert('Capture failed', err.message);
    } finally {
      setCapturing(false);
    }
  }

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'voice') return items.filter(i => i.content_type === 'voice');
    return items.filter(i => i.content_type !== 'voice');
  }, [items, filter]);

  const voiceCount = items.filter(i => i.content_type === 'voice').length;
  const textCount = items.length - voiceCount;

  async function process(item: any, action: string, projectId?: string) {
    haptic.press();
    try {
      const today = new Date().toISOString().split('T')[0];
      await api.processInbox(item.id, { action, project_id: projectId, due_date: today });
      setActionItem(null);
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  }

  async function deleteItem(item: any) {
    haptic.warning();
    Alert.alert('Delete item?', 'This removes the item and its audio.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await api.deleteInbox(item.id);
            setActionItem(null);
            loadData();
          } catch (err: any) { Alert.alert('Error', err.message); }
        },
      },
    ]);
  }

  function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { haptic.select(); loadData(); }} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Text style={s.h1}>📥 Inbox</Text>
          <Text style={s.subtitle}>
            {items.length} item{items.length !== 1 ? 's' : ''}
            {voiceCount > 0 ? ` · ${voiceCount} voice` : ''}
            {textCount > 0 ? ` · ${textCount} text` : ''}
          </Text>
        </View>

        {/* Quick capture — always lands in the Inbox project */}
        <View style={s.quickCaptureRow}>
          <TextInput
            value={quickText}
            onChangeText={setQuickText}
            placeholder="Capture anything…"
            placeholderTextColor={colors.textMuted}
            style={s.quickCaptureInput}
            returnKeyType="send"
            onSubmitEditing={handleQuickCapture}
            blurOnSubmit={false}
          />
          <Pressable
            onPress={handleQuickCapture}
            disabled={capturing || !quickText.trim()}
            style={({ pressed }) => [
              s.quickCaptureBtn,
              (capturing || !quickText.trim()) && { opacity: 0.5 },
              pressed && { opacity: 0.7 },
            ]}
          >
            {capturing ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={s.quickCaptureBtnLabel}>+ Add</Text>
            )}
          </Pressable>
        </View>

        {items.length > 0 && (
          <View style={s.filterRow}>
            {(['all', 'text', 'voice'] as Filter[]).map(f => (
              <Pressable
                key={f}
                onPress={() => { haptic.select(); setFilter(f); }}
                style={[s.filterTab, filter === f && s.filterTabActive]}
              >
                <Text style={[s.filterTabLabel, filter === f && s.filterTabLabelActive]}>
                  {f === 'all' ? 'All' : f === 'text' ? 'Text' : 'Voice'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {!loading && items.length === 0 && (
          <Card>
            <View style={s.emptyBox}>
              <Ionicons name="mail-open-outline" size={36} color={colors.textMuted} />
              <Text style={s.emptyTitle}>Inbox zero</Text>
              <Text style={s.emptyHint}>Tap the + button to capture a thought.</Text>
            </View>
          </Card>
        )}

        <View style={{ gap: spacing.sm }}>
          {loading && filtered.length === 0 && (
            <>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </>
          )}
          {filtered.map((item, i) => {
            const isVoice = item.content_type === 'voice';
            const display = item.transcription || item.content || '';
            return (
              <Animated.View
                key={item.id}
                entering={FadeInUp.duration(180).delay(i * 20)}
              >
              <Card
                accentBorderColor={isVoice ? colors.purple : colors.accent}
                onPress={() => setActionItem(item)}
                padded={false}
                style={s.itemCard}
              >
                <View style={s.itemMeta}>
                  {isVoice ? <Chip label="voice" color={colors.purple} size="xs" leftIcon={<Ionicons name="mic" size={10} color={colors.purple} />} /> : null}
                  {isVoice && !item.transcription ? <Chip label="needs transcription" color={colors.amber} size="xs" /> : null}
                  {item.due_date ? <Chip label={item.due_date} color={colors.blue} size="xs" /> : null}
                  <Text style={s.time}>{timeAgo(item.created_at)}</Text>
                </View>
                <Text style={s.itemContent} numberOfLines={4}>{display}</Text>
                <Text style={s.itemHint}>Tap to process</Text>
              </Card>
              </Animated.View>
            );
          })}
        </View>

        <View style={{ height: 140 }} />
      </ScrollView>

      {/* Action sheet for an inbox item */}
      <BottomSheet
        visible={!!actionItem}
        onClose={() => setActionItem(null)}
        title="Process item"
        large
      >
        {actionItem && (
          <View style={{ gap: spacing.md }}>
            <Card variant="flat">
              <Text style={s.sheetContent}>{actionItem.transcription || actionItem.content}</Text>
            </Card>

            <Text style={s.sheetSectionLabel}>Move to project</Text>
            <View style={s.projectGrid}>
              {projects.map((p: any) => (
                <Pressable
                  key={p.id}
                  onPress={() => process(actionItem, 'task', p.id)}
                  style={({ pressed }) => [s.projectBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={s.projectBtnIcon}>{p.icon || '🚀'}</Text>
                  <Text style={s.projectBtnName} numberOfLines={1}>{p.name}</Text>
                </Pressable>
              ))}
            </View>

            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              <Button label="Discard" variant="secondary" onPress={() => process(actionItem, 'discard')} fullWidth />
              <Button label="Delete permanently" variant="danger" onPress={() => deleteItem(actionItem)} fullWidth hapticOnPress="warning" />
            </View>
          </View>
        )}
      </BottomSheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  header: { marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  subtitle: { color: colors.textMuted, fontSize: fontSize.sm, marginTop: 2 },

  quickCaptureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    marginBottom: spacing.md,
  },
  quickCaptureInput: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: fontSize.sm,
  },
  quickCaptureBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  quickCaptureBtnLabel: {
    color: '#fff',
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },

  filterRow: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 3,
    marginBottom: spacing.md,
  },
  filterTab: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  filterTabActive: { backgroundColor: colors.cardBorderStrong },
  filterTabLabel: { color: colors.textMuted, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  filterTabLabelActive: { color: colors.text },

  emptyBox: { alignItems: 'center', paddingVertical: spacing.md, gap: spacing.xs },
  emptyTitle: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  emptyHint: { color: colors.textMuted, fontSize: fontSize.sm },

  itemCard: { padding: spacing.md, gap: spacing.xs + 2 },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, flexWrap: 'wrap' },
  time: { marginLeft: 'auto', color: colors.textMuted, fontSize: 11 },
  itemContent: { color: colors.text, fontSize: fontSize.sm, lineHeight: 20 },
  itemHint: { color: colors.textDim, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 2 },

  sheetContent: { color: colors.text, fontSize: fontSize.sm, lineHeight: 22 },
  sheetSectionLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  projectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  projectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    minWidth: 120,
    flexGrow: 1,
  },
  projectBtnIcon: { fontSize: 16 },
  projectBtnName: { color: colors.text, fontSize: fontSize.sm, fontWeight: fontWeight.medium, flexShrink: 1 },
});
