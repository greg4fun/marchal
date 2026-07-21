import { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { ChairmanChat } from '@/components/board/ChairmanChat';
import { RevenueView } from '@/components/board/RevenueView';
import { TodayView } from '@/components/board/TodayView';
import { CallMemberSheet } from '@/components/board/CallMemberSheet';

type Segment = 'chairman' | 'revenue' | 'today';
const SEGMENTS: { key: Segment; label: string; icon: string }[] = [
  { key: 'chairman', label: 'Chairman', icon: '🎩' },
  { key: 'revenue', label: 'Revenue', icon: '⏱' },
  { key: 'today', label: 'Today', icon: '✅' },
];

export default function BoardScreen() {
  const [seg, setSeg] = useState<Segment>('chairman');
  const [callSheet, setCallSheet] = useState(false);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={s.root}>
      <StatusBar barStyle="light-content" />
      <View style={s.header}>
        <Text style={s.title}>Board</Text>
        <Pressable
          onPress={() => { haptic.press(); setCallSheet(true); }}
          style={s.callBtn}
          hitSlop={8}
        >
          <Ionicons name="call" size={18} color="#fff" />
        </Pressable>
      </View>

      <View style={s.segmented}>
        {SEGMENTS.map(item => (
          <Pressable
            key={item.key}
            onPress={() => { haptic.select(); setSeg(item.key); }}
            style={[s.segTab, seg === item.key && s.segTabActive]}
          >
            <Text style={[s.segLabel, seg === item.key && s.segLabelActive]}>
              {item.icon} {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={{ flex: 1 }}>
        {seg === 'chairman' && <ChairmanChat />}
        {seg === 'revenue' && <RevenueView />}
        {seg === 'today' && <TodayView />}
      </View>

      <CallMemberSheet visible={callSheet} onClose={() => setCallSheet(false)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xs,
  },
  title: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  callBtn: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.green,
    alignItems: 'center', justifyContent: 'center',
  },
  segmented: {
    flexDirection: 'row', marginHorizontal: spacing.md, marginBottom: spacing.sm,
    backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.cardBorder, padding: 3,
  },
  segTab: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.sm, alignItems: 'center' },
  segTabActive: { backgroundColor: colors.accent },
  segLabel: { color: colors.textMuted, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  segLabelActive: { color: '#fff' },
});
