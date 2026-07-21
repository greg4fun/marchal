import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDeleteCommandPrompt, useUpdateCommandPrompt, useAnalyseSplit, useSplitPrompt, useForceExecute, useCompleteWithSnapshot, useQueueExecution, useMachines, useResolveQuestions, useAddGuardrails, useExecutionQueue, useDeployProject, useBoardAgents } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

function parseTasks(taskIdsJson: string): Array<{ id: string; title: string; priority: string }> {
  try {
    const parsed = JSON.parse(taskIdsJson || '[]');
    if (parsed.length > 0 && typeof parsed[0] === 'string') {
      return parsed.map((id: string) => ({ id, title: id, priority: 'medium' }));
    }
    return parsed;
  } catch { return []; }
}

const STATUS_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  under_review: { label: 'under review', bg: 'bg-amber-500/20', text: 'text-amber-400' },
  approved: { label: 'approved', bg: 'bg-green-500/20', text: 'text-green-400' },
  executing: { label: 'executing', bg: 'bg-blue-500/20', text: 'text-blue-400' },
  completed: { label: 'implemented', bg: 'bg-green-500/20', text: 'text-green-400' },
  failed: { label: 'failed', bg: 'bg-red-500/20', text: 'text-red-400' },
};

// Robot/auto icon SVG
function AutoIcon({ className }: { className?: string }) {
  return (
    <svg className={className || 'w-3.5 h-3.5'} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}

export function PromptCard({
  prompt,
  expanded,
  onToggleExpand,
  showProject,
  allPrompts,
  targetMachineId,
  defaultMachineId,
  onQueuedToMachine,
  canExecute = false,
}: {
  prompt: any;
  expanded: boolean;
  onToggleExpand: () => void;
  showProject?: boolean;
  allPrompts?: any[];
  targetMachineId?: string;
  defaultMachineId?: string;
  onQueuedToMachine?: () => void;
  canExecute?: boolean;
}) {
  const deletePrompt = useDeleteCommandPrompt();
  const updatePrompt = useUpdateCommandPrompt();
  const analyseSplit = useAnalyseSplit();
  const splitPrompt = useSplitPrompt();
  const forceExecute = useForceExecute();
  const completeWithSnapshot = useCompleteWithSnapshot();
  const queueExecution = useQueueExecution();
  const resolveQuestions = useResolveQuestions();
  const addGuardrails = useAddGuardrails();
  const deployProject = useDeployProject();
  const { data: machines = [] } = useMachines();
  const { data: allQueueEntries = [] } = useExecutionQueue({ project_id: prompt.project_id });
  const promptQueueEntries = allQueueEntries.filter((e: any) => e.prompt_id === prompt.id);
  const activeQueueEntry = promptQueueEntries.find((e: any) => !['done', 'error'].includes(e.status));
  const lastQueueEntry = promptQueueEntries[0];
  const [inlineMachineId, setInlineMachineId] = useState<string>('');
  const effectiveMachineId = targetMachineId || inlineMachineId;
  const onlineMachines = machines.filter((m: any) => m.status === 'online');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { data: boardAgents = [] } = useBoardAgents();
  const enabledBoardAgents = (boardAgents as any[]).filter((a: any) => a.enabled);
  const [editing, setEditing] = useState(false);
  const [editMd, setEditMd] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editProvider, setEditProvider] = useState('');
  const [splitAnalysis, setSplitAnalysis] = useState<any>(null);
  const [splitEditing, setSplitEditing] = useState(false);
  const [splitPhases, setSplitPhases] = useState<Array<{ phase_number: number; label: string; instructions: string }>>([]);

  const isCompleted = prompt.status === 'completed';
  const isUnderReview = prompt.status === 'under_review';
  const isDraft = prompt.status === 'draft';
  const isApproved = prompt.status === 'approved';
  const isExecuting = prompt.status === 'executing';
  const isFailed = prompt.status === 'failed';
  const isAuto = prompt.execution_mode === 'auto';
  const isParked = !!prompt.parked_at;
  const tasks = parseTasks(prompt.task_ids);
  const badge = STATUS_BADGE[prompt.status] || (isDraft ? { label: 'split (parent)', bg: 'bg-gray-500/20', text: 'text-gray-400' } : undefined);

  // Dependency state
  const dependsOn: string[] = (() => { try { return JSON.parse(prompt.depends_on || '[]'); } catch { return []; } })();
  const hasUnmetDeps = dependsOn.length > 0 && !prompt.dependency_override && allPrompts
    ? dependsOn.some(depId => {
        const dep = allPrompts.find((p: any) => p.id === depId);
        return dep && dep.status !== 'completed';
      })
    : false;
  const isLocked = hasUnmetDeps && !isCompleted;
  const isPhase = !!prompt.phase_number;

  async function copyToClipboard(text: string, id: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function handleDelete() {
    if (confirm('Delete this feature spec?')) {
      deletePrompt.mutate(prompt.id);
    }
  }

  function toggleStatus() {
    updatePrompt.mutate({ id: prompt.id, status: isCompleted ? 'under_review' : 'completed' });
  }

  function approveManual() {
    updatePrompt.mutate({ id: prompt.id, status: 'approved', execution_mode: 'manual' });
  }

  function approveAuto() {
    updatePrompt.mutate({ id: prompt.id, status: 'approved', execution_mode: 'auto' });
  }

  function unapprovePrompt() {
    updatePrompt.mutate({ id: prompt.id, status: 'under_review', execution_mode: 'manual' });
  }

  // Resolve the machine "Execute now" will run on: project default if online, else first online machine.
  const executeNowMachine = onlineMachines.find((m: any) => m.id === defaultMachineId) || onlineMachines[0];

  function executeNow() {
    // When we don't know the machine list (e.g. members can't read the fleet),
    // omit target_machine_id and let the server pick the project default / first online.
    const target = executeNowMachine;
    const where = target ? target.display_name : "the project's default machine";
    if (!confirm(`Execute "${prompt.title}" now on ${where}? It will run via the ${prompt.agent_provider || 'claude'} agent, bypassing approval.`)) return;
    queueExecution.mutate(
      { project_id: prompt.project_id, prompt_id: prompt.id, target_machine_id: target?.id },
      {
        onSuccess: () => onQueuedToMachine?.(),
        onError: (e: any) => alert(e?.message || 'Failed to start execution.'),
      }
    );
  }

  function startEditing() {
    setEditTitle(prompt.title);
    setEditMd(prompt.prompt_md);
    setEditProvider(prompt.agent_provider || 'claude');
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
  }

  function saveEdit() {
    updatePrompt.mutate({ id: prompt.id, prompt_md: editMd, title: editTitle, agent_provider: editProvider });
    setEditing(false);
  }

  const borderColor = isLocked ? 'border-gray-700 opacity-70'
    : isCompleted ? 'border-green-500/20 opacity-60'
    : isFailed ? 'border-red-500/30'
    : isExecuting ? 'border-blue-500/30'
    : isApproved ? 'border-green-500/30'
    : isUnderReview ? 'border-amber-500/30'
    : isDraft ? 'border-gray-700 opacity-50'
    : 'border-gray-800';

  return (
    <div className={`bg-gray-900 border rounded-lg overflow-hidden transition-opacity ${borderColor}`}>
      <div
        className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
        onClick={onToggleExpand}
      >
        <span className="text-gray-500 text-sm">{expanded ? '▼' : '▶'}</span>
        <div className="flex-1 min-w-0">
          {showProject && (
            <div className="flex items-center gap-2">
              <Link
                to={`/project/${prompt.project_slug}`}
                className="text-xs text-gray-500 hover:text-indigo-400 transition-colors"
                onClick={(e) => e.stopPropagation()}
              >
                {prompt.project_icon} {prompt.project_name}
              </Link>
              {badge && (
                <span className={`px-1.5 py-0.5 rounded text-[10px] ${badge.bg} ${badge.text} inline-flex items-center gap-1`}>
                  {isAuto && <AutoIcon className="w-2.5 h-2.5" />}
                  {badge.label}
                </span>
              )}
            </div>
          )}
          <div className={`text-sm font-medium truncate ${showProject ? 'mt-0.5' : ''} ${isCompleted ? 'text-gray-400 line-through' : 'text-white'}`}>
            {isLocked && <span className="inline-block mr-1.5 text-gray-500" title="Blocked by dependencies">&#x1F512;</span>}
            {isAuto && isApproved && <AutoIcon className="w-3.5 h-3.5 inline mr-1 text-cyan-400" />}
            {isPhase && <span className="text-[10px] font-mono bg-purple-500/20 text-purple-300 px-1 py-0.5 rounded mr-1.5">P{prompt.phase_number}</span>}
            {prompt.title}
          </div>
          <div className="text-xs text-gray-500 mt-0.5">
            {tasks.length > 0 && <>{tasks.length} tasks &middot; </>}{new Date(prompt.created_at).toLocaleDateString()}
            {prompt.approved_at && (
              <span className="ml-1 text-gray-600">&middot; approved {new Date(prompt.approved_at).toLocaleDateString()}</span>
            )}
            {prompt.agent_provider && prompt.agent_provider !== 'claude' && (
              <span className={`ml-1 px-1.5 py-0.5 rounded text-[10px] ${
                prompt.agent_provider === 'codex' ? 'bg-green-500/10 text-green-400' :
                prompt.agent_provider === 'gemini' ? 'bg-blue-500/10 text-blue-400' :
                'bg-gray-500/10 text-gray-400'
              }`}>
                {prompt.agent_provider}
              </span>
            )}
            {prompt.last_executed_at && (
              <span className="ml-1 text-gray-600">&middot; ran {new Date(prompt.last_executed_at).toLocaleString()}</span>
            )}
            {activeQueueEntry && (
              <span className={`ml-1 px-1.5 py-0.5 rounded text-[10px] inline-flex items-center gap-1 ${
                activeQueueEntry.status === 'executing' ? 'bg-blue-500/10 text-blue-400' :
                activeQueueEntry.status === 'queued' ? 'bg-indigo-500/10 text-indigo-400' :
                'bg-gray-500/10 text-gray-400'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${activeQueueEntry.status === 'executing' ? 'bg-blue-400 animate-pulse' : 'bg-indigo-400'}`} />
                {activeQueueEntry.status} on {activeQueueEntry.machine_name || 'unknown'}
              </span>
            )}
            {!activeQueueEntry && lastQueueEntry && lastQueueEntry.status === 'done' && (
              <span className="ml-1 text-gray-600">&middot; executed on {lastQueueEntry.machine_name}</span>
            )}
            {!activeQueueEntry && lastQueueEntry && lastQueueEntry.status === 'error' && (
              <span className="ml-1 text-red-400/70">&middot; failed on {lastQueueEntry.machine_name}: {lastQueueEntry.error_message?.substring(0, 40)}</span>
            )}
            {!activeQueueEntry && defaultMachineId && (() => {
              const dm = machines.find((m: any) => m.id === defaultMachineId);
              return dm ? <span className="ml-1 text-gray-600">&middot; &#x1F5A5; {dm.display_name}</span> : null;
            })()}
            {dependsOn.length > 0 && (
              <span className="ml-1 text-gray-600">&middot; {dependsOn.length} dep{dependsOn.length > 1 ? 's' : ''}</span>
            )}
            {prompt.dependency_override === 1 && (
              <span className="ml-1 text-amber-600">&middot; override</span>
            )}
            {isParked && (
              <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-gray-500/15 text-gray-400" title={`Parked ${new Date(prompt.parked_at).toLocaleString()} — hidden from Today's queue`}>
                💤 parked
              </span>
            )}
            {!showProject && badge && (
              <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] ${badge.bg} ${badge.text} inline-flex items-center gap-1`}>
                {isAuto && <AutoIcon className="w-2.5 h-2.5" />}
                {badge.label}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {isParked && (
            <button
              onClick={() => updatePrompt.mutate({ id: prompt.id, parked: false })}
              className="px-2.5 py-1.5 rounded text-xs bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
              title="Unpark — return to Today's review queue"
            >
              Unpark
            </button>
          )}
          {isUnderReview && !isLocked && (
            <div className="flex items-center gap-0.5">
              <button
                onClick={approveManual}
                className="px-2 py-1.5 rounded-l text-xs bg-green-600 hover:bg-green-500 text-white transition-colors"
                title="Approve for manual execution"
              >
                Approve
              </button>
              <button
                onClick={approveAuto}
                className="px-1.5 py-1.5 rounded-r text-xs bg-cyan-600 hover:bg-cyan-500 text-white transition-colors"
                title="Approve for auto execution (fleet agents)"
              >
                <AutoIcon className="w-3.5 h-3.5" />
              </button>
              {canExecute && (
                <button
                  onClick={executeNow}
                  disabled={queueExecution.isPending}
                  className="ml-1 px-2.5 py-1.5 rounded text-xs bg-violet-600 hover:bg-violet-500 text-white transition-colors font-medium disabled:opacity-50"
                  title={executeNowMachine ? `Execute now on ${executeNowMachine.display_name} (skips approval)` : "Execute now on the project's default machine (skips approval)"}
                >
                  {queueExecution.isPending ? 'Starting...' : 'Execute now'}
                </button>
              )}
            </div>
          )}
          {isUnderReview && isLocked && canExecute && (
            <button
              onClick={() => {
                if (confirm('Force execute this prompt? Dependency ordering guarantees will be voided. This action is logged.')) {
                  forceExecute.mutate({ promptId: prompt.id, reason: 'Manual UI override' });
                }
              }}
              disabled={forceExecute.isPending}
              className="px-2.5 py-1.5 rounded text-xs bg-amber-700/50 hover:bg-amber-600 text-amber-300 hover:text-white transition-colors border border-amber-600/30"
              title="Force execute — skip dependency check"
            >
              {forceExecute.isPending ? 'Forcing...' : 'Force Execute'}
            </button>
          )}
          {isApproved && (
            <div className="flex items-center gap-0.5">
              {/* One-click Execute now — uses project default (or first online) machine */}
              {canExecute && (
                <button
                  onClick={executeNow}
                  disabled={queueExecution.isPending}
                  className="px-2.5 py-1.5 rounded text-xs bg-violet-600 hover:bg-violet-500 text-white transition-colors font-medium disabled:opacity-50"
                  title={executeNowMachine ? `Execute now on ${executeNowMachine.display_name}` : "Execute now on the project's default machine"}
                >
                  {queueExecution.isPending ? 'Starting...' : 'Execute now'}
                </button>
              )}
              {/* Machine selector + Execute */}
              {canExecute && onlineMachines.length > 0 && (
                <>
                  {!targetMachineId && (
                    <select
                      value={inlineMachineId}
                      onChange={(e) => setInlineMachineId(e.target.value)}
                      className="bg-gray-800 text-[10px] text-gray-300 rounded px-1.5 py-1.5 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[100px]"
                    >
                      <option value="">Machine...</option>
                      {onlineMachines.map((m: any) => (
                        <option key={m.id} value={m.id}>{m.display_name}</option>
                      ))}
                    </select>
                  )}
                  <button
                    onClick={() => {
                      if (!effectiveMachineId) return;
                      queueExecution.mutate(
                        { project_id: prompt.project_id, prompt_id: prompt.id, target_machine_id: effectiveMachineId },
                        { onSuccess: () => onQueuedToMachine?.() }
                      );
                    }}
                    disabled={queueExecution.isPending || !effectiveMachineId}
                    className="px-2.5 py-1.5 rounded text-xs bg-blue-600 hover:bg-blue-500 text-white transition-colors font-medium disabled:opacity-50"
                    title={effectiveMachineId ? `Queue for execution on ${onlineMachines.find((m: any) => m.id === effectiveMachineId)?.display_name || 'machine'}` : 'Select a machine first'}
                  >
                    {queueExecution.isPending ? 'Queuing...' : 'Execute'}
                  </button>
                </>
              )}
              {!isAuto ? (
                <button
                  onClick={approveAuto}
                  className="px-1.5 py-1.5 rounded text-xs bg-cyan-600/30 hover:bg-cyan-600 text-cyan-300 hover:text-white transition-colors"
                  title="Switch to auto execution"
                >
                  <AutoIcon className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={approveManual}
                  className="px-1.5 py-1.5 rounded text-xs bg-cyan-600 text-white hover:bg-cyan-500 transition-colors"
                  title="Switch to manual execution"
                >
                  <AutoIcon className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={unapprovePrompt}
                className="px-2.5 py-1.5 rounded text-xs bg-amber-600 hover:bg-amber-500 text-white transition-colors"
              >
                Unapprove
              </button>
            </div>
          )}
          {isFailed && (
            <button
              onClick={() => updatePrompt.mutate({ id: prompt.id, status: 'under_review' })}
              className="px-2.5 py-1.5 rounded text-xs bg-amber-600 hover:bg-amber-500 text-white transition-colors"
            >
              Retry
            </button>
          )}
          {/* Complete with snapshot (Phase 4) — only for executing/approved prompts */}
          {(isExecuting || isApproved) && (
            <button
              onClick={() => completeWithSnapshot.mutate(prompt.id)}
              disabled={completeWithSnapshot.isPending}
              className="px-2.5 py-1.5 rounded text-xs bg-green-700 hover:bg-green-600 text-green-200 transition-colors"
              title="Mark as completed and save status snapshot"
            >
              {completeWithSnapshot.isPending ? 'Completing...' : 'Complete'}
            </button>
          )}
          {!isCompleted && !isDraft && !isExecuting && (
            <button
              onClick={toggleStatus}
              className="px-2.5 py-1.5 rounded text-xs bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
            >
              Done
            </button>
          )}
          {isCompleted && (
            <>
            <button
              onClick={() => {
                if (!confirm(`Deploy ${prompt.project_name || 'this project'} to production?`)) return;
                deployProject.mutate(prompt.project_id, {
                  onSuccess: (data: any) => { alert(data.message || 'Deployment queued'); },
                  onError: (err: any) => { alert('Deploy failed: ' + err.message); },
                });
              }}
              disabled={deployProject.isPending}
              className="px-2.5 py-1.5 rounded text-xs bg-blue-700 hover:bg-blue-600 text-blue-200 transition-colors disabled:opacity-50"
              title="Deploy to production via Cloudflare"
            >
              {deployProject.isPending ? 'Deploying...' : 'Deploy'}
            </button>
            <button
              onClick={toggleStatus}
              className="px-2.5 py-1.5 rounded text-xs bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors"
            >
              Undo
            </button>
            </>
          )}
          <button
            onClick={() => copyToClipboard(prompt.prompt_md, prompt.id)}
            className="px-2.5 py-1.5 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
          >
            {copiedId === prompt.id ? 'Copied!' : 'Copy MD'}
          </button>
          <button
            onClick={handleDelete}
            className="p-1.5 rounded text-gray-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-gray-800">
          {/* Dependency info */}
          {dependsOn.length > 0 && allPrompts && (
            <div className="px-4 py-2 border-b border-gray-800/50 bg-gray-950/30">
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1">Dependencies</div>
              <div className="space-y-1">
                {dependsOn.map(depId => {
                  const dep = allPrompts.find((p: any) => p.id === depId);
                  if (!dep) return null;
                  const met = dep.status === 'completed';
                  return (
                    <div key={depId} className="flex items-center gap-2 text-xs">
                      <span className={met ? 'text-green-400' : 'text-gray-500'}>
                        {met ? '\u2705' : '\u23F3'}
                      </span>
                      <span className={met ? 'text-gray-400' : 'text-gray-300'}>
                        {dep.phase_number ? `P${dep.phase_number}: ` : ''}{dep.title}
                      </span>
                      <span className={`text-[10px] px-1 py-0.5 rounded ${met ? 'bg-green-500/10 text-green-400' : 'bg-gray-800 text-gray-500'}`}>
                        {dep.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Add System Guardrails (for manually created prompts) */}
          {!isDraft && !isCompleted && (!prompt.task_count || prompt.task_count === 0) && (
            <div className="px-4 py-2 border-b border-gray-800/50">
              <button
                onClick={async () => {
                  if (!confirm('Enhance this prompt with system guardrails, non-regression requirements, and project context? The prompt will be updated in place.')) return;
                  try {
                    await addGuardrails.mutateAsync(prompt.id);
                  } catch (err: any) {
                    alert('Failed: ' + err.message);
                  }
                }}
                disabled={addGuardrails.isPending}
                className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors flex items-center gap-1.5"
              >
                {addGuardrails.isPending ? (
                  <>
                    <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Adding guardrails...
                  </>
                ) : (
                  <>
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    Add System Guardrails
                  </>
                )}
              </button>
            </div>
          )}

          {/* Resolve open questions */}
          {!isDraft && !isCompleted && prompt.prompt_md?.toLowerCase().includes('open question') && (
            <div className="px-4 py-2 border-b border-gray-800/50">
              <button
                onClick={async () => {
                  try {
                    const result = await resolveQuestions.mutateAsync(prompt.id);
                    if (result.resolved > 0) {
                      alert(`Resolved ${result.resolved} questions. ${result.needs_user > 0 ? `${result.needs_user} still need your input.` : 'All questions resolved!'}`);
                    } else if (result.needs_user > 0) {
                      alert(`${result.needs_user} questions need your input — Claude couldn't resolve them from the codebase context.`);
                    } else {
                      alert('No open questions found.');
                    }
                  } catch (err: any) {
                    alert('Failed: ' + err.message);
                  }
                }}
                disabled={resolveQuestions.isPending}
                className="text-xs text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1.5"
              >
                {resolveQuestions.isPending ? (
                  <>
                    <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Resolving questions...
                  </>
                ) : (
                  <>
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Resolve Open Questions
                  </>
                )}
              </button>
            </div>
          )}

          {/* Split prompt button & analysis (Phase 2) */}
          {!isDraft && !isCompleted && !isPhase && (
            <div className="px-4 py-2 border-b border-gray-800/50">
              {!splitAnalysis && !splitEditing && (
                <button
                  onClick={async () => {
                    try {
                      const result = await analyseSplit.mutateAsync(prompt.id);
                      setSplitAnalysis(result);
                      if (result.should_split && result.phases) {
                        setSplitPhases(result.phases.map((p: any) => ({
                          phase_number: p.phase_number,
                          label: p.label,
                          instructions: p.summary,
                        })));
                      }
                    } catch (err: any) {
                      alert('Split analysis failed: ' + err.message);
                    }
                  }}
                  disabled={analyseSplit.isPending}
                  className="text-xs text-purple-400 hover:text-purple-300 transition-colors flex items-center gap-1.5"
                >
                  {analyseSplit.isPending ? (
                    <>
                      <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Analysing complexity...
                    </>
                  ) : (
                    <>
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                      </svg>
                      Analyse for Split
                    </>
                  )}
                </button>
              )}

              {/* Split analysis result */}
              {splitAnalysis && !splitEditing && (
                <div className="mt-2 space-y-2">
                  <div className={`text-sm font-medium ${splitAnalysis.should_split ? 'text-purple-300' : 'text-gray-400'}`}>
                    {splitAnalysis.should_split
                      ? `Split recommended: ${splitAnalysis.phase_count} phases`
                      : 'No split needed'}
                  </div>
                  <p className="text-xs text-gray-400">{splitAnalysis.reasoning}</p>
                  {splitAnalysis.should_split && splitAnalysis.phases && (
                    <div className="space-y-1 mt-2">
                      {splitAnalysis.phases.map((phase: any) => (
                        <div key={phase.phase_number} className="flex items-start gap-2 text-xs">
                          <span className="text-purple-400 font-mono shrink-0">P{phase.phase_number}</span>
                          <div>
                            <span className="text-white font-medium">{phase.label}</span>
                            <span className="text-gray-500 ml-1">— {phase.summary}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-2">
                    {splitAnalysis.should_split && (
                      <>
                        <button
                          onClick={() => setSplitEditing(true)}
                          className="px-2.5 py-1 rounded text-xs bg-purple-600 hover:bg-purple-500 text-white transition-colors"
                        >
                          Edit &amp; Confirm Split
                        </button>
                        <button
                          onClick={async () => {
                            if (!confirm(`Split into ${splitPhases.length} phases? The original prompt will be archived.`)) return;
                            try {
                              await splitPrompt.mutateAsync({ promptId: prompt.id, phases: splitPhases });
                              setSplitAnalysis(null);
                              setSplitPhases([]);
                            } catch (err: any) {
                              alert('Split failed: ' + err.message);
                            }
                          }}
                          disabled={splitPrompt.isPending}
                          className="px-2.5 py-1 rounded text-xs bg-green-600 hover:bg-green-500 text-white transition-colors disabled:opacity-50"
                        >
                          {splitPrompt.isPending ? 'Splitting...' : 'Quick Split'}
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => { setSplitAnalysis(null); setSplitPhases([]); }}
                      className="px-2.5 py-1 rounded text-xs text-gray-400 hover:text-white transition-colors"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Split editor */}
              {splitEditing && (
                <div className="mt-2 space-y-3">
                  <div className="text-xs text-gray-500 uppercase tracking-wider">Edit Phases</div>
                  {splitPhases.map((phase, idx) => (
                    <div key={idx} className="bg-gray-800 rounded-lg p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-purple-400 font-mono text-xs">P{phase.phase_number}</span>
                        <input
                          value={phase.label}
                          onChange={(e) => {
                            const next = [...splitPhases];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setSplitPhases(next);
                          }}
                          className="flex-1 bg-gray-900 rounded px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                          placeholder="Phase label"
                        />
                        {splitPhases.length > 2 && (
                          <button
                            onClick={() => setSplitPhases(splitPhases.filter((_, i) => i !== idx))}
                            className="text-gray-600 hover:text-red-400 text-xs"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <textarea
                        value={phase.instructions}
                        onChange={(e) => {
                          const next = [...splitPhases];
                          next[idx] = { ...next[idx], instructions: e.target.value };
                          setSplitPhases(next);
                        }}
                        className="w-full bg-gray-900 rounded px-2 py-1 text-xs text-gray-300 font-mono focus:outline-none focus:ring-1 focus:ring-purple-500 resize-y"
                        rows={3}
                        placeholder="Phase-specific instructions..."
                      />
                    </div>
                  ))}
                  <button
                    onClick={() => setSplitPhases([...splitPhases, { phase_number: splitPhases.length + 1, label: '', instructions: '' }])}
                    className="text-xs text-purple-400 hover:text-purple-300"
                  >
                    + Add Phase
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        const valid = splitPhases.every(p => p.label.trim() && p.instructions.trim());
                        if (!valid) { alert('All phases need a label and instructions.'); return; }
                        if (!confirm(`Split into ${splitPhases.length} phases? The original prompt will be archived.`)) return;
                        try {
                          await splitPrompt.mutateAsync({ promptId: prompt.id, phases: splitPhases.map((p, i) => ({ ...p, phase_number: i + 1 })) });
                          setSplitEditing(false);
                          setSplitAnalysis(null);
                          setSplitPhases([]);
                        } catch (err: any) {
                          alert('Split failed: ' + err.message);
                        }
                      }}
                      disabled={splitPrompt.isPending}
                      className="px-3 py-1.5 rounded text-xs bg-purple-600 hover:bg-purple-500 text-white transition-colors disabled:opacity-50"
                    >
                      {splitPrompt.isPending ? 'Splitting...' : `Confirm Split (${splitPhases.length} phases)`}
                    </button>
                    <button
                      onClick={() => { setSplitEditing(false); setSplitAnalysis(null); setSplitPhases([]); }}
                      className="px-3 py-1.5 rounded text-xs text-gray-400 hover:text-white transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Execution summary */}
          {prompt.execution_summary && (
            <div className="px-4 py-3 border-b border-gray-800/50 bg-green-950/10">
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-2">Execution Summary</div>
              <pre className="text-xs text-gray-300 whitespace-pre-wrap font-mono max-h-64 overflow-y-auto bg-gray-950/50 rounded-lg p-3 border border-gray-800/50">{prompt.execution_summary}</pre>
            </div>
          )}

          {/* Task list */}
          <div className="px-4 py-3 border-b border-gray-800/50">
            <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Tasks included</div>
            <div className="space-y-1">
              {tasks.map((t, i) => (
                <div key={t.id || i} className="flex items-center gap-2 text-sm">
                  <span className={`text-[10px] ${PRIORITY_COLORS[t.priority] || 'text-gray-500'}`}>
                    {t.priority}
                  </span>
                  <span className="text-gray-300">{t.title}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Prompt content — view or edit */}
          {editing ? (
            <div className="px-4 py-3 space-y-3 bg-gray-950/50">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Title</label>
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Prompt (Markdown)</label>
                <textarea
                  value={editMd}
                  onChange={(e) => setEditMd(e.target.value)}
                  className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                  rows={20}
                />
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs text-gray-500">Agent:</label>
                  <select
                    value={editProvider}
                    onChange={e => setEditProvider(e.target.value)}
                    className="bg-gray-800 text-xs text-gray-300 rounded px-2 py-1.5 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 max-w-[200px]"
                  >
                    <optgroup label="Generic">
                      <option value="claude">Claude Code (default)</option>
                      <option value="codex">Codex CLI</option>
                      <option value="gemini">Gemini CLI</option>
                    </optgroup>
                    {enabledBoardAgents.length > 0 && (
                      <optgroup label="Board Agents">
                        {enabledBoardAgents.map((a: any) => (
                          <option key={a.id} value={a.id}>{a.name} ({a.provider})</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
                <div className="flex-1" />
                <button
                  onClick={cancelEditing}
                  className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={saveEdit}
                  className="px-3 py-1.5 rounded-lg text-sm bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div className="px-4 py-3 bg-gray-950/50 overflow-x-auto">
              <div className="flex justify-end mb-2">
                <button
                  onClick={startEditing}
                  className="text-xs text-gray-500 hover:text-indigo-400 transition-colors flex items-center gap-1"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Edit
                </button>
              </div>
              <MarkdownPreview content={prompt.prompt_md} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
