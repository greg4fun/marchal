import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAllCommandPrompts, useMachines, useExecutionQueue, useCreateCommandPrompt, useBoardAgents } from '../../hooks/useProjects';
import { PromptCard } from './PromptCard';
import { api } from '../../lib/api';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'executing', label: 'Executing' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
];

const MODE_OPTIONS = [
  { value: 'all', label: 'All Modes' },
  { value: 'manual', label: 'Manual' },
  { value: 'auto', label: 'Auto' },
];

export function GlobalCommandCentre() {
  const { isSuperuser } = useAuth();
  const { data: prompts = [], isLoading } = useAllCommandPrompts();
  const { data: machines = [] } = useMachines();
  const { data: queueEntries = [] } = useExecutionQueue();
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => api.getProjects() });
  const { data: boardAgents = [] } = useBoardAgents();
  const enabledBoardAgents = (boardAgents as any[]).filter((a: any) => a.enabled);
  const createPrompt = useCreateCommandPrompt();
  // Deep link from Today / approval queue: ?prompt=<id> expands and scrolls
  // to that prompt, bypassing the status filters.
  const [searchParams] = useSearchParams();
  const targetId = searchParams.get('prompt');
  const [expandedId, setExpandedId] = useState<string | null>(targetId);
  const scrolledToTarget = useRef(false);
  useEffect(() => {
    if (!targetId || isLoading || scrolledToTarget.current) return;
    const el = document.getElementById(`prompt-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      scrolledToTarget.current = true;
    }
  });
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [newProjectId, setNewProjectId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newMd, setNewMd] = useState('');
  const [newProvider, setNewProvider] = useState('claude');
  const [newModel, setNewModel] = useState('');
  const hasFleet = machines.length > 1;
  const activeQueueEntries = queueEntries.filter((e: any) => !['done', 'error'].includes(e.status));

  function handleCreate() {
    if (!newProjectId || !newTitle.trim() || !newMd.trim()) return;
    createPrompt.mutate(
      { projectId: newProjectId, title: newTitle.trim(), prompt_md: newMd.trim(), agent_provider: newProvider, agent_model: newModel || undefined },
      {
        onSuccess: () => {
          setCreating(false);
          setNewProjectId('');
          setNewTitle('');
          setNewMd('');
          setNewProvider('claude');
          setNewModel('');
        },
      }
    );
  }

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  const active = prompts.filter((p: any) => p.status !== 'completed' && p.status !== 'draft');
  const completed = prompts.filter((p: any) => p.status === 'completed');

  const visible = prompts.filter((p: any) => {
    if (p.id === targetId) return true; // deep-linked prompt is always shown
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (modeFilter !== 'all' && (p.execution_mode || 'manual') !== modeFilter) return false;
    if (statusFilter === 'all' && (p.status === 'completed' || p.status === 'draft')) return false;
    return true;
  });

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Prompts</h1>
          <p className="text-gray-400 text-sm mt-1">All feature specs across projects</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">{active.length} active</span>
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
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${creating ? 'bg-gray-700 text-gray-300' : 'bg-indigo-600 hover:bg-indigo-500 text-white'}`}
          >
            {creating ? 'Cancel' : '+ New Prompt'}
          </button>
        </div>
      </div>

      {creating && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Project</label>
              <select
                value={newProjectId}
                onChange={e => {
                  setNewProjectId(e.target.value);
                  const proj = (projects as any[]).find((p: any) => p.id === e.target.value);
                  setNewProvider(proj?.default_agent || 'claude');
                }}
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Select project...</option>
                {(projects as any[]).map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Title</label>
              <input
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                placeholder="e.g. Add user authentication"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Prompt (Markdown)</label>
            <textarea
              value={newMd}
              onChange={e => setNewMd(e.target.value)}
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
              onClick={handleCreate}
              disabled={!newProjectId || !newTitle.trim() || !newMd.trim() || createPrompt.isPending}
              className="px-4 py-1.5 rounded-lg text-sm bg-green-600 hover:bg-green-500 text-white font-medium transition-colors disabled:opacity-50"
            >
              {createPrompt.isPending ? 'Creating...' : 'Create Prompt'}
            </button>
          </div>
        </div>
      )}

      {/* Fleet status strip */}
      {hasFleet && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-2.5 flex items-center gap-4">
          <span className="text-xs text-gray-500">Fleet:</span>
          {machines.map((m: any) => {
            const machineQueue = activeQueueEntries.filter((e: any) => e.target_machine_id === m.id);
            const isExecuting = machineQueue.some((e: any) => e.status === 'executing');
            return (
              <span key={m.id} className="flex items-center gap-1 text-xs">
                <span className={`w-1.5 h-1.5 rounded-full ${m.status === 'online' ? (isExecuting ? 'bg-blue-400 animate-pulse' : 'bg-green-400') : 'bg-gray-600'}`} />
                <span className={m.status === 'online' ? 'text-gray-300' : 'text-gray-600'}>{m.display_name}</span>
                {isExecuting && <span className="text-blue-400">executing</span>}
                {!isExecuting && machineQueue.length > 0 && <span className="text-gray-500">{machineQueue.length} queued</span>}
                {!isExecuting && machineQueue.length === 0 && m.status === 'online' && <span className="text-gray-600">idle</span>}
              </span>
            );
          })}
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

      {prompts.length === 0 ? (
        <div className="text-center py-16">
          <div className="text-4xl mb-3">&#9889;</div>
          <p className="text-gray-400 mb-2">No feature specs yet</p>
          <p className="text-sm text-gray-500">Open a project, select tasks, and generate a Claude Code prompt.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-gray-500 text-sm">
            {statusFilter !== 'all' || modeFilter !== 'all' ? 'No prompts match the current filters.' : 'All specs implemented!'}
          </p>
          {statusFilter === 'all' && completed.length > 0 && (
            <button onClick={() => setStatusFilter('completed')} className="text-xs text-indigo-400 hover:text-indigo-300 mt-2">
              Show implemented ({completed.length})
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((p: any) => (
            <div
              key={p.id}
              id={`prompt-${p.id}`}
              className={p.id === targetId ? 'ring-2 ring-indigo-500/60 rounded-lg' : undefined}
            >
              <PromptCard
                prompt={p}
                expanded={expandedId === p.id}
                onToggleExpand={() => setExpandedId(expandedId === p.id ? null : p.id)}
                showProject
                allPrompts={prompts}
                defaultMachineId={p.default_machine_id || undefined}
                canExecute={isSuperuser}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
