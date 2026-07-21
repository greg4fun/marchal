import { useState } from 'react';
import { useCommandPrompts, useCreateCommandPrompt, useUpdateProject, useDependencyGraph, useMachines, useExecutionQueue, useExecutionLocks, useQueueExecution, useBoardAgents } from '../../hooks/useProjects';
import { PromptCard } from '../CommandCentre/PromptCard';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'executing', label: 'Executing' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'draft', label: 'Split (Parent)' },
];

const MODE_OPTIONS = [
  { value: 'all', label: 'All Modes' },
  { value: 'manual', label: 'Manual' },
  { value: 'auto', label: 'Auto' },
];

const STATUS_COLORS: Record<string, string> = {
  under_review: 'bg-amber-500',
  approved: 'bg-green-500',
  executing: 'bg-blue-500',
  completed: 'bg-green-600',
  failed: 'bg-red-500',
  draft: 'bg-gray-500',
};

export function CommandCentre({ projectId, autoRun, defaultMachineId, defaultAgent = 'claude', canExecute = false }: { projectId: string; autoRun?: boolean; defaultMachineId?: string | null; defaultAgent?: string; canExecute?: boolean }) {
  const updateProject = useUpdateProject();
  const { data: prompts = [], isLoading } = useCommandPrompts(projectId);
  const { data: graphData } = useDependencyGraph(projectId);
  const createPrompt = useCreateCommandPrompt();
  const { data: machines = [] } = useMachines();
  const { data: queueEntries = [] } = useExecutionQueue({ project_id: projectId });
  const { data: locks = [] } = useExecutionLocks(projectId);
  const queueExecution = useQueueExecution();
  const { data: boardAgents = [] } = useBoardAgents();
  const enabledBoardAgents = (boardAgents as any[]).filter((a: any) => a.enabled);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [showGraph, setShowGraph] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newMd, setNewMd] = useState('');
  const [newProvider, setNewProvider] = useState(defaultAgent);
  const [newModel, setNewModel] = useState('');
  const [targetMachineId, setTargetMachineId] = useState<string>(defaultMachineId || '');
  const [autoSync, setAutoSync] = useState(true);

  const onlineMachines = machines.filter((m: any) => m.status === 'online');
  const hasFleet = machines.length > 1;
  const hasLock = locks.length > 0;
  const activeQueueEntries = queueEntries.filter((e: any) => !['done', 'error'].includes(e.status));

  function handleCreate() {
    if (!newTitle.trim() || !newMd.trim()) return;
    createPrompt.mutate(
      { projectId, title: newTitle.trim(), prompt_md: newMd.trim(), agent_provider: newProvider, agent_model: newModel || undefined },
      {
        onSuccess: () => {
          setCreating(false);
          setNewTitle('');
          setNewMd('');
          setNewProvider('claude');
          setNewModel('');
        },
      }
    );
  }

  if (isLoading) return <div className="text-gray-500">Loading...</div>;

  const active = prompts.filter((p: any) => p.status !== 'completed' && p.status !== 'draft');
  const completed = prompts.filter((p: any) => p.status === 'completed');
  const hasPhases = prompts.some((p: any) => p.phase_number);
  const hasDeps = prompts.some((p: any) => {
    try { return JSON.parse(p.depends_on || '[]').length > 0; } catch { return false; }
  });

  const visible = prompts.filter((p: any) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (modeFilter !== 'all' && (p.execution_mode || 'manual') !== modeFilter) return false;
    // Default: hide completed and draft (split parents) unless filtered
    if (statusFilter === 'all' && (p.status === 'completed' || p.status === 'draft')) return false;
    return true;
  });

  // Sort: phases first (by phase_number), then by created_at
  const sorted = [...visible].sort((a: any, b: any) => {
    if (a.phase_number && b.phase_number) return a.phase_number - b.phase_number;
    if (a.phase_number) return -1;
    if (b.phase_number) return 1;
    return 0;
  });

  return (
    <div className="space-y-4">
      {/* Fleet target bar */}
      {hasFleet && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">Target:</span>
            <select
              value={targetMachineId}
              onChange={(e) => setTargetMachineId(e.target.value)}
              className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[150px]"
            >
              <option value="">Select machine...</option>
              {machines.map((m: any) => (
                <option key={m.id} value={m.id} disabled={m.status !== 'online'}>
                  {m.status === 'online' ? '●' : '○'} {m.display_name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500"
            />
            Auto-sync
          </label>

          {/* Fleet status strip */}
          <div className="flex items-center gap-3 ml-auto text-xs">
            {machines.map((m: any) => {
              const machineQueue = activeQueueEntries.filter((e: any) => e.target_machine_id === m.id);
              const isExecuting = machineQueue.some((e: any) => e.status === 'executing');
              return (
                <span key={m.id} className="flex items-center gap-1">
                  <span className={`w-1.5 h-1.5 rounded-full ${m.status === 'online' ? (isExecuting ? 'bg-blue-400 animate-pulse' : 'bg-green-400') : 'bg-gray-600'}`} />
                  <span className={m.status === 'online' ? 'text-gray-300' : 'text-gray-600'}>{m.display_name}</span>
                  {isExecuting && <span className="text-blue-400">executing</span>}
                  {!isExecuting && machineQueue.length > 0 && <span className="text-gray-500">{machineQueue.length} queued</span>}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Queue status */}
      {activeQueueEntries.length > 0 && (
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm">
            <svg className="w-4 h-4 text-blue-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span className="text-blue-300">
              {activeQueueEntries.length} prompt{activeQueueEntries.length !== 1 ? 's' : ''} in queue
            </span>
            {activeQueueEntries.map((e: any) => (
              <span key={e.id} className="text-xs text-blue-400/70 ml-1">
                [{e.status}: {e.prompt_title || 'untitled'}]
              </span>
            ))}
          </div>
        </div>
      )}

      {hasLock && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg px-4 py-2 text-xs text-amber-300">
          Execution lock active — {locks[0]?.machine_name || 'unknown machine'} is working on this project
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h3 className="text-lg font-semibold text-white">Feature Specs</h3>
          {/* Auto-run toggle */}
          <button
            onClick={() => updateProject.mutate({ id: projectId, auto_run: autoRun ? 0 : 1 })}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              autoRun ? 'bg-cyan-600/20 text-cyan-400 border border-cyan-500/30' : 'bg-gray-800 text-gray-500 hover:text-gray-300'
            }`}
            title={autoRun ? 'Fleet agents will auto-execute approved prompts' : 'Enable automatic execution via fleet agents'}
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            {autoRun ? 'Auto-Run On' : 'Auto-Run Off'}
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">{active.length} active</span>
          {(hasPhases || hasDeps) && (
            <button
              onClick={() => setShowGraph(!showGraph)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                showGraph ? 'bg-purple-600 text-white' : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
              }`}
            >
              {showGraph ? 'Hide' : 'Show'} Chain
            </button>
          )}
          {completed.length > 0 && (
            <button
              onClick={() => setStatusFilter(statusFilter === 'completed' ? 'all' : 'completed')}
              className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
            >
              {statusFilter === 'completed' ? 'Hide' : 'Show'} implemented ({completed.length})
            </button>
          )}
          <button
            onClick={() => setCreating(!creating)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
          >
            {creating ? 'Cancel' : 'Create Prompt'}
          </button>
        </div>
      </div>

      {/* Dependency Chain Graph */}
      {showGraph && graphData?.nodes && graphData.nodes.length > 0 && (
        <div className="bg-gray-900 border border-purple-500/20 rounded-lg p-4">
          <div className="text-xs text-purple-300 uppercase tracking-wider mb-3">Execution Chain</div>
          <div className="space-y-2">
            {graphData.nodes.map((node: any, idx: number) => {
              const statusColor = STATUS_COLORS[node.status] || 'bg-gray-600';
              return (
                <div key={node.id} className="flex items-center gap-3">
                  {/* Connector line */}
                  {idx > 0 && node.depends_on.length > 0 && (
                    <div className="w-4 flex flex-col items-center -mt-4">
                      <div className="w-px h-4 bg-gray-700" />
                      <svg className="w-3 h-3 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7" />
                      </svg>
                    </div>
                  )}
                  {idx > 0 && node.depends_on.length === 0 && <div className="w-4" />}
                  {idx === 0 && <div className="w-4" />}
                  {/* Node */}
                  <div className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors ${
                    node.locked ? 'border-gray-700 bg-gray-900/50 opacity-60' : 'border-gray-800 bg-gray-800/50'
                  }`}>
                    <div className={`w-2 h-2 rounded-full ${statusColor}`} />
                    {node.phase_number && <span className="text-[10px] font-mono text-purple-400">P{node.phase_number}</span>}
                    <span className={`text-sm ${node.locked ? 'text-gray-500' : 'text-gray-200'}`}>
                      {node.phase_label || node.title}
                    </span>
                    <span className={`text-[10px] ml-auto px-1.5 py-0.5 rounded ${
                      node.status === 'completed' ? 'bg-green-500/10 text-green-400' :
                      node.status === 'executing' ? 'bg-blue-500/10 text-blue-400' :
                      node.status === 'approved' ? 'bg-green-500/10 text-green-400' :
                      node.locked ? 'bg-gray-800 text-gray-600' :
                      'bg-gray-800 text-gray-500'
                    }`}>
                      {node.locked ? 'locked' : node.status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {STATUS_OPTIONS.map(opt => (
          <button
            key={opt.value}
            onClick={() => setStatusFilter(statusFilter === opt.value ? 'all' : opt.value)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              statusFilter === opt.value
                ? 'bg-indigo-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
            }`}
          >
            {opt.label}
          </button>
        ))}
        <span className="text-gray-700">|</span>
        {MODE_OPTIONS.map(opt => (
          <button
            key={opt.value}
            onClick={() => setModeFilter(modeFilter === opt.value ? 'all' : opt.value)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              modeFilter === opt.value
                ? 'bg-cyan-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {creating && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Title</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Add user authentication"
              className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Prompt (Markdown)</label>
            <textarea
              value={newMd}
              onChange={(e) => setNewMd(e.target.value)}
              placeholder="Paste your implementation spec markdown here..."
              className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-gray-300 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
              rows={12}
            />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500">Agent:</label>
              <select
                value={newProvider}
                onChange={e => setNewProvider(e.target.value)}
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
            {newProvider !== 'claude' && (
              <input
                value={newModel}
                onChange={e => setNewModel(e.target.value)}
                placeholder="Model (optional)"
                className="bg-gray-800 text-xs text-gray-300 rounded px-2 py-1.5 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-48"
              />
            )}
            <div className="flex-1" />
            <button
              onClick={() => { setCreating(false); setNewTitle(''); setNewMd(''); setNewProvider('claude'); setNewModel(''); }}
              className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleCreate}
              disabled={!newTitle.trim() || !newMd.trim() || createPrompt.isPending}
              className="px-4 py-1.5 rounded-lg text-sm bg-green-600 hover:bg-green-500 text-white font-medium transition-colors disabled:opacity-50"
            >
              {createPrompt.isPending ? 'Creating...' : 'Create'}
            </button>
          </div>
        </div>
      )}

      {prompts.length === 0 && !creating && (
        <div className="text-center py-12">
          <div className="text-4xl mb-3">&#9889;</div>
          <p className="text-gray-400 mb-2">No feature specs yet</p>
          <p className="text-sm text-gray-500">Create a prompt manually or generate one from tasks.</p>
        </div>
      )}

      {visible.length === 0 && prompts.length > 0 && (
        <div className="text-center py-8">
          <p className="text-gray-500 text-sm">
            {statusFilter !== 'all' || modeFilter !== 'all' ? 'No prompts match the current filters.' : 'All specs implemented!'}
          </p>
          {statusFilter === 'all' && completed.length > 0 && (
            <button onClick={() => setStatusFilter('completed')} className="text-xs text-indigo-400 hover:text-indigo-300 mt-2">
              Show implemented ({completed.length})
            </button>
          )}
        </div>
      )}

      {sorted.map((p: any) => (
        <PromptCard
          key={p.id}
          prompt={p}
          expanded={expandedId === p.id}
          onToggleExpand={() => setExpandedId(expandedId === p.id ? null : p.id)}
          allPrompts={prompts}
          targetMachineId={targetMachineId || undefined}
          defaultMachineId={defaultMachineId || undefined}
          canExecute={canExecute}
        />
      ))}
    </div>
  );
}
