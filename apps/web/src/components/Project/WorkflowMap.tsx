import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useTasks, useCommandPrompts, useAgentRuns, useExecutionQueue } from '../../hooks/useProjects';

// Live "task -> prompt -> execute -> deploy" flow map. Mirrors the mobile
// WorkflowFlow component. Derives the active stage from real task/prompt/queue/
// run state and pulses whichever stage is the live edge of the pipeline.

const ACTIVE_QUEUE = (e: any) => !['done', 'error', 'cancelled'].includes(e.status);
const RUNNING_QUEUE = (e: any) => ['running', 'executing', 'in_progress', 'claimed'].includes(e.status);

function Icon({ name, className }: { name: string; className?: string }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className: className || 'w-5 h-5' };
  switch (name) {
    case 'tasks': return (<svg viewBox="0 0 24 24" {...common}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>);
    case 'prompt': return (<svg viewBox="0 0 24 24" {...common}><path d="m12 3 1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5 10.1 7.6z" /><path d="M19 15v4M17 17h4" /></svg>);
    case 'execute': return (<svg viewBox="0 0 24 24" {...common}><path d="M13 2 3 14h9l-1 8 10-12h-9z" /></svg>);
    case 'deploy': return (<svg viewBox="0 0 24 24" {...common}><path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2 0-2.8a2 2 0 0 0-3-.2zM12 15l-3-3a22 22 0 0 1 8-10c1.5 0 3 1.5 3 3a22 22 0 0 1-10 8zM9 12H4s.5-2.7 2-4c.8-.7 2-.7 2.8 0M12 15v5s2.7-.5 4-2c.7-.8.7-2 0-2.8" /></svg>);
    default: return null;
  }
}

