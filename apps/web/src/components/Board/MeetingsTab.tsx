import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import {
  BoardMeeting, MeetingActionable,
  useApproveActionable, useApproveActionableAsTask, useBoardMeeting, useBoardMeetings, useConveneBoardMeeting, useDismissActionable,
} from '../../hooks/useBoardMeetings';

const STATUS_BADGES: Record<BoardMeeting['status'], string> = {
  preparing: 'bg-amber-500/20 text-amber-400',
  in_session: 'bg-blue-500/20 text-blue-400',
  consolidating: 'bg-purple-500/20 text-purple-400',
  complete: 'bg-green-500/20 text-green-400',
  error: 'bg-red-500/20 text-red-400',
};

function parseDbDate(s: string): Date {
  return new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
}

// Exported for the CEO Actionables hub, which renders the same card
// cross-meeting (rows carry meeting_title there).
export function ActionableCard({ actionable }: { actionable: MeetingActionable }) {
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => api.getProjects() });
  const approve = useApproveActionable();
  const approveAsTask = useApproveActionableAsTask();
  const dismiss = useDismissActionable();
  const [text, setText] = useState(actionable.final_text || actionable.body_md);
  const [target, setTarget] = useState<'chairman' | 'project'>(actionable.suggested_target);
  const [projectId, setProjectId] = useState(actionable.project_id || '');
  const settled = actionable.status !== 'proposed';

  return (
    <div className={`bg-gray-900 border rounded-lg p-4 space-y-3 ${settled ? 'border-gray-800 opacity-80' : 'border-indigo-500/30'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-white">{actionable.title}</h4>
          {actionable.meeting_title && (
            <p className="text-[10px] text-gray-600 mt-0.5">🏛 {actionable.meeting_title}</p>
          )}
          {actionable.rationale && <p className="text-xs text-gray-500 mt-0.5">{actionable.rationale}</p>}
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${
          actionable.status === 'executed' ? 'bg-green-500/20 text-green-400'
          : actionable.status === 'dismissed' ? 'bg-gray-700 text-gray-400'
          : actionable.status === 'approved' ? 'bg-blue-500/20 text-blue-400'
          : 'bg-amber-500/20 text-amber-400'
        }`}>{actionable.status}</span>
      </div>

      {settled ? (
        <div className="text-xs text-gray-400 whitespace-pre-wrap bg-gray-950/50 border border-gray-800 rounded p-2 max-h-40 overflow-y-auto">
          {actionable.final_text || actionable.body_md}
        </div>
      ) : (
        <>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={target}
              onChange={e => setTarget(e.target.value as 'chairman' | 'project')}
              title="Destination for Approve & execute (Approve → task always uses the selected project)"
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white"
            >
              <option value="chairman">→ Chairman (chat)</option>
              <option value="project">→ Project (fleet run)</option>
            </select>
            {/* Project select — Execute needs it for the project target; the
                Approve→task path always needs it (tasks live in a project). */}
            <select
              value={projectId}
              onChange={e => setProjectId(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white max-w-[200px]"
            >
              <option value="">Select project…</option>
              {(projects as any[]).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="flex-1" />
            <button
              onClick={() => dismiss.mutate(actionable.id)}
              disabled={dismiss.isPending}
              className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg"
            >
              Dismiss
            </button>
            <button
              onClick={() => approveAsTask.mutate({ id: actionable.id, data: { final_text: text, project_id: projectId } })}
              disabled={approveAsTask.isPending || approve.isPending || !text.trim() || !projectId}
              title={projectId ? 'Create a task from this content — nothing runs until you execute the task yourself' : 'Select a project first — tasks live in a project'}
              className="px-4 py-1.5 border border-blue-500/50 text-blue-400 hover:bg-blue-500/10 disabled:opacity-40 text-xs font-medium rounded-lg"
            >
              {approveAsTask.isPending ? 'Creating task…' : 'Approve → task'}
            </button>
            <button
              onClick={() => approve.mutate({ id: actionable.id, data: { final_text: text, target, project_id: target === 'project' ? projectId : null } })}
              disabled={approve.isPending || approveAsTask.isPending || !text.trim() || (target === 'project' && !projectId)}
              title={target === 'chairman' ? 'Post to chairman chat now (lp-boardd picks it up)' : 'Queue a fleet run on the selected project now'}
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium rounded-lg"
            >
              {approve.isPending ? 'Executing…' : 'Approve & execute'}
            </button>
          </div>
          {approve.isError && <p className="text-[11px] text-red-400">{(approve.error as Error)?.message}</p>}
          {approveAsTask.isError && <p className="text-[11px] text-red-400">{(approveAsTask.error as Error)?.message}</p>}
        </>
      )}
      {actionable.status === 'executed' && (
        <p className="text-[10px] text-gray-500">
          Executed → {actionable.final_target === 'chairman' ? 'Chairman chat' : 'fleet queue'} · ref {actionable.executed_ref}
        </p>
      )}
      {actionable.status === 'approved' && actionable.final_target === 'task' && (
        <p className="text-[10px] text-gray-500">
          Approved → task in {(projects as any[]).find((p: any) => p.id === actionable.final_project_id)?.name || 'project'} · ref {actionable.executed_ref}
        </p>
      )}
    </div>
  );
}

export function MeetingsTab({ initialMeetingId }: { initialMeetingId: string | null }) {
  const { data: meetings = [], isLoading } = useBoardMeetings();
  const convene = useConveneBoardMeeting();
  const [selectedId, setSelectedId] = useState<string | null>(initialMeetingId);
  const { data: meeting } = useBoardMeeting(selectedId);
  const [showAgenda, setShowAgenda] = useState(false);

  // Auto-select the newest meeting when nothing is selected yet.
  useEffect(() => {
    if (!selectedId && meetings.length > 0) setSelectedId(meetings[0].id);
  }, [meetings, selectedId]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
      {/* Meeting list */}
      <div className="space-y-2">
        <button
          onClick={() => convene.mutate()}
          disabled={convene.isPending || meetings.some(m => ['preparing', 'in_session', 'consolidating'].includes(m.status))}
          className="w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm font-medium rounded-lg"
          title="Convene an ad-hoc board meeting now (the weekly one runs Mondays 08:00)"
        >
          {convene.isPending ? 'Convening…' : '🏛 Convene meeting now'}
        </button>
        {isLoading && <p className="text-xs text-gray-500 py-4 text-center">Loading…</p>}
        {!isLoading && meetings.length === 0 && (
          <p className="text-xs text-gray-500 py-4 text-center">No meetings yet. The weekly meeting runs Mondays 08:00, or convene one now.</p>
        )}
        {meetings.map(m => (
          <button
            key={m.id}
            onClick={() => setSelectedId(m.id)}
            className={`w-full text-left bg-gray-900 border rounded-lg p-3 transition-colors ${
              selectedId === m.id ? 'border-indigo-500' : 'border-gray-800 hover:border-gray-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-white truncate">{m.title}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_BADGES[m.status]}`}>{m.status.replace('_', ' ')}</span>
            </div>
            <div className="text-[10px] text-gray-500 mt-1">
              {parseDbDate(m.created_at).toLocaleDateString()} · {m.actionable_count ?? 0} actionables
              {(m.proposed_count ?? 0) > 0 && <span className="text-amber-400"> · {m.proposed_count} awaiting you</span>}
            </div>
          </button>
        ))}
      </div>

      {/* Meeting detail */}
      <div className="space-y-4 min-w-0">
        {!meeting && <p className="text-sm text-gray-500 py-12 text-center">Select a meeting.</p>}
        {meeting && (
          <>
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white">{meeting.title}</h3>
                <span className={`text-[10px] px-2 py-0.5 rounded-full ${STATUS_BADGES[meeting.status]}`}>{meeting.status.replace('_', ' ')}</span>
              </div>
              {meeting.status === 'error' && <p className="text-xs text-red-400 mt-2">{meeting.error}</p>}
              {['preparing', 'in_session', 'consolidating'].includes(meeting.status) && (
                <p className="text-xs text-gray-400 mt-2 animate-pulse">
                  {meeting.status === 'preparing' ? 'Chairman is drafting the agenda…'
                    : meeting.status === 'in_session' ? 'Board members are debating the agenda…'
                    : 'Chairman is writing the minutes and actionables…'}
                </p>
              )}
              {meeting.agenda_md && (
                <div className="mt-3">
                  <button onClick={() => setShowAgenda(v => !v)} className="text-xs text-indigo-400 hover:text-indigo-300">
                    {showAgenda ? '▾ Hide agenda' : '▸ Show agenda'}
                  </button>
                  {showAgenda && (
                    <div className="mt-2 border border-gray-800 rounded-lg p-3 bg-gray-950/50 text-sm">
                      <MarkdownPreview content={meeting.agenda_md} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {meeting.report_md && (
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 text-sm">
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Meeting report</h4>
                <MarkdownPreview content={meeting.report_md} />
              </div>
            )}

            {(meeting.actionables?.length ?? 0) > 0 && (
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  Actionables — edit, then approve to a task or execute now
                </h4>
                {meeting.actionables!.map(a => <ActionableCard key={a.id} actionable={a} />)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
