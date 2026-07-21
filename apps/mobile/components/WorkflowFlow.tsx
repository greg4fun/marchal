import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withRepeat, withTiming, withSequence, cancelAnimation,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';

type IconName = keyof typeof Ionicons.glyphMap;

interface Props {
  projectId: string;
  tasks: any[];
  prompts: any[];
  queueEntries: any[];
}

interface Stage {
  key: string;
  label: string;
  icon: IconName;
  count: number;
  detail: string;
}

const ACTIVE_QUEUE = (e: any) => !['done', 'error', 'cancelled'].includes(e.status);
const RUNNING_QUEUE = (e: any) => ['running', 'executing', 'in_progress', 'claimed'].includes(e.status);

export function WorkflowFlow({ projectId, tasks, prompts, queueEntries }: Props) {
  const [wf, setWf] = useState<any>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [log, setLog] = useState<any[]>([]);

  const loadLive = useCallback(async () => {
    try { setWf(await api.getWorkflow(projectId)); } catch {}
    try { setRuns(await api.getAgentRuns({ project_id: projectId, limit: 20 })); } catch {}
    try { setLog(await api.getWorkflowLog(projectId)); } catch {}
  }, [projectId]);

  useEffect(() => { loadLive(); }, [loadLive]);

  // Derived signals
  const tasksPending = tasks.filter(t => t.status === 'todo' || t.status === 'in_progress').length;
  const promptsReview = prompts.filter(p => p.status === 'under_review').length;
  const promptsApproved = prompts.filter(p => p.status === 'approved').length;
  const queueActiveEntries = queueEntries.filter(ACTIVE_QUEUE);
  const runsActive = runs.filter(r => r.status === 'running').length;
  const execActive = runsActive + queueEntries.filter(RUNNING_QUEUE).length;
  const deployAuto = !!wf?.wf_auto_deploy;
  const recentDeploy = log.find(l => /deploy/i.test(l.action || '') || /deploy/i.test(l.step || ''));

  const running = execActive > 0 || queueActiveEntries.length > 0;
  const fullyAuto = !!(wf?.wf_auto_task_to_prompt && wf?.wf_auto_approve_prompts && wf?.wf_auto_deploy);

  // Poll faster while something is executing.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(loadLive, 5000);
    return () => clearInterval(t);
  }, [running, loadLive]);

  const stages: Stage[] = [
    { key: 'task', label: 'Tasks', icon: 'list', count: tasksPending, detail: tasksPending ? `${tasksPending} pending` : 'clear' },
    { key: 'prompt', label: 'Prompt', icon: 'sparkles', count: promptsReview + promptsApproved, detail: promptsApproved ? `${promptsApproved} approved` : promptsReview ? `${promptsReview} in review` : 'none' },
    { key: 'exec', label: 'Execute', icon: 'flash', count: execActive || queueActiveEntries.length, detail: execActive ? `${execActive} running` : queueActiveEntries.length ? `${queueActiveEntries.length} queued` : 'idle' },
    { key: 'deploy', label: 'Deploy', icon: 'rocket', count: 0, detail: deployAuto ? 'auto' : 'manual' },
  ];

  // Which stage is the live edge of the pipeline?
  let activeIdx = -1;
  if (execActive > 0 || queueActiveEntries.length > 0) activeIdx = 2;
  else if (promptsApproved > 0 || promptsReview > 0) activeIdx = 1;
  else if (tasksPending > 0) activeIdx = 0;
  if (recentDeploy && running) activeIdx = 3;

  const flags = [
    { on: !!wf?.wf_auto_task_to_prompt, label: 'Task→Prompt' },
    { on: !!wf?.wf_auto_merge_similar, label: 'Merge' },
    { on: !!wf?.wf_auto_approve_prompts, label: 'Auto-approve' },
    { on: !!wf?.wf_auto_deploy, label: 'Auto-deploy' },
  ];

  return (
    <View style={s.wrap}>
      <View style={s.headerRow}>
        <Text style={s.title}>Workflow</Text>
        <View style={[s.statusPill, running ? s.pillLive : fullyAuto ? s.pillAuto : s.pillIdle]}>
          {running && <LiveDot />}
          <Text style={[s.statusText, running ? { color: colors.green } : fullyAuto ? { color: colors.cyan } : { color: colors.textMuted }]}>
            {running ? 'Running' : fullyAuto ? 'Automated · idle' : 'Manual'}
          </Text>
        </View>
      </View>

      {/* Flow graph */}
      <View style={s.graph}>
        {stages.map((st, i) => {
          const isActive = i === activeIdx;
          const isPast = activeIdx >= 0 && i < activeIdx;
          const hasWork = st.count > 0;
          return (
            <View key={st.key} style={s.stageRow}>
              <FlowNode stage={st} active={isActive} past={isPast} hasWork={hasWork} />
              {i < stages.length - 1 && <Connector filled={isPast || (isActive && running)} />}
            </View>
          );
        })}
      </View>

      {/* Automation flags */}
      <View style={s.flagRow}>
        {flags.map(f => (
          <View key={f.label} style={[s.flag, f.on ? s.flagOn : s.flagOff]}>
            <View style={[s.flagDot, { backgroundColor: f.on ? colors.green : colors.textDim }]} />
            <Text style={[s.flagText, { color: f.on ? colors.text : colors.textMuted }]}>{f.label}</Text>
          </View>
        ))}
      </View>

      {/* Live log feed */}
      {log.length > 0 && (
        <View style={s.feed}>
          <Text style={s.feedTitle}>Recent activity</Text>
          {log.slice(0, 5).map((l, i) => (
            <View key={l.id || i} style={s.feedRow}>
              <View style={[s.feedDot, { backgroundColor: /fail|error/i.test(l.action || l.step || '') ? colors.red : colors.accentLight }]} />
              <Text style={s.feedText} numberOfLines={1}>
                {(l.action || l.step || 'event').replace(/_/g, ' ')}
                {l.detail ? ` — ${l.detail}` : ''}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function FlowNode({ stage, active, past, hasWork }: { stage: Stage; active: boolean; past: boolean; hasWork: boolean }) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 900 })), -1, false);
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => cancelAnimation(pulse);
  }, [active]);

  const glow = useAnimatedStyle(() => ({
    opacity: 0.35 + pulse.value * 0.45,
    transform: [{ scale: 1 + pulse.value * 0.12 }],
  }));

  const tone = active ? colors.green : past ? colors.cyan : hasWork ? colors.amber : colors.cardBorderStrong;
  const bg = active ? 'rgba(34,197,94,0.12)' : past ? 'rgba(6,182,212,0.10)' : hasWork ? colors.amberSoft : colors.card;

  return (
    <View style={s.nodeCol}>
      <View style={s.nodeIconWrap}>
        {active && <Animated.View style={[s.nodeGlow, glow]} />}
        <View style={[s.node, { borderColor: tone, backgroundColor: bg }]}>
          <Ionicons name={stage.icon} size={20} color={tone} />
          {stage.count > 0 && (
            <View style={[s.badge, { backgroundColor: tone }]}>
              <Text style={s.badgeText}>{stage.count}</Text>
            </View>
          )}
        </View>
      </View>
      <Text style={[s.nodeLabel, active && { color: colors.text }]}>{stage.label}</Text>
      <Text style={s.nodeDetail}>{stage.detail}</Text>
    </View>
  );
}