export function WorkflowMap({ project }: { project: any }) {
  const projectId = project.id;
  const { data: tasks = [] } = useTasks(projectId);
  const { data: prompts = [] } = useCommandPrompts(projectId);
  const { data: runs = [] } = useAgentRuns({ project_id: projectId });
  const { data: queue = [] } = useExecutionQueue({ project_id: projectId });
  const { data: log = [] } = useQuery({
    queryKey: ['workflow-log', projectId],
    queryFn: () => api.getWorkflowLog(projectId),
    refetchInterval: 10000,
  });

  const tasksPending = tasks.filter((t: any) => t.status === 'todo' || t.status === 'in_progress').length;
  const promptsReview = prompts.filter((p: any) => p.status === 'under_review').length;
  const promptsApproved = prompts.filter((p: any) => p.status === 'approved').length;
  const queueActive = queue.filter(ACTIVE_QUEUE).length;
  const runsActive = runs.filter((r: any) => r.status === 'running').length;
  const execActive = runsActive + queue.filter(RUNNING_QUEUE).length;
  const deployAuto = !!project.wf_auto_deploy;
  const recentDeploy = (log as any[]).find((l) => /deploy/i.test(l.action || l.step || ''));

  const running = execActive > 0 || queueActive > 0;
  const fullyAuto = !!(project.wf_auto_task_to_prompt && project.wf_auto_approve_prompts && project.wf_auto_deploy);

  const stages = [
    { key: 'tasks', icon: 'tasks', label: 'Tasks', count: tasksPending, detail: tasksPending ? `${tasksPending} pending` : 'clear' },
    { key: 'prompt', icon: 'prompt', label: 'Prompt', count: promptsReview + promptsApproved, detail: promptsApproved ? `${promptsApproved} approved` : promptsReview ? `${promptsReview} in review` : 'none' },
    { key: 'execute', icon: 'execute', label: 'Execute', count: execActive || queueActive, detail: execActive ? `${execActive} running` : queueActive ? `${queueActive} queued` : 'idle' },
    { key: 'deploy', icon: 'deploy', label: 'Deploy', count: 0, detail: deployAuto ? 'auto' : 'manual' },
  ];

  let activeIdx = -1;
  if (execActive > 0 || queueActive > 0) activeIdx = 2;
  else if (promptsApproved > 0 || promptsReview > 0) activeIdx = 1;
  else if (tasksPending > 0) activeIdx = 0;
  if (recentDeploy && running) activeIdx = 3;

  const flags = [
    { on: !!project.wf_auto_task_to_prompt, label: 'Task→Prompt' },
    { on: !!project.wf_auto_merge_similar, label: 'Merge' },
    { on: !!project.wf_auto_approve_prompts, label: 'Auto-approve' },
    { on: !!project.wf_auto_deploy, label: 'Auto-deploy' },
  ];

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
      <div className="flex items-center justify-between mb-5">
        <h3 className="text-sm font-semibold text-white">Workflow Map</h3>
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
          running ? 'border-green-500/60 bg-green-500/10 text-green-400'
          : fullyAuto ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-400'
          : 'border-gray-700 bg-gray-800 text-gray-400'
        }`}>
          {running && <span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-green-400" /></span>}
          {running ? 'Running' : fullyAuto ? 'Automated · idle' : 'Manual'}
        </span>
      </div>

      {/* Flow graph */}
      <div className="flex items-start justify-between">
        {stages.map((st, i) => {
          const active = i === activeIdx;
          const past = activeIdx >= 0 && i < activeIdx;
          const hasWork = st.count > 0;
          const tone = active ? 'green' : past ? 'cyan' : hasWork ? 'amber' : 'gray';
          const nodeCls =
            tone === 'green' ? 'border-green-500 bg-green-500/10 text-green-400'
            : tone === 'cyan' ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-400'
            : tone === 'amber' ? 'border-amber-500 bg-amber-500/10 text-amber-400'
            : 'border-gray-700 bg-gray-800/50 text-gray-500';
          const badgeCls =
            tone === 'green' ? 'bg-green-500' : tone === 'cyan' ? 'bg-cyan-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-gray-600';
          const connFilled = past || (active && running);
          return (
            <div key={st.key} className="flex items-start flex-1 last:flex-none">
              <div className="flex flex-col items-center w-16 shrink-0">
                <div className="relative">
                  {active && <span className="absolute inset-0 rounded-full bg-green-500/30 animate-ping" />}
                  <div className={`relative w-12 h-12 rounded-full border-2 flex items-center justify-center ${nodeCls} ${active ? 'shadow-lg shadow-green-500/20' : ''}`}>
                    <Icon name={st.icon} />
                    {st.count > 0 && (
                      <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center ${badgeCls}`}>{st.count}</span>
                    )}
                  </div>
                </div>
                <span className={`mt-1.5 text-xs font-medium ${active ? 'text-white' : 'text-gray-400'}`}>{st.label}</span>
                <span className="text-[10px] text-gray-500 text-center leading-tight">{st.detail}</span>
              </div>
              {i < stages.length - 1 && (
                <div className="flex-1 flex items-center h-12 px-1">
                  <div className={`h-0.5 w-full rounded ${connFilled ? 'bg-cyan-500' : 'bg-gray-700'}`} />
                  <svg viewBox="0 0 24 24" className={`w-3.5 h-3.5 -ml-2 shrink-0 ${connFilled ? 'text-cyan-500' : 'text-gray-700'}`} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Automation flags */}
      <div className="flex flex-wrap gap-2 mt-5">
        {flags.map((f) => (
          <span key={f.label} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${f.on ? 'border-green-500/50 bg-green-500/10 text-gray-200' : 'border-gray-800 bg-gray-800/50 text-gray-500'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${f.on ? 'bg-green-400' : 'bg-gray-600'}`} />
            {f.label}
          </span>
        ))}
      </div>

      {/* Recent activity feed */}
      {(log as any[]).length > 0 && (
        <div className="mt-5 pt-4 border-t border-gray-800">
          <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-2">Recent activity</div>
          <div className="space-y-1.5">
            {(log as any[]).slice(0, 5).map((l, i) => {
              const isErr = /fail|error/i.test(l.action || l.step || '');
              return (
                <div key={l.id || i} className="flex items-center gap-2 text-xs">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isErr ? 'bg-red-400' : 'bg-indigo-400'}`} />
                  <span className="text-gray-400 truncate">{(l.action || l.step || 'event').replace(/_/g, ' ')}{l.detail ? ` — ${l.detail}` : ''}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
