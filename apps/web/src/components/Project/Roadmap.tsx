import { useState } from 'react';
import { useActionPlans, useActionPlan } from '../../hooks/useProjects';

const PHASE_STATUS_COLORS: Record<string, string> = {
  pending: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  in_progress: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
  completed: 'bg-green-500/20 text-green-300 border-green-500/30',
};

const TASK_STATUS_COLORS: Record<string, string> = {
  todo: 'border-gray-600',
  in_progress: 'border-indigo-500 bg-indigo-500/10',
  blocked: 'border-red-500 bg-red-500/10',
  done: 'border-green-500 bg-green-500/10',
};

export function Roadmap({ project }: { project: any }) {
  const { data: plans, isLoading } = useActionPlans(project.id);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const activePlanId = selectedPlanId || plans?.[0]?.id;

  if (isLoading) return <div className="text-gray-500 py-8 text-center">Loading...</div>;

  if (!plans?.length) {
    return (
      <div className="text-center py-16">
        <div className="text-4xl mb-3">&#128506;</div>
        <h3 className="text-lg text-gray-400 mb-2">No roadmap yet</h3>
        <p className="text-sm text-gray-500">Generate an action plan first to see your roadmap.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {plans.length > 1 && (
        <select
          value={activePlanId || ''}
          onChange={(e) => setSelectedPlanId(e.target.value)}
          className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-2 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {plans.map((p: any) => (
            <option key={p.id} value={p.id}>{p.title} ({new Date(p.created_at).toLocaleDateString()})</option>
          ))}
        </select>
      )}

      {activePlanId && <RoadmapTimeline planId={activePlanId} />}
    </div>
  );
}

const PROMPT_STATUS_COLORS: Record<string, string> = {
  completed: 'border-green-500 bg-green-500/10',
  executing: 'border-indigo-500 bg-indigo-500/10',
  approved: 'border-blue-500 bg-blue-500/10',
  under_review: 'border-gray-600',
  draft: 'border-gray-700',
  failed: 'border-red-500 bg-red-500/10',
};

function RoadmapTimeline({ planId }: { planId: string }) {
  const { data: plan, isLoading } = useActionPlan(planId);

  if (isLoading) return <div className="text-gray-500 py-4 text-center">Loading roadmap...</div>;

  // New model: ordered chain of single-run prompts → one card per prompt.
  const prompts = (plan?.prompts || []) as any[];
  if (prompts.length > 0) {
    return (
      <div className="overflow-x-auto pb-4">
        <div className="flex gap-4 min-w-max items-stretch">
          {prompts.map((p: any, idx: number) => (
            <div key={p.id} className="w-64 flex-shrink-0 flex items-center gap-4">
              <div className={`w-64 bg-gray-900 border rounded-lg p-4 ${PROMPT_STATUS_COLORS[p.status] || 'border-gray-800'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono text-gray-500">Step {idx + 1}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full border border-gray-700 text-gray-400">{(p.status || '').replace('_', ' ')}</span>
                </div>
                <h4 className={`font-medium text-sm ${p.status === 'completed' ? 'text-gray-500' : 'text-white'}`}>{p.title}</h4>
              </div>
              {idx < prompts.length - 1 && <div className="text-gray-700">→</div>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!plan?.phases?.length) return null;

  return (
    <div className="overflow-x-auto pb-4">
      <div className="flex gap-4 min-w-max">
        {plan.phases.map((phase: any, idx: number) => {
          const doneTasks = phase.tasks?.filter((t: any) => t.status === 'done').length || 0;
          const totalTasks = phase.tasks?.length || 0;
          const progress = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
          const phaseStatus = progress === 100 ? 'completed' : progress > 0 ? 'in_progress' : 'pending';

          return (
            <div key={phase.id} className="w-72 flex-shrink-0">
              {/* Phase header */}
              <div className="bg-gray-900 border border-gray-800 rounded-t-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono text-gray-500">Phase {phase.phase_number}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${PHASE_STATUS_COLORS[phaseStatus]}`}>
                    {phaseStatus.replace('_', ' ')}
                  </span>
                </div>
                <h4 className="text-white font-medium text-sm">{phase.title}</h4>
                {phase.description && (
                  <p className="text-xs text-gray-500 mt-1 line-clamp-2">{phase.description}</p>
                )}
                <div className="mt-3 flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${progress === 100 ? 'bg-green-500' : 'bg-indigo-500'}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <span className="text-xs text-gray-500">{progress}%</span>
                </div>
              </div>

              {/* Connector */}
              {idx < plan.phases.length - 1 && (
                <div className="absolute -right-4 top-1/2 w-4 h-0.5 bg-gray-700" />
              )}

              {/* Tasks list */}
              <div className="bg-gray-900/50 border border-t-0 border-gray-800 rounded-b-lg divide-y divide-gray-800/50 max-h-96 overflow-y-auto">
                {phase.tasks?.map((task: any) => (
                  <div
                    key={task.id}
                    className={`px-3 py-2.5 border-l-2 ${TASK_STATUS_COLORS[task.status] || TASK_STATUS_COLORS.todo}`}
                  >
                    <div className="flex items-start gap-2">
                      <span className={`text-xs flex-1 ${task.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-300'}`}>
                        {task.title}
                      </span>
                      {task.is_next_action === 1 && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-indigo-500/30 text-indigo-300 flex-shrink-0">
                          NEXT
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
