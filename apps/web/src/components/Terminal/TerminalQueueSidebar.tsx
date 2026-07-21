import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';

interface Prompt {
  id: string;
  title: string;
  prompt_md: string;
  status: string;
  execution_mode: string;
  task_ids: string;
  created_at: string;
  last_executed_at: string | null;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  energy_required: string;
}

interface ProjectInfo {
  id: string;
  slug: string;
  name?: string;
  icon?: string;
  auto_run?: number;
}

export function TerminalQueueSidebar({
  project,
  onExecuteText,
  onQueueText,
  canExecute,
  onClose,
}: {
  project: ProjectInfo;
  onExecuteText: (text: string) => void;
  onQueueText?: (text: string) => void;
  canExecute: boolean;
  onClose?: () => void;
}) {
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [autoRun, setAutoRun] = useState<number>(project.auto_run ?? 0);
  const [executing, setExecuting] = useState<string | null>(null);
  const qc = useQueryClient();

  useEffect(() => { setAutoRun(project.auto_run ?? 0); }, [project.auto_run]);

  const refresh = useCallback(() => {
    if (!project.id) return;
    fetch(`/api/projects/${project.id}/command-prompts`)
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setPrompts(data); })
      .catch(() => {});
    fetch(`/api/projects/${project.id}/tasks`)
      .then(r => r.json())
      .then((data: any) => { if (Array.isArray(data)) setTasks(data); })
      .catch(() => {});
  }, [project.id]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  const execute = useCallback((id: string, text: string) => {
    if (!canExecute) return;
    setExecuting(id);
    onExecuteText(text);
    setTimeout(() => setExecuting(null), 250);
  }, [canExecute, onExecuteText]);

  // Add to the terminal input without submitting (stack multiple tasks)
  const queue = useCallback((id: string, text: string) => {
    if (!canExecute || !onQueueText) return;
    setExecuting(id);
    onQueueText(text);
    setTimeout(() => setExecuting(null), 250);
  }, [canExecute, onQueueText]);

  // Once a task has been handed to the terminal, mark it done so it leaves the queue
  const markTaskDone = (id: string) => {
    fetch(`/api/tasks/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    }).then(() => {
      setTasks(prev => prev.map(t => t.id === id ? { ...t, status: 'done' } : t));
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['tasks-with-children'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['today-tasks'] });
    }).catch(() => {});
  };

  const toggleAutoRun = useCallback(() => {
    const next = autoRun ? 0 : 1;
    setAutoRun(next);
    fetch(`/api/projects/${project.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_run: next }),
    })
      .then(() => {
        qc.invalidateQueries({ queryKey: ['project'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
      })
      .catch(() => setAutoRun(autoRun));
  }, [autoRun, project.id, qc]);

  const markPromptExecuting = (id: string) => {
    fetch(`/api/command-prompts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'executing' }),
    }).then(() => {
      setPrompts(prev => prev.map(pr => pr.id === id ? { ...pr, status: 'executing' } : pr));
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
    }).catch(() => {});
  };

  const retryPrompt = (id: string) => {
    fetch(`/api/command-prompts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'under_review' }),
    }).then(() => {
      setPrompts(prev => prev.map(pr => pr.id === id ? { ...pr, status: 'under_review' } : pr));
      qc.invalidateQueries({ queryKey: ['command-prompts'] });
    }).catch(() => {});
  };

  const activePrompts = prompts.filter(p => p.status !== 'completed' && p.status !== 'executing' && p.status !== 'failed');
  const activeTasks = tasks.filter(t => t.status !== 'done');
  const executingPrompts = prompts.filter(p => p.status === 'executing');
  const failedPrompts = prompts.filter(p => p.status === 'failed');
  const completedPrompts = prompts.filter(p => p.status === 'completed');
  const panelItemCount = activePrompts.length + activeTasks.length;

  return (
    <div className="w-64 lg:w-72 bg-gray-900 border border-gray-800 border-l-0 overflow-y-auto flex-shrink-0">
      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Execute Queue</h3>
          {onClose && (
            <button
              onClick={onClose}
              className="text-gray-600 hover:text-gray-400 transition-colors"
              title="Hide queue"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Auto-run toggle */}
        <div className="flex items-center justify-between py-1.5 px-1 mb-1 rounded bg-gray-800/50">
          <div className="flex items-center gap-1.5">
            <svg className="w-3.5 h-3.5 text-cyan-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            <span className="text-[10px] text-gray-300 font-medium">Run Automatically</span>
          </div>
          <button
            onClick={toggleAutoRun}
            className={`relative w-7 h-3.5 rounded-full transition-colors ${autoRun ? 'bg-cyan-600' : 'bg-gray-700'}`}
          >
            <div className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-transform ${autoRun ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
          </button>
        </div>

        {/* Feature Specs */}
        {activePrompts.length > 0 && (
          <>
            <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold px-1">
              Feature Specs ({activePrompts.length})
            </div>
            {activePrompts.map(p => (
              <PromptItem
                key={p.id}
                prompt={p}
                executing={executing === p.id}
                canExecute={canExecute}
                onExecute={() => {
                  execute(p.id, p.prompt_md);
                  markPromptExecuting(p.id);
                }}
              />
            ))}
          </>
        )}

        {/* Tasks */}
        {activeTasks.length > 0 && (
          <>
            <div className={`text-[10px] text-gray-500 uppercase tracking-wider font-semibold px-1 ${activePrompts.length > 0 ? 'pt-2 border-t border-gray-800 mt-2' : ''}`}>
              Tasks ({activeTasks.length})
            </div>
            {activeTasks.map(t => (
              <TaskItem
                key={t.id}
                task={t}
                executing={executing === t.id}
                canExecute={canExecute}
                onExecute={() => {
                  execute(t.id, t.title);
                  markTaskDone(t.id);
                }}
                onQueue={onQueueText ? () => {
                  queue(t.id, t.title);
                  markTaskDone(t.id);
                } : undefined}
              />
            ))}
          </>
        )}

        {panelItemCount === 0 && (
          <p className="text-xs text-gray-600 py-4 text-center">
            No specs or tasks yet.<br />
            <Link to={`/project/${project.slug}`} className="text-indigo-400 hover:text-indigo-300">
              Open project
            </Link>
          </p>
        )}

        {/* Executing prompts */}
        {executingPrompts.length > 0 && (
          <div className="border-t border-gray-800 pt-2 mt-2">
            <p className="text-[10px] text-blue-400/80 uppercase tracking-wider mb-1 font-semibold">
              Executing ({executingPrompts.length})
            </p>
            {executingPrompts.map(p => (
              <div key={p.id} className="px-2 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-lg mb-1">
                <p className="text-xs text-blue-300 truncate">{p.title}</p>
                {p.last_executed_at && (
                  <p className="text-[10px] text-blue-400/60 mt-0.5">
                    started {new Date(p.last_executed_at).toLocaleTimeString()}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Failed prompts */}
        {failedPrompts.length > 0 && (
          <div className="border-t border-gray-800 pt-2 mt-2">
            <p className="text-[10px] text-red-400/80 uppercase tracking-wider mb-1 font-semibold">
              Failed ({failedPrompts.length})
            </p>
            {failedPrompts.map(p => (
              <div key={p.id} className="px-2 py-1.5 bg-red-500/10 border border-red-500/20 rounded-lg mb-1 flex items-center justify-between">
                <p className="text-xs text-red-300 truncate">{p.title}</p>
                <button
                  onClick={() => retryPrompt(p.id)}
                  className="text-[10px] text-amber-400 hover:text-amber-300 flex-shrink-0 ml-2"
                >
                  Retry
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Completed prompts */}
        {completedPrompts.length > 0 && (
          <div className="border-t border-gray-800 pt-2 mt-2">
            <p className="text-[10px] text-gray-600 uppercase tracking-wider mb-1">
              Implemented ({completedPrompts.length})
            </p>
            {completedPrompts.map(p => (
              <div
                key={p.id}
                className="px-2 py-1 text-xs text-gray-600 line-through truncate"
                title={p.last_executed_at ? `Last ran: ${new Date(p.last_executed_at).toLocaleString()}` : undefined}
              >
                {p.title}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Prompt item ───────────────────────────────────────────

function PromptItem({ prompt, executing, canExecute, onExecute }: {
  prompt: Prompt;
  executing: boolean;
  canExecute: boolean;
  onExecute: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isAuto = prompt.execution_mode === 'auto';

  const taskCount = (() => {
    try { return JSON.parse(prompt.task_ids || '[]').length; }
    catch { return 0; }
  })();

  return (
    <div className="bg-gray-800/50 border border-gray-700/50 rounded-lg overflow-hidden">
      <div className="px-3 py-2 flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <button onClick={() => setExpanded(!expanded)} className="text-left w-full">
            <p className="text-xs font-medium text-gray-200 leading-tight line-clamp-2">
              {isAuto && prompt.status === 'approved' && (
                <svg className="w-3 h-3 inline mr-1 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              )}
              {prompt.title}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5">
              {taskCount} task{taskCount !== 1 ? 's' : ''} &middot; {new Date(prompt.created_at).toLocaleDateString()}
              {prompt.status === 'under_review' && <span className="ml-1 text-amber-400">review</span>}
              {prompt.status === 'approved' && <span className="ml-1 text-green-400">{isAuto ? 'auto' : 'approved'}</span>}
              {prompt.status === 'executing' && <span className="ml-1 text-blue-400">executing</span>}
              {prompt.status === 'failed' && <span className="ml-1 text-red-400">failed</span>}
            </p>
          </button>
        </div>
        {prompt.status !== 'executing' && prompt.status !== 'completed' && (
          <button
            onClick={onExecute}
            disabled={executing || !canExecute}
            className={`flex-shrink-0 px-2 py-1 rounded text-[10px] font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap flex items-center gap-1 ${
              prompt.status === 'approved' ? 'bg-green-600 hover:bg-green-500' : 'bg-red-600 hover:bg-red-500'
            }`}
            title={
              !canExecute
                ? 'Connect the terminal to execute'
                : prompt.status === 'approved'
                  ? `Execute ${isAuto ? 'auto' : 'manual'} prompt`
                  : 'Prompt is under review — approve first in Command Centre'
            }
          >
            {executing ? '...' : (
              <>
                {isAuto && prompt.status === 'approved' && (
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                )}
                Execute
              </>
            )}
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-gray-700/50 px-3 py-2">
          <pre className="text-[11px] text-gray-400 whitespace-pre-wrap font-mono leading-relaxed max-h-60 overflow-y-auto">
            {prompt.prompt_md}
          </pre>
        </div>
      )}
    </div>
  );
}

// ─── Task item ─────────────────────────────────────────────

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

function TaskItem({ task, executing, canExecute, onExecute, onQueue }: {
  task: Task;
  executing: boolean;
  canExecute: boolean;
  onExecute: () => void;
  onQueue?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-gray-800/30 border border-gray-700/30 rounded-lg overflow-hidden">
      <div className="flex items-start gap-2 px-2 py-1.5">
        <span className={`text-[9px] font-medium uppercase mt-0.5 ${PRIORITY_COLORS[task.priority] || 'text-gray-500'}`}>
          {task.priority?.slice(0, 3)}
        </span>
        <button
          onClick={() => setExpanded(!expanded)}
          className={`text-xs text-gray-300 flex-1 text-left hover:text-gray-100 transition-colors ${expanded ? 'whitespace-normal' : 'truncate'}`}
        >
          <span className="text-gray-500 mr-1 text-[10px]">{expanded ? '▼' : '▶'}</span>
          {task.title}
        </button>
        {onQueue && (
          <button
            onClick={onQueue}
            disabled={executing || !canExecute}
            className="flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors disabled:opacity-50"
            title={canExecute ? 'Add task to the terminal input without running — stack multiple tasks, then press Enter' : 'Connect the terminal to queue'}
          >
            +
          </button>
        )}
        <button
          onClick={onExecute}
          disabled={executing || !canExecute}
          className="flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-600 hover:bg-green-500 text-white transition-colors disabled:opacity-50"
          title={canExecute ? 'Send task to the terminal' : 'Connect the terminal to run'}
        >
          {executing ? '...' : 'Run'}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-gray-700/30 px-3 py-2">
          {task.description ? (
            <pre className="text-[11px] text-gray-400 whitespace-pre-wrap font-mono leading-relaxed max-h-60 overflow-y-auto">
              {task.description}
            </pre>
          ) : (
            <p className="text-[11px] text-gray-500 italic">No description</p>
          )}
        </div>
      )}
    </div>
  );
}
