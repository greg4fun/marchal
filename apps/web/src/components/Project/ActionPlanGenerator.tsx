import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGeneratePlanFromCode,
  usePlanGenStatus,
  useTasks,
} from '../../hooks/useProjects';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

// Generate an action plan = an ordered chain of small single-run prompts. The
// prompt-agent reads the live repo, turns the selected tasks into prompts, folds
// in the project's existing queue prompts, dedupes, and orders them. Selected
// tasks are consumed (marked done). Existing/completed steps are preserved on
// regenerate.
export function ActionPlanGenerator({ project }: { project: any }) {
  const { data: tasks = [] } = useTasks(project.id);
  const openTasks = (tasks as any[]).filter((t: any) => t.status !== 'done');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const generate = useGeneratePlanFromCode();
  const { data: genStatus } = usePlanGenStatus(project.id);
  const qc = useQueryClient();

  const inProgress = !!genStatus?.in_progress || generate.isPending;

  // Pull in the freshly generated plan when the agent finishes.
  const wasInProgress = useRef(false);
  useEffect(() => {
    if (wasInProgress.current && !genStatus?.in_progress) {
      qc.invalidateQueries({ queryKey: ['action-plans', project.id] });
      qc.invalidateQueries({ queryKey: ['action-plan'] });
      qc.invalidateQueries({ queryKey: ['command-prompts', project.id] });
      qc.invalidateQueries({ queryKey: ['tasks', project.id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
    wasInProgress.current = !!genStatus?.in_progress;
  }, [genStatus?.in_progress, project.id, qc]);

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function handleGenerate() {
    try {
      await generate.mutateAsync({ projectId: project.id, task_ids: Array.from(selected) });
      qc.invalidateQueries({ queryKey: ['plan-gen-status', project.id] });
      setSelected(new Set());
    } catch (err: any) {
      alert(err.message);
    }
  }

  return (
    <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-6 space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-white">Generate Plan from project code (agent)</h3>
        <p className="text-sm text-gray-400 mt-1">
          The prompt-agent reads the live repo, turns the selected tasks into <span className="text-gray-200">small single-run prompts</span>,
          folds in the prompts already in this project's queue, removes duplicates, and orders them into a runnable plan.
          Selected tasks are marked done. Completed/existing steps are preserved when you regenerate.
        </p>
      </div>

      {/* Task selection */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm text-gray-300">Tasks to include ({selected.size}/{openTasks.length})</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setSelected(new Set(openTasks.map((t: any) => t.id)))}
              className="text-xs text-indigo-400 hover:text-indigo-300">Select all</button>
            <button type="button" onClick={() => setSelected(new Set())}
              className="text-xs text-gray-500 hover:text-gray-300">Clear</button>
          </div>
        </div>
        <div className="max-h-56 overflow-y-auto space-y-1 rounded-lg border border-gray-800 p-2">
          {openTasks.length === 0 && (
            <p className="text-xs text-gray-600 py-2 px-1">No open tasks. You can still generate — the agent will re-sequence the project's existing prompts.</p>
          )}
          {openTasks.map((t: any) => (
            <label key={t.id} className="flex items-start gap-2 cursor-pointer group px-1 py-1 rounded hover:bg-gray-800/50">
              <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)}
                className="mt-0.5 w-4 h-4 rounded bg-gray-800 border-gray-600 text-indigo-500 focus:ring-indigo-500" />
              <span className="text-sm text-gray-300 group-hover:text-white">
                <span className={`text-[10px] uppercase mr-1.5 ${PRIORITY_COLORS[t.priority] || 'text-gray-500'}`}>{t.priority}</span>
                {t.title}
              </span>
            </label>
          ))}
        </div>
      </div>

      <button
        onClick={handleGenerate}
        disabled={inProgress}
        className="w-full px-4 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {inProgress ? (
          <>
            <span className="animate-spin">&#9696;</span>
            Agent generating plan…
          </>
        ) : (
          'Generate Plan (agent)'
        )}
      </button>
      {inProgress && (
        <p className="text-xs text-gray-500 text-center">
          The prompt-agent is exploring the repo — this can take a few minutes. The plan appears below when it's done.
        </p>
      )}
      {genStatus?.error && !inProgress && (
        <p className="text-xs text-red-400 text-center">Last run failed: {genStatus.error}</p>
      )}
      <p className="text-[11px] text-gray-600 text-center">Requires an online prompt-agent machine with this project checked out.</p>
    </div>
  );
}
