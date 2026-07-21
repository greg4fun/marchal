// Mode-scoped notification counts (spec §4.5). One instance lives in Layout;
// values flow down as props.
//
// Queries deliberately REUSE the same queryKey/queryFn as the source hooks in
// hooks/useProjects.ts (terminal-approvals, machines, execution-queue, …) so
// the cache is shared and nothing polls twice — but declared inline here so
// they can be disabled wholesale for member users (modes off ⇒ zero polling).

import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { ModeId, NotificationCategory } from './types';
import { modeById } from './registry';
import { useMode } from './ModeContext';

const QUIET_KEY = 'launchpad:mode:quiet';

// Prompts waiting on a human decision — single-sourced with TodayPage/ApprovalQueue.
export const AWAITING_PROMPT_STATUSES = new Set(['under_review', 'draft']);
// Parked prompts keep their status but leave every "decide now" surface.
export const isAwaitingPrompt = (p: any) => AWAITING_PROMPT_STATUSES.has(p.status) && !p.parked_at;
const ACTIVE_QUEUE_STATUSES = new Set(['queued', 'waiting_for_machine', 'picked_up', 'executing']);

export interface ModeNotifications {
  categoryCounts: Record<NotificationCategory, number>;
  countForMode: (id: ModeId) => number;
  currentCategories: Set<NotificationCategory>;
  quietOtherModes: boolean;
  setQuietOtherModes: (v: boolean) => void;
  // Should this category's inline surfaces (toasts, banners) render right now?
  isCategoryLive: (c: NotificationCategory) => boolean;
}

export function useModeNotifications(): ModeNotifications {
  const { mode } = useMode();
  const enabled = mode !== null;
  const [quietOtherModes, setQuietState] = useState(() => {
    try { return (localStorage.getItem(QUIET_KEY) ?? '1') === '1'; } catch { return true; }
  });

  const { data: prompts } = useQuery({
    queryKey: ['command-prompts-all'], queryFn: api.getAllCommandPrompts, enabled,
  });
  const { data: approvals } = useQuery({
    queryKey: ['terminal-approvals'], queryFn: api.getTerminalApprovals, refetchInterval: 5000, enabled,
  });
  const { data: questions } = useQuery({
    queryKey: ['agent-questions', { status: 'pending' }],
    queryFn: () => api.getAgentQuestions({ status: 'pending' }),
    refetchInterval: 15000, enabled,
  });
  const { data: queue } = useQuery({
    queryKey: ['execution-queue', undefined],
    queryFn: () => api.getExecutionQueue(undefined),
    refetchInterval: 5000, enabled,
  });
  const { data: inboxData } = useQuery({
    queryKey: ['inbox-count'], queryFn: api.getInboxCount, refetchInterval: 30000, enabled,
  });
  const { data: machines } = useQuery({
    queryKey: ['machines'], queryFn: api.getMachines, refetchInterval: 15000, enabled,
  });

  const categoryCounts = useMemo<Record<NotificationCategory, number>>(() => {
    const awaitingPrompts = ((prompts as any[]) || []).filter(isAwaitingPrompt).length;
    const pendingApprovals = ((approvals as any[]) || []).length;
    const pendingQuestions = ((questions as any[]) || []).length;
    const activeQueue = ((queue as any[]) || []).filter((e) => ACTIVE_QUEUE_STATUSES.has(e.status)).length;
    const offlineMachines = ((machines as any[]) || []).filter((m) => m.status !== 'online').length;
    return {
      'approvals': pendingApprovals + pendingQuestions + awaitingPrompts,
      'agent-activity': activeQueue,
      'inbox': (inboxData as any)?.count ?? 0,
      'finance': 0, // sources arrive with CEO aggregates (Phase 4)
      'growth': 0,  // sources arrive with GrowthTracks (Phase 4)
      'system': offlineMachines,
    };
  }, [prompts, approvals, questions, queue, inboxData, machines]);

  const countForMode = useCallback((id: ModeId) => {
    const m = modeById.get(id);
    if (!m) return 0;
    return m.notificationCategories.reduce((sum, c) => sum + categoryCounts[c], 0);
  }, [categoryCounts]);

  const currentCategories = useMemo(
    () => new Set<NotificationCategory>(mode?.notificationCategories ?? []),
    [mode],
  );

  const setQuietOtherModes = useCallback((v: boolean) => {
    setQuietState(v);
    try { localStorage.setItem(QUIET_KEY, v ? '1' : '0'); } catch {}
  }, []);

  const isCategoryLive = useCallback((c: NotificationCategory) => {
    if (!mode) return true; // modes disabled (member) — no scoping
    if (currentCategories.has(c)) return true;
    return !quietOtherModes;
  }, [mode, currentCategories, quietOtherModes]);

  return { categoryCounts, countForMode, currentCategories, quietOtherModes, setQuietOtherModes, isCategoryLive };
}
