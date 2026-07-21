// CEO Actionables hub — every followup any agent produced, in one place to
// review / edit / approve / dismiss. Composes existing decision surfaces
// (recompose, don't rewrite — docs/MODES.md): the Developer "Decide now"
// queue (terminal approvals + board questions + prompt approvals), board
// meeting actionables across ALL meetings, and open Improvement Book
// findings from the doctor. Aggregate-flagged: everything here is a
// decision or a jump, never an embedded operational surface.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { ApprovalQueue } from '../Developer/ApprovalQueue';
import { ActionableCard } from '../Board/MeetingsTab';
import { useBoardActionables } from '../../hooks/useBoardMeetings';
import {
  BookEntry, useImprovementBook, usePromoteBookEntry, useUpdateBookEntry,
} from '../../hooks/useImprovementBook';

const SEVERITY_BADGES: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-400',
  high: 'bg-orange-500/20 text-orange-400',
  medium: 'bg-amber-500/20 text-amber-400',
  low: 'bg-gray-700 text-gray-400',
  info: 'bg-gray-800 text-gray-500',
};

function SectionHeader({ title, count, hint }: { title: string; count: number; hint: string }) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">{title}</h2>
        <p className="text-[11px] text-gray-500">{hint}</p>
      </div>
      <span className={`text-[11px] font-medium rounded-full px-2.5 py-0.5 border ${
        count > 0 ? 'text-amber-300 bg-amber-500/10 border-amber-500/30' : 'text-gray-500 bg-gray-800/60 border-gray-700/50'
      }`}>
        {count} open
      </span>
    </div>
  );
}

// One open doctor finding — acknowledge/dismiss it, or promote it into a task.
function BookEntryCard({ entry, chapterTitle }: { entry: BookEntry; chapterTitle: string }) {
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => api.getProjects() });
  const update = useUpdateBookEntry();
  const promote = usePromoteBookEntry();
  const [projectId, setProjectId] = useState(entry.project_id || '');
  const busy = update.isPending || promote.isPending;

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-white">{entry.title}</h4>
          <p className="text-[10px] text-gray-600 mt-0.5">
            🩺 {chapterTitle} · seen {entry.occurrences}× · last {entry.last_seen_at?.slice(0, 10)}
          </p>
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${SEVERITY_BADGES[entry.severity] || SEVERITY_BADGES.info}`}>
          {entry.severity}
        </span>
      </div>
      <p className="text-xs text-gray-400 whitespace-pre-wrap max-h-24 overflow-y-auto">{entry.body_md}</p>
      {entry.recommendation_md && (
        <p className="text-xs text-indigo-300/80 whitespace-pre-wrap max-h-20 overflow-y-auto">
          💡 {entry.recommendation_md}
        </p>
      )}
      <div className="flex items-center gap-2 flex-wrap pt-1">
        <select
          value={projectId}
          onChange={e => setProjectId(e.target.value)}
          className="bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white max-w-[180px]"
        >
          <option value="">Select project…</option>
          {(projects as any[]).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="flex-1" />
        <button
          onClick={() => update.mutate({ id: entry.id, data: { status: 'dismissed' } })}
          disabled={busy}
          className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg"
        >
          Dismiss
        </button>
        <button
          onClick={() => update.mutate({ id: entry.id, data: { status: 'acknowledged' } })}
          disabled={busy}
          title="Keep it, no action yet — moves it out of the open list"
          className="px-3 py-1.5 text-xs text-gray-300 hover:text-white border border-gray-600 rounded-lg"
        >
          Acknowledge
        </button>
        <button
          onClick={() => promote.mutate({ id: entry.id, project_id: projectId })}
          disabled={busy || !projectId}
          title={projectId ? 'Create a task from this finding' : 'Select a project first'}
          className="px-4 py-1.5 border border-blue-500/50 text-blue-400 hover:bg-blue-500/10 disabled:opacity-40 text-xs font-medium rounded-lg"
        >
          {promote.isPending ? 'Creating task…' : 'Approve → task'}
        </button>
      </div>
      {(update.isError || promote.isError) && (
        <p className="text-[11px] text-red-400">{((update.error || promote.error) as Error)?.message}</p>
      )}
    </div>
  );
}

export function ActionablesHub() {
  const { data: proposed = [], isLoading: actionablesLoading } = useBoardActionables('proposed');
  const { data: book, isLoading: bookLoading } = useImprovementBook('open');
  const [showSettled, setShowSettled] = useState(false);
  const { data: settled = [] } = useBoardActionables('all');

  const openEntries = (book?.chapters || []).flatMap(ch =>
    ch.entries.map(e => ({ entry: e, chapterTitle: ch.title }))
  );
  const recentlySettled = settled.filter(a => a.status !== 'proposed').slice(0, 20);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-8">
      <div>
        <h1 className="text-xl font-bold text-white">Actionables</h1>
        <p className="text-[12px] text-gray-500 mt-1">
          Everything the agents are waiting on you for — live decisions, board followups, and
          platform findings. Review, edit, approve into tasks, execute, or dismiss.
        </p>
      </div>

      {/* Live decisions — terminal approvals, board agent questions, prompt approvals */}
      <ApprovalQueue />

      {/* Board meeting actionables, across all meetings */}
      <section className="space-y-3">
        <SectionHeader
          title="🏛 Board actionables"
          count={proposed.length}
          hint="From board meetings — edit, then approve to a task or execute now"
        />
        {actionablesLoading && <p className="text-xs text-gray-500 animate-pulse">Loading…</p>}
        {!actionablesLoading && proposed.length === 0 && (
          <p className="text-[12px] text-gray-600 border border-gray-800 rounded-lg px-4 py-5 text-center">
            🟢 No board actionables awaiting you.
          </p>
        )}
        {proposed.map(a => <ActionableCard key={a.id} actionable={a} />)}
        {recentlySettled.length > 0 && (
          <div>
            <button
              onClick={() => setShowSettled(v => !v)}
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              {showSettled ? '▾ Hide recently settled' : `▸ Recently settled (${recentlySettled.length})`}
            </button>
            {showSettled && (
              <div className="space-y-3 mt-3">
                {recentlySettled.map(a => <ActionableCard key={a.id} actionable={a} />)}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Open doctor findings */}
      <section className="space-y-3">
        <SectionHeader
          title="🩺 Improvement Book"
          count={openEntries.length}
          hint="Open findings from the doctor's platform health checks"
        />
        {bookLoading && <p className="text-xs text-gray-500 animate-pulse">Loading…</p>}
        {!bookLoading && openEntries.length === 0 && (
          <p className="text-[12px] text-gray-600 border border-gray-800 rounded-lg px-4 py-5 text-center">
            🟢 No open findings.
          </p>
        )}
        {openEntries.map(({ entry, chapterTitle }) => (
          <BookEntryCard key={entry.id} entry={entry} chapterTitle={chapterTitle} />
        ))}
      </section>
    </div>
  );
}
