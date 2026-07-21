// Now/Next sources per mode (spec §10): at most three items, drawn from the
// mode's OWN queue. Every source is an existing cached endpoint — queries are
// enabled only for the active mode, so idle modes cost nothing.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import {
  useAllCommandPrompts,
  useAgentQuestions,
  useMachines,
  useTerminalApprovals,
  useInboxCount,
} from '../hooks/useProjects';
import type { ModeDefinition, ModeId, NowNextItem } from './types';
import { isAwaitingPrompt } from './useModeNotifications';

export function useModeQueue(mode: ModeDefinition | null): NowNextItem[] {
  const id = (mode?.id ?? null) as ModeId | null;

  // Developer sources (shared cache with the notification counts).
  const { data: approvals } = useTerminalApprovals();
  const { data: questions } = useAgentQuestions({ status: 'pending' });
  const { data: prompts } = useAllCommandPrompts();
  const { data: machines } = useMachines();
  const { data: inboxData } = useInboxCount();

  // Mode-specific sources — enabled only when their mode is active.
  const { data: evalHealth } = useQuery({
    queryKey: ['eval-health'], queryFn: api.getEvalHealth, enabled: id === 'ai-operator',
  });
  const { data: weeklyFocus } = useQuery({
    queryKey: ['weekly-focus'], queryFn: api.getWeeklyFocus, enabled: id === 'ceo',
  });
  const { data: gaps } = useQuery({
    queryKey: ['ceo-gaps'], queryFn: api.getCeoGaps, enabled: id === 'ceo',
  });
  const { data: readiness } = useQuery({
    queryKey: ['pitch-readiness'], queryFn: api.getPitchReadiness, enabled: id === 'investor',
  });
  const { data: nextUp } = useQuery({
    queryKey: ['publisher-next-up'], queryFn: api.getPublisherNextUp, enabled: id === 'publisher',
  });

  return useMemo<NowNextItem[]>(() => {
    if (!mode) return [];
    const items: NowNextItem[] = [];

    switch (mode.id) {
      case 'developer': {
        for (const a of approvals || []) {
          items.push({ id: `appr-${a.id}`, label: `Approve: ${(a.command || a.question || 'terminal request').slice(0, 48)}`, to: '/dev', urgency: 'now' });
        }
        for (const q of questions || []) {
          items.push({ id: `q-${q.id}`, label: `Answer: ${(q.question_text || '').slice(0, 48)}`, to: '/dev', urgency: 'now' });
        }
        for (const p of (prompts || []).filter(isAwaitingPrompt)) {
          items.push({ id: `p-${p.id}`, label: `Review: ${p.title}`, to: '/dev', urgency: 'next' });
        }
        break;
      }
      case 'inventor': {
        const count = inboxData?.count ?? 0;
        if (count > 0) {
          items.push({ id: 'inbox', label: `${count} capture${count > 1 ? 's' : ''} to process`, to: '/inventor', urgency: 'now' });
        }
        break;
      }
      case 'ai-operator': {
        // Worst regression first; then datasets that have never completed a run.
        for (const h of ((evalHealth as any[]) || [])) {
          if (h.delta != null && h.delta < 0) {
            items.push({ id: `reg-${h.id}`, label: `Regressed ${Math.round(h.delta * -100)}pt: ${h.name}`, to: '/aiop', urgency: 'now' });
          } else if (h.latest_pass_rate == null && h.case_count > 0) {
            items.push({ id: `ungraded-${h.id}`, label: `No completed run: ${h.name}`, to: '/aiop', urgency: 'next' });
          }
        }
        break;
      }
      case 'ceo': {
        if (!weeklyFocus?.text) {
          items.push({ id: 'focus-unset', label: 'Set this week’s focus — one thing', to: '/ceo', urgency: 'now' });
        } else {
          items.push({ id: 'focus', label: `Focus: ${weeklyFocus.text}`, to: '/ceo', urgency: 'now' });
        }
        const top = ((gaps as any[]) || [])[0];
        if (top) {
          items.push({ id: `gap-${top.kind}`, label: `${top.project ? `${top.project.name}: ` : ''}${top.label}`, to: '/ceo', urgency: 'next' });
        }
        break;
      }
      case 'investor': {
        // Biggest pitch gap = least complete non-archived pack.
        const worst = ((readiness as any[]) || [])[0];
        if (worst && (worst.completeness_score ?? 0) < 1) {
          items.push({ id: `pack-${worst.id}`, label: `${worst.project_name}: ${worst.biggest_gap}`, to: `/investor/pack/${worst.id}`, urgency: 'now' });
        }
        break;
      }
      case 'publisher': {
        const c = nextUp?.next_content?.[0];
        if (c) items.push({ id: `pub-${c.id}`, label: `Publish: ${c.title} (${(c.scheduled_for || '').slice(0, 10)})`, to: '/publisher', urgency: 'now' });
        const st = nextUp?.next_steps?.[0];
        if (st) items.push({ id: `step-${st.track_id}`, label: `${st.project_name}: ${st.step?.title}`, to: '/publisher', urgency: 'next' });
        break;
      }
      case 'admin': {
        for (const m of (machines || []).filter((m: any) => m.status !== 'online')) {
          items.push({ id: `m-${m.id}`, label: `${m.display_name || m.hostname} offline`, to: '/admin/wall', urgency: 'now' });
        }
        break;
      }
    }

    return items.slice(0, 3);
  }, [mode, approvals, questions, prompts, machines, inboxData, evalHealth, weeklyFocus, gaps, readiness, nextUp]);
}
