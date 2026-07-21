import { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';

// Week-1 revenue plan set by the board (mirrors the web Revenue Clock). Progress
// is keyed by item id in AsyncStorage — keep ids stable across edits.
const STORAGE_KEY = 'launchpad_revenue_done';
const DEADLINE = new Date('2026-07-09T23:59:59+01:00').getTime();

const PROJECT_TONE: Record<string, string> = {
  legaldoc: colors.green,
  academy: colors.cyan,
  marshal: colors.purple,
  content: colors.orange,
  you: colors.amber,
  portfolio: colors.textSecondary,
};

interface Decision { n: string; title: string; body: string }
const DECISIONS: Decision[] = [
  { n: '①', title: 'Pricing', body: 'Templates £4–19 single, ~£29–49/mo bundle. Academy £79 founding deposit or £399 seat.' },
  { n: '②', title: 'Legal-risk posture', body: 'Approve the "templates, not legal advice" disclaimer + the audit verdict on what can be sold.' },
  { n: '③', title: 'Public narrative', body: 'Approve the build-in-public angle: "my AI board shipped a paid product in 72 hours."' },
];

interface Item { id: string; text: string; who: string; project?: keyof typeof PROJECT_TONE; ceo?: boolean }
interface Day { day: string; items: Item[] }
const DAYS: Day[] = [
  {
    day: 'Day 1 · Gate',
    items: [
      { id: 'audit', text: 'Licensing / provenance audit of the 3,817 templates (GREEN/AMBER/RED)', who: 'Board query', project: 'legaldoc' },
      { id: 'disclaimer', text: 'Disclaimer + terms wrapper drafted', who: 'Enterprise Risk', project: 'legaldoc' },
      { id: 'stripe-skeleton', text: 'Stripe checkout skeleton behind a flag', who: 'Worker agents', project: 'legaldoc' },
      { id: 'decisions', text: '★ You: decisions ①②③ — 15 min, unblocks the week', who: 'You', project: 'you', ceo: true },
    ],
  },
  {
    day: 'Day 2',
    items: [
      { id: 'verdict', text: 'Audit verdict → GO or PIVOT (B2B data-API)', who: 'Chairman', project: 'legaldoc' },
      { id: 'seo', text: 'SEO landing pages for top template categories', who: 'Worker agents', project: 'legaldoc' },
      { id: 'academy-page', text: 'Academy founding-member checkout page', who: 'Worker agents', project: 'academy' },
    ],
  },
  {
    day: 'Day 3 · Ship',
    items: [
      { id: 'paywall-live', text: 'Flip Stripe paywall live (if GO)', who: 'Worker agents', project: 'legaldoc' },
      { id: 'b2b-list', text: '50 legal-tech companies for the B2B data-API pitch', who: 'Opportunist', project: 'legaldoc' },
      { id: 'launch-post', text: 'Build-in-public launch post', who: 'LinkedIn AI', project: 'content' },
      { id: 'first-sale', text: '★ First £ through the door', who: 'Portfolio', project: 'portfolio' },
    ],
  },
];

function fmtCountdown(ms: number): string {
  if (ms <= 0) return 'Deadline passed';
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  const rem = h % 24;
  if (d > 0) return `${d}d ${rem}h left`;
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${h}h ${m}m left`;
}

export function RevenueView() {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(v => { if (v) setDone(JSON.parse(v)); });
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  function toggle(id: string) {
    haptic.tap();
    setDone(prev => {
      const next = { ...prev, [id]: !prev[id] };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  const allItems = DAYS.flatMap(d => d.items);
  const completed = allItems.filter(i => done[i.id]).length;
  const pct = Math.round((completed / allItems.length) * 100);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xxl }}>
      {/* Countdown header */}
      <View style={s.clock}>
        <Text style={s.clockLabel}>WEEK-1 REVENUE SPRINT</Text>
        <Text style={s.clockTime}>{fmtCountdown(DEADLINE - now)}</Text>
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${pct}%` }]} />
        </View>
        <Text style={s.progressText}>{completed}/{allItems.length} done · {pct}%</Text>
      </View>

      {/* Decisions */}
      <Text style={s.h}>Decisions only you can make</Text>
      {DECISIONS.map(d => (
        <View key={d.n} style={s.decision}>
          <Text style={s.decisionN}>{d.n}</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.decisionTitle}>{d.title}</Text>
            <Text style={s.decisionBody}>{d.body}</Text>
          </View>
        </View>
      ))}

      {/* Day plan */}
      {DAYS.map(day => (
        <View key={day.day} style={{ marginTop: spacing.lg }}>
          <Text style={s.dayLabel}>{day.day}</Text>
          {day.items.map(it => {
            const isDone = !!done[it.id];
            const tone = it.project ? PROJECT_TONE[it.project] : colors.textMuted;
            return (
              <Pressable key={it.id} onPress={() => toggle(it.id)} style={[s.item, it.ceo && s.itemCeo]}>
                <View style={[s.check, isDone && { backgroundColor: colors.green, borderColor: colors.green }]}>
                  {isDone && <Ionicons name="checkmark" size={13} color="#fff" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.itemText, isDone && s.itemDone]}>{it.text}</Text>
                  <View style={s.itemMeta}>
                    <View style={[s.dot, { backgroundColor: tone }]} />
                    <Text style={s.itemWho}>{it.who}</Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <Text style={s.footnote}>Edit the plan on the web Revenue tab. Progress here is local to this device.</Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  clock: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorderStrong,
    borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', marginBottom: spacing.lg,
  },
  clockLabel: { color: colors.textMuted, fontSize: 10, letterSpacing: 1.5, fontWeight: fontWeight.semibold },
  clockTime: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold, marginTop: spacing.xs },
  progressTrack: { width: '100%', height: 6, borderRadius: 3, backgroundColor: colors.bgElevated, marginTop: spacing.md, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.green, borderRadius: 3 },
  progressText: { color: colors.textSecondary, fontSize: fontSize.xs, marginTop: spacing.xs },

  h: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold, marginBottom: spacing.sm },
  decision: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.bgElevated, borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder, padding: spacing.md, marginBottom: spacing.sm },
  decisionN: { color: colors.accentLight, fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  decisionTitle: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold, marginBottom: 2 },
  decisionBody: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 19 },

  dayLabel: { color: colors.textMuted, fontSize: fontSize.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.sm },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder, padding: spacing.md, marginBottom: spacing.sm },
  itemCeo: { borderColor: colors.amber, backgroundColor: colors.amberSoft },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  itemText: { color: colors.text, fontSize: fontSize.sm, lineHeight: 20 },
  itemDone: { textDecorationLine: 'line-through', color: colors.textMuted },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  itemWho: { color: colors.textMuted, fontSize: fontSize.xs },

  footnote: { color: colors.textDim, fontSize: fontSize.xs, textAlign: 'center', marginTop: spacing.lg, fontStyle: 'italic' },
});
