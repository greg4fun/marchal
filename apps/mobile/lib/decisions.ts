import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

// Decision plumbing for board calls/chat: parsing the chairman's ```decision
// blocks into tappable options, and polling the fleet's pending terminal
// approvals (Claude Code sessions stuck on an interactive dialog).

export interface DecisionOption {
  id: string;
  label: string;
}

export interface DecisionBlock {
  question: string;
  options: DecisionOption[];
}

// The chairman is instructed (scripts/board.ts chat-mode prompt) to emit at
// most one fenced block at the end of a reply:
// ```decision
// {"question": "...", "options": [{"id": "...", "label": "..."}]}
// ```
// Anything malformed degrades gracefully — caller renders the raw fence.
export function parseDecisionBlock(content: string): DecisionBlock | null {
  const match = content.match(/```decision\s*\n([\s\S]*?)```/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (typeof parsed?.question !== 'string' || !Array.isArray(parsed?.options)) return null;
    const options = parsed.options
      .filter((o: any) => o && typeof o.label === 'string')
      .slice(0, 6)
      .map((o: any, i: number) => ({ id: String(o.id ?? i + 1), label: String(o.label).slice(0, 80) }));
    if (!options.length) return null;
    return { question: parsed.question.slice(0, 300), options };
  } catch {
    return null;
  }
}

// Strip the decision fence from a reply so the bubble shows prose and the
// options render as buttons instead of raw JSON.
export function stripDecisionBlock(content: string): string {
  return content.replace(/```decision\s*\n[\s\S]*?```/g, '').trim();
}

export interface TerminalApproval {
  id: string;
  machine_id: string;
  session_name: string;
  slug: string | null;
  project_id: string | null;
  project_name?: string | null;
  project_icon?: string | null;
  question: string;
  options_json: string;
  status: 'pending' | 'answer_pending';
  answer?: string | null;
  answer_label?: string | null;
  detected_at: string;
}

export function approvalOptions(a: TerminalApproval): DecisionOption[] {
  try {
    const parsed = JSON.parse(a.options_json || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((o: any) => o && (o.n != null) && typeof o.label === 'string')
      .map((o: any) => ({ id: String(o.n), label: String(o.label) }));
  } catch {
    return [];
  }
}

// Poll pending fleet approvals while the surface is mounted. The API only
// returns rows re-reported in the last 10 minutes, so answered/cleared
// dialogs drop out on their own.
export function useTerminalApprovals(intervalMs = 5000) {
  const [approvals, setApprovals] = useState<TerminalApproval[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const rows = await api.getTerminalApprovals();
      setApprovals(Array.isArray(rows) ? rows as TerminalApproval[] : []);
    } catch { /* keep prior list on transient failures */ }
  }, []);

  useEffect(() => {
    refresh();
    timer.current = setInterval(refresh, intervalMs);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [refresh, intervalMs]);

  const answer = useCallback(async (id: string, option: DecisionOption) => {
    await api.answerTerminalApproval(id, option.id, option.label);
    setApprovals(prev => prev.map(a =>
      a.id === id ? { ...a, status: 'answer_pending' as const, answer: option.id, answer_label: option.label } : a
    ));
  }, []);

  return { approvals, answer, refresh };
}
