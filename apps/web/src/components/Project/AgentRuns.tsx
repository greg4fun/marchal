import { useState } from 'react';
import { useAgentRuns } from '../../hooks/useProjects';

const STATUS_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  running: { label: 'running', bg: 'bg-blue-500/20', text: 'text-blue-400' },
  completed: { label: 'completed', bg: 'bg-green-500/20', text: 'text-green-400' },
  failed: { label: 'failed', bg: 'bg-red-500/20', text: 'text-red-400' },
  timed_out: { label: 'timed out', bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
};

export function AgentRuns({ projectId }: { projectId: string }) {
  const { data: runs = [], isLoading } = useAgentRuns({ project_id: projectId });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  if (isLoading) return <div className="text-gray-500">Loading...</div>;

  const filtered = statusFilter === 'all' ? runs : runs.filter((r: any) => r.status === statusFilter);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">Agent Runs</h3>
        <span className="text-xs text-gray-500">
          {statusFilter === 'all' ? `${runs.length} total` : `${filtered.length} of ${runs.length}`}
        </span>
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

      {runs.length === 0 && (
        <div className="text-center py-12">
          <div className="text-4xl mb-3">&#129302;</div>
          <p className="text-gray-400 mb-2">No agent runs yet</p>
          <p className="text-sm text-gray-500">Enable auto-run and approve prompts to start autonomous execution.</p>
        </div>
      )}

      {filtered.length === 0 && runs.length > 0 && (
        <div className="text-center py-8">
          <p className="text-sm text-gray-500">No {statusFilter === 'timed_out' ? 'timed out' : statusFilter} runs</p>
        </div>
      )}

      {filtered.map((run: any) => (
        <RunCard
          key={run.id}
          run={run}
          expanded={expandedId === run.id}
          onToggle={() => setExpandedId(expandedId === run.id ? null : run.id)}
        />
      ))}
    </div>
  );
}

function RunCard({ run, expanded, onToggle }: { run: any; expanded: boolean; onToggle: () => void }) {
  const badge = STATUS_BADGE[run.status] || STATUS_BADGE.running;
  const duration = run.duration_seconds
    ? run.duration_seconds < 60
      ? `${run.duration_seconds}s`
      : `${Math.round(run.duration_seconds / 60)}m`
    : null;

  return (
    <div className={`bg-gray-900 border rounded-lg overflow-hidden ${
      run.status === 'running' ? 'border-blue-500/30'
      : run.status === 'completed' ? 'border-green-500/20'
      : run.status === 'failed' || run.status === 'timed_out' ? 'border-red-500/30'
      : 'border-gray-800'
    }`}>
      <div
        className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
        onClick={onToggle}
      >
        <span className="text-gray-500 text-sm">{expanded ? '\u25BC' : '\u25B6'}</span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-white truncate">
            {run.prompt_title || 'Untitled prompt'}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-2">
            <span>{new Date(run.started_at).toLocaleString()}</span>
            {duration && <span>&middot; {duration}</span>}
            <span className={`px-1.5 py-0.5 rounded text-[10px] ${badge.bg} ${badge.text}`}>
              {badge.label}
            </span>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-gray-800">
          {/* Summary */}
          {run.summary && (
            <div className="px-4 py-3 border-b border-gray-800/50">
              <div className="text-xs text-gray-500 uppercase tracking-wider mb-1">Summary</div>
              <p className="text-sm text-gray-300">{run.summary}</p>
            </div>
          )}

          {/* Error info */}
          {run.error_info && (
            <div className="px-4 py-3 border-b border-gray-800/50 bg-red-500/5">
              <div className="text-xs text-red-400 uppercase tracking-wider mb-1">Error</div>
              <p className="text-sm text-red-300">{run.error_info}</p>
            </div>
          )}

          {/* Token estimate placeholder */}
          <div className="px-4 py-2 border-b border-gray-800/50 flex items-center justify-between">
            <span className="text-xs text-gray-600">Token estimate</span>
            <span className="text-xs text-gray-600">{run.token_estimate || '—'}</span>
          </div>

          {/* Terminal output */}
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
                {run.status === 'running' ? 'Output will appear when the run completes.' : 'No output captured.'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
