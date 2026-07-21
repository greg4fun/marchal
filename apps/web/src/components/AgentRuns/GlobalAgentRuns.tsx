import { useState } from 'react';
import { defaultTerminalUrl } from '../../lib/api';
import { Link } from 'react-router-dom';
import { useAgentRuns, useMachines, useExecutionQueue } from '../../hooks/useProjects';
import { BoardSessionTerminal } from '../Board/BoardPage';

const STATUS_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  running: { label: 'running', bg: 'bg-blue-500/20', text: 'text-blue-400' },
  completed: { label: 'completed', bg: 'bg-green-500/20', text: 'text-green-400' },
  failed: { label: 'failed', bg: 'bg-red-500/20', text: 'text-red-400' },
  timed_out: { label: 'timed out', bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
};

const DEFAULT_TERMINAL_URL = defaultTerminalUrl();

export function GlobalAgentRuns() {
  const [statusFilter, setStatusFilter] = useState('all');
  const { data: runs = [], isLoading } = useAgentRuns(
    statusFilter !== 'all' ? { status: statusFilter } : undefined
  );
  const { data: machines = [] } = useMachines();
  const { data: queueEntries = [] } = useExecutionQueue();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [terminalRunId, setTerminalRunId] = useState<string | null>(null);

  function getTerminalUrlForRun(run: any): string {
    // Find the execution queue entry for this run's prompt to get the machine
    const queueEntry = queueEntries.find((e: any) => e.prompt_id === run.prompt_id && e.status === 'executing');
    if (queueEntry?.target_machine_id) {
      const machine = machines.find((m: any) => m.id === queueEntry.target_machine_id);
      if (machine?.terminal_url) return machine.terminal_url;
    }
    // Fallback: find any online machine
    const onlineMachine = machines.find((m: any) => m.status === 'online' && m.terminal_url);
    return onlineMachine?.terminal_url || DEFAULT_TERMINAL_URL;
  }

  function getMachineNameForRun(run: any): string {
    const queueEntry = queueEntries.find((e: any) => e.prompt_id === run.prompt_id && e.status === 'executing');
    if (queueEntry?.target_machine_id) {
      const machine = machines.find((m: any) => m.id === queueEntry.target_machine_id);
      if (machine) return machine.display_name || machine.hostname;
    }
    return 'Fleet';
  }

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Agent Runs</h1>
          <p className="text-gray-400 text-sm mt-1">Autonomous prompt executions across all projects</p>
        </div>
        <span className="text-xs text-gray-500">{runs.length} runs</span>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2">
        {['all', 'running', 'completed', 'failed', 'timed_out'].map(s => (
          <button
            key={s}
            onClick={() => setStatusFilter(statusFilter === s ? 'all' : s)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              statusFilter === s
                ? 'bg-indigo-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
            }`}
          >
            {s === 'all' ? 'All' : s === 'timed_out' ? 'Timed Out' : s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      {runs.length === 0 ? (
        <div className="text-center py-16">
          <div className="text-4xl mb-3">&#129302;</div>
          <p className="text-gray-400 mb-2">No agent runs yet</p>
          <p className="text-sm text-gray-500">
            Approve auto-mode prompts and ensure fleet agents are running on your machines.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map((run: any) => {
            const badge = STATUS_BADGE[run.status] || STATUS_BADGE.running;
            const expanded = expandedId === run.id;
            const isRunning = run.status === 'running';
            const showTerminal = terminalRunId === run.id;
            const duration = run.duration_seconds
              ? run.duration_seconds < 60
                ? `${run.duration_seconds}s`
                : `${Math.round(run.duration_seconds / 60)}m`
              : null;

            return (
              <div
                key={run.id}
                className={`bg-gray-900 border rounded-lg overflow-hidden ${
                  isRunning ? 'border-blue-500/30'
                  : run.status === 'completed' ? 'border-green-500/20'
                  : 'border-gray-800'
                }`}
              >
                <div
                  className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
                  onClick={() => setExpandedId(expanded ? null : run.id)}
                >
                  <span className="text-gray-500 text-sm">{expanded ? '\u25BC' : '\u25B6'}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/project/${run.project_slug}`}
                        className="text-xs text-gray-500 hover:text-indigo-400 transition-colors"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {run.project_icon} {run.project_name}
                      </Link>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${badge.bg} ${badge.text}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-white truncate mt-0.5">
                      {run.prompt_title || 'Untitled prompt'}
                      {/* Trace: which prompt version this run executed (AI Operator) */}
                      {run.prompt_version != null && (
                        <span className="ml-1.5 text-[10px] font-mono font-bold px-1 py-px rounded align-middle" style={{ background: 'var(--mode-accent-soft)', color: 'var(--mode-accent-text)' }}>
                          v{run.prompt_version}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {new Date(run.started_at).toLocaleString()}
                      {duration && <span> &middot; {duration}</span>}
                    </div>
                  </div>
                  {isRunning && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setTerminalRunId(showTerminal ? null : run.id); if (!expanded) setExpandedId(run.id); }}
                      className={`p-1.5 rounded transition-colors ${showTerminal ? 'text-indigo-400 bg-indigo-500/10' : 'text-gray-500 hover:text-white'}`}
                      title="Watch live terminal"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </button>
                  )}
                </div>

                {expanded && (
                  <div className="border-t border-gray-800">
                    {showTerminal && isRunning && (
                      <div className="px-4 py-3 border-b border-gray-800/50">
                        <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Live Terminal · {getMachineNameForRun(run)}</div>
                        <BoardSessionTerminal
                          sessionName={run.project_slug}
                          terminalUrl={getTerminalUrlForRun(run)}
                          label={`${run.project_name} · ${getMachineNameForRun(run)}`}
                          sessionType="agent"
                        />
                      </div>
                    )}
                    {run.summary && (
                      <div className="px-4 py-3 border-b border-gray-800/50">
                        <div className="text-xs text-gray-500 uppercase tracking-wider mb-1">Summary</div>
                        <p className="text-sm text-gray-300">{run.summary}</p>
                      </div>
                    )}
                    {run.error_info && (
                      <div className="px-4 py-3 border-b border-gray-800/50 bg-red-500/5">
                        <div className="text-xs text-red-400 uppercase tracking-wider mb-1">Error</div>
                        <p className="text-sm text-red-300">{run.error_info}</p>
                      </div>
                    )}
                    {run.output ? (
                      <div className="px-4 py-3 bg-gray-950/50">
                        <div className="text-xs text-gray-500 uppercase tracking-wider mb-2">Terminal Output</div>
                        <pre className="text-[11px] text-gray-400 whitespace-pre-wrap font-mono leading-relaxed max-h-96 overflow-y-auto bg-[#0a0a0f] rounded-lg p-3 border border-gray-800">
                          {run.output}
                        </pre>
                      </div>
                    ) : (
                      <div className="px-4 py-3">
                        <p className="text-xs text-gray-600 italic">
                          {isRunning ? 'Click the terminal icon to watch live output.' : 'No output captured.'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
