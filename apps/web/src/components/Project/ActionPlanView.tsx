import { useState } from 'react';
import {
  useActionPlans, useActionPlan, useUpdateTask, useDeleteActionPlan, useDeleteActionPlanPhase,
  useRunActionPlan, useStopActionPlan,
} from '../../hooks/useProjects';
import { ActionPlanGenerator } from './ActionPlanGenerator';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-300 border-red-500/30',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  medium: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30',
  low: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  someday: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
};

const ENERGY_LABELS: Record<string, string> = { low: 'Low Energy', medium: 'Med Energy', high: 'High Energy' };

// Status of a prompt "phase point" in the plan chain.
const PROMPT_STATUS: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Done', cls: 'bg-green-500/20 text-green-300 border-green-500/30' },
  executing: { label: 'Running', cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30 animate-pulse' },
  approved: { label: 'Queued', cls: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  under_review: { label: 'To review', cls: 'bg-gray-600/30 text-gray-300 border-gray-600/40' },
  draft: { label: 'Draft', cls: 'bg-gray-600/30 text-gray-400 border-gray-600/40' },
  failed: { label: 'Failed', cls: 'bg-red-500/20 text-red-300 border-red-500/30' },
};

export function ActionPlanView({ project }: { project: any }) {
  const { data: plans, isLoading } = useActionPlans(project.id);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const deletePlan = useDeleteActionPlan();

  if (isLoading) return <div className="text-gray-500 py-8 text-center">Loading...</div>;

  async function handleDeletePlan(e: React.MouseEvent, planId: string, title: string) {
    e.stopPropagation();
    if (!confirm(`Delete action plan "${title}"? Prompts will be unlinked but not deleted.`)) return;
    await deletePlan.mutateAsync(planId);
    if (selectedPlanId === planId) setSelectedPlanId(null);
  }

  return (
    <div className="space-y-6">
      <ActionPlanGenerator project={project} />

      {plans && plans.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-white">Action Plans</h3>
          {plans.map((plan: any) => (
            <div
              key={plan.id}
              onClick={() => setSelectedPlanId(selectedPlanId === plan.id ? null : plan.id)}
              className={`w-full text-left bg-gray-900/50 border rounded-lg p-4 transition-colors cursor-pointer ${
                selectedPlanId === plan.id ? 'border-indigo-500' : 'border-gray-800 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="text-white font-medium">{plan.title}</h4>
                    {plan.is_running === 1 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 animate-pulse">RUNNING</span>
                    )}
                  </div>
                  {plan.summary && <p className="text-sm text-gray-400 mt-1">{plan.summary}</p>}
                </div>
                <div className="flex items-center gap-3 flex-shrink-0 ml-4">
                  <span className="text-xs text-gray-500">{new Date(plan.created_at).toLocaleDateString()}</span>
                  <button
                    onClick={(e) => handleDeletePlan(e, plan.id, plan.title)}
                    disabled={deletePlan.isPending}
                    className="text-xs text-gray-600 hover:text-red-400 transition-colors px-1.5 py-0.5 rounded hover:bg-red-500/10"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedPlanId && <PlanDetail planId={selectedPlanId} />}
    </div>
  );
}

function PlanDetail({ planId }: { planId: string }) {
  const { data: plan, isLoading } = useActionPlan(planId);
  const updateTask = useUpdateTask();
  const deletePhase = useDeleteActionPlanPhase();
  const runPlan = useRunActionPlan();
  const stopPlan = useStopActionPlan();

  if (isLoading) return <div className="text-gray-500 py-4 text-center">Loading plan...</div>;
  if (!plan) return null;

  const prompts = (plan.prompts || []) as any[];

  // New model: the plan is an ordered chain of single-run prompts.
  if (prompts.length > 0) {
    const done = prompts.filter((p) => p.status === 'completed').length;
    const progress = prompts.length ? (done / prompts.length) * 100 : 0;
    const running = plan.is_running === 1;

    return (
      <div className="bg-gray-900/50 border border-gray-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-gray-800">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="text-white font-medium">{plan.title}</h4>
              <p className="text-xs text-gray-500 mt-0.5">{done}/{prompts.length} prompts complete · runs one after another</p>
            </div>
            {running ? (
              <button onClick={() => stopPlan.mutate(planId)} disabled={stopPlan.isPending}
                className="px-3 py-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white text-sm font-medium disabled:opacity-50">
                ■ Stop Plan
              </button>
            ) : (
              <button onClick={() => runPlan.mutate(planId)} disabled={runPlan.isPending || done === prompts.length}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50">
                {runPlan.isPending ? 'Starting…' : done === prompts.length ? 'All done' : '▶ Run Plan'}
              </button>
            )}
          </div>
          <div className="mt-3 h-1.5 bg-gray-800 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500 rounded-full transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>

        <div className="divide-y divide-gray-800/50">
          {prompts.map((p, i) => {
            const st = PROMPT_STATUS[p.status] || PROMPT_STATUS.under_review;
            return (
              <div key={p.id} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-800/30 transition-colors">
                <span className="mt-0.5 text-xs font-mono text-gray-500 bg-gray-800 px-2 py-0.5 rounded flex-shrink-0">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <span className={`text-sm ${p.status === 'completed' ? 'text-gray-500' : 'text-gray-200'}`}>{p.title}</span>
                </div>
                <span className={`text-[10px] px-1.5 py-0.5 rounded border flex-shrink-0 ${st.cls}`}>{st.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Legacy model: phases → tasks (older plans generated before the prompt-chain).
  async function toggleTask(task: any) {
    await updateTask.mutateAsync({ id: task.id, status: task.status === 'done' ? 'todo' : 'done' });
  }
  async function handleDeletePhase(phaseId: string, title: string) {
    if (!confirm(`Delete phase "${title}"? Tasks will be unlinked but not deleted.`)) return;
    await deletePhase.mutateAsync(phaseId);
  }

  return (
    <div className="space-y-6">
      {plan.phases?.map((phase: any) => {
        const doneTasks = phase.tasks?.filter((t: any) => t.status === 'done').length || 0;
        const totalTasks = phase.tasks?.length || 0;
        const progress = totalTasks > 0 ? (doneTasks / totalTasks) * 100 : 0;
        return (
          <div key={phase.id} className="bg-gray-900/50 border border-gray-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-gray-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-gray-500 bg-gray-800 px-2 py-1 rounded">Phase {phase.phase_number}</span>
                  <h4 className="text-white font-medium">{phase.title}</h4>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-500">{doneTasks}/{totalTasks}</span>
                  <button onClick={() => handleDeletePhase(phase.id, phase.title)} disabled={deletePhase.isPending}
                    className="text-xs text-gray-600 hover:text-red-400 transition-colors px-1.5 py-0.5 rounded hover:bg-red-500/10">Remove</button>
                </div>
              </div>
              {phase.description && <p className="text-sm text-gray-400 mt-2 ml-[72px]">{phase.description}</p>}
              <div className="mt-2 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-indigo-500 rounded-full transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
            <div className="divide-y divide-gray-800/50">
              {phase.tasks?.map((task: any) => (
                <div key={task.id} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-800/30 transition-colors">
                  <button onClick={() => toggleTask(task)}
                    className={`mt-0.5 w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center transition-colors ${
                      task.status === 'done' ? 'bg-green-500/20 border-green-500 text-green-400' : 'border-gray-600 hover:border-gray-400'
                    }`}>
                    {task.status === 'done' && (
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm ${task.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-200'}`}>{task.title}</span>
                      {task.is_next_action === 1 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">NEXT</span>
                      )}
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${PRIORITY_COLORS[task.priority] || PRIORITY_COLORS.medium}`}>{task.priority}</span>
                      {task.energy_required && task.energy_required !== 'medium' && (
                        <span className="text-[10px] text-gray-500">{ENERGY_LABELS[task.energy_required]}</span>
                      )}
                      {task.milestone && <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">{task.milestone}</span>}
                    </div>
                    {task.description && <p className="text-xs text-gray-500 mt-1">{task.description}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
