import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useGtmPlan, useGenerateGtmPlan, useRetryGtmPlan, useDeleteGtmPlan, useUpdateTask } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-gray-400',
};

const SECTION_ICONS: Record<string, string> = {
  positioning: '🎯',
  channels: '📣',
  pricing: '💰',
  first_10_customers: '🤝',
  risks: '⚠️',
};

// Launch view of the Plan tab: a board-generated go-to-market plan (narrative
// sections + a launch checklist materialised as real tasks on the FocusBoard).
export function LaunchPlanView({ project }: { project: any }) {
  const qc = useQueryClient();
  const { data, isLoading } = useGtmPlan(project.id);
  const generate = useGenerateGtmPlan();
  const retry = useRetryGtmPlan(project.id);
  const remove = useDeleteGtmPlan(project.id);
  const updateTask = useUpdateTask();

  const plan = data?.plan;
  const inProgress = plan?.status === 'generating' || plan?.status === 'structuring';

  // When generation finishes, pull in the freshly created launch tasks.
  const wasInProgress = useRef(false);
  useEffect(() => {
    if (wasInProgress.current && !inProgress) {
      qc.invalidateQueries({ queryKey: ['tasks', project.id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
    wasInProgress.current = inProgress;
  }, [inProgress, project.id, qc]);

  const [confirmRegen, setConfirmRegen] = useState(false);

  if (isLoading) return <div className="text-sm text-gray-500 py-8 text-center">Loading launch plan…</div>;

  const showNudge = project.status === 'launched' || (project.status === 'building' && project.last_readme_generated_at);
  const weakContext = !project.objective && !project.last_readme_generated_at;

  const startGeneration = () => generate.mutate(project.id);

  const regenerate = async () => {
    if (plan) await remove.mutateAsync({ planId: plan.id, deleteTasks: true });
    setConfirmRegen(false);
    generate.mutate(project.id);
  };

  // ── Empty state ──
  if (!data?.exists) {
    return (
      <div className="space-y-3">
        {showNudge && (
          <div className="rounded-lg border border-amber-700/50 bg-amber-950/30 px-4 py-3 text-sm text-amber-300">
            🚀 This project is {project.status === 'launched' ? 'launched' : 'built'} but has no go-to-market plan.
          </div>
        )}
        <div className="rounded-lg border border-gray-800 bg-gray-900/50 p-6 text-center">
          <div className="text-3xl mb-3">🧭</div>
          <h3 className="text-sm font-medium text-gray-200 mb-2">No launch plan yet</h3>
          <p className="text-sm text-gray-400 max-w-lg mx-auto mb-4">
            The Board (growth, monetisation and risk advisors) will draft positioning, channels,
            pricing and a first-customers plan from your README and project goals — and turn the
            launch checklist into real tasks on your Focus Board.
          </p>
          <button
            onClick={startGeneration}
            disabled={generate.isPending || weakContext}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium text-white"
          >
            {generate.isPending ? 'Queuing…' : 'Generate launch plan'}
          </button>
          {weakContext && (
            <p className="text-xs text-gray-500 mt-3">
              Add an objective or generate a README first — the board needs context to advise on.
            </p>
          )}
          {generate.isError && (
            <p className="text-xs text-red-400 mt-3">{(generate.error as any)?.message || 'Failed to start generation'}</p>
          )}
        </div>
      </div>
    );
  }

  // ── Generating / structuring ──
  if (inProgress) {
    const board = data.board;
    return (
      <div className="rounded-lg border border-gray-800 bg-gray-900/50 p-6 text-center">
        <div className="animate-pulse text-3xl mb-3">🏛️</div>
        {plan.status === 'generating' ? (
          <>
            <h3 className="text-sm font-medium text-gray-200 mb-1">Board is deliberating…</h3>
            {board && (
              <p className="text-sm text-gray-400">
                {board.responses_done}/{board.responses_total} advisors responded
                {board.agents?.length > 0 && <span className="block mt-1 text-xs text-gray-500">{board.agents.join(' · ')}</span>}
              </p>
            )}
          </>
        ) : (
          <h3 className="text-sm font-medium text-gray-200 mb-1">Synthesizing into a structured plan…</h3>
        )}
        <Link to="/board" className="inline-block mt-3 text-xs text-indigo-400 hover:text-indigo-300">
          View board discussion →
        </Link>
      </div>
    );
  }

  // ── Error ──
  if (plan.status === 'error') {
    return (
      <div className="rounded-lg border border-red-800/60 bg-red-950/30 p-5">
        <h3 className="text-sm font-medium text-red-300 mb-1">Launch plan generation failed</h3>
        <p className="text-sm text-red-400/80 mb-4">{plan.error || 'Unknown error'}</p>
        <div className="flex gap-2">
          <button
            onClick={() => retry.mutate(plan.id)}
            disabled={retry.isPending}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-sm text-gray-200"
          >
            {retry.isPending ? 'Retrying…' : 'Retry synthesis'}
          </button>
          <button
            onClick={regenerate}
            disabled={remove.isPending || generate.isPending}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm text-white"
          >
            Regenerate from scratch
          </button>
        </div>
      </div>
    );
  }

  // ── Ready ──
  const tasks: any[] = data.tasks || [];
  const doneCount = tasks.filter((t) => t.status === 'done').length;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-gray-800 bg-gray-900/50 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-100">🚀 {plan.title || 'Launch plan'}</h3>
            {plan.summary && <p className="text-sm text-gray-400 mt-1">{plan.summary}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link to="/board" className="text-xs text-indigo-400 hover:text-indigo-300">Board discussion</Link>
            {confirmRegen ? (
              <span className="flex items-center gap-1.5 text-xs">
                <button onClick={regenerate} className="text-red-400 hover:text-red-300">Confirm</button>
                <button onClick={() => setConfirmRegen(false)} className="text-gray-500 hover:text-gray-300">Cancel</button>
              </span>
            ) : (
              <button onClick={() => setConfirmRegen(true)} className="text-xs text-gray-500 hover:text-gray-300">
                Regenerate
              </button>
            )}
          </div>
        </div>
      </div>

      {(plan.sections || []).map((s: any, i: number) => (
        <div key={s.key || i} className="rounded-lg border border-gray-800 bg-gray-900/50 p-4">
          <h4 className="text-sm font-medium text-gray-200 mb-2">
            {SECTION_ICONS[s.key] || '📌'} {s.title}
          </h4>
          <MarkdownPreview content={s.content_md || ''} className="text-sm text-gray-300" />
        </div>
      ))}

      <div className="rounded-lg border border-gray-800 bg-gray-900/50 p-4">
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-sm font-medium text-gray-200">✅ Launch checklist</h4>
          <span className="text-xs text-gray-500">{doneCount}/{tasks.length} done</span>
        </div>
        {tasks.length === 0 ? (
          <p className="text-sm text-gray-500">No checklist tasks (they may have been deleted).</p>
        ) : (
          <ul className="space-y-1.5">
            {tasks.map((t) => (
              <li key={t.id} className="flex items-start gap-2.5 group">
                <input
                  type="checkbox"
                  checked={t.status === 'done'}
                  onChange={() => updateTask.mutate({ id: t.id, status: t.status === 'done' ? 'todo' : 'done' })}
                  className="mt-0.5 h-4 w-4 rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500/50 cursor-pointer"
                />
                <div className="min-w-0">
                  <span className={`text-sm ${t.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-200'}`}>
                    <span className={`text-[10px] uppercase mr-1.5 ${PRIORITY_COLORS[t.priority] || 'text-gray-500'}`}>{t.priority}</span>
                    {t.title}
                  </span>
                  {t.description && t.status !== 'done' && (
                    <p className="text-xs text-gray-500 mt-0.5">{t.description}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-gray-600 mt-3">These are real tasks (milestone: launch) — they also appear on your Focus Board.</p>
      </div>
    </div>
  );
}