function Connector({ filled }: { filled: boolean }) {
  return (
    <View style={s.connector}>
      <View style={[s.connectorLine, { backgroundColor: filled ? colors.cyan : colors.cardBorderStrong }]} />
      <Ionicons name="chevron-forward" size={14} color={filled ? colors.cyan : colors.textDim} style={s.connectorChevron} />
    </View>
  );
}

function LiveDot() {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withRepeat(withSequence(withTiming(0.3, { duration: 600 }), withTiming(1, { duration: 600 })), -1, false);
    return () => cancelAnimation(o);
  }, []);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green }, st]} />;
}

const s = StyleSheet.create({
  wrap: {
    backgroundColor: colors.bgElevated, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.cardBorder,
    padding: spacing.md, marginBottom: spacing.md,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  title: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1 },
  pillLive: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  pillAuto: { borderColor: colors.cyan, backgroundColor: 'rgba(6,182,212,0.10)' },
  pillIdle: { borderColor: colors.cardBorderStrong, backgroundColor: colors.card },
  statusText: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },

  graph: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  stageRow: { flexDirection: 'row', alignItems: 'flex-start', flex: 1 },
  nodeCol: { alignItems: 'center', width: 62 },
  nodeIconWrap: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  nodeGlow: { position: 'absolute', width: 52, height: 52, borderRadius: 26, backgroundColor: colors.green },
  node: {
    width: 46, height: 46, borderRadius: 23, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: fontWeight.bold },
  nodeLabel: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: fontWeight.medium, marginTop: 4 },
  nodeDetail: { color: colors.textMuted, fontSize: 10, marginTop: 1, textAlign: 'center' },

  connector: { flex: 1, height: 46, justifyContent: 'center', alignItems: 'center' },
  connectorLine: { height: 2, width: '100%', borderRadius: 1 },
  connectorChevron: { position: 'absolute' },

  flagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.md },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1 },
  flagOn: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  flagOff: { borderColor: colors.cardBorder, backgroundColor: colors.card },
  flagDot: { width: 6, height: 6, borderRadius: 3 },
  flagText: { fontSize: 10, fontWeight: fontWeight.medium },

  feed: { marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.cardBorder },
  feedTitle: { color: colors.textMuted, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: spacing.xs },
  feedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 3 },
  feedDot: { width: 6, height: 6, borderRadius: 3 },
  feedText: { color: colors.textSecondary, fontSize: fontSize.xs, flex: 1 },
});
