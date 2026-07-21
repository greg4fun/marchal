import { useState } from 'react';
import { useAgentContext, useResetAgentContext } from '../../hooks/useProjects';

export function AgentContext({ projectId }: { projectId: string }) {
  const { data: ctx, isLoading } = useAgentContext(projectId);
  const resetContext = useResetAgentContext();
  const [expanded, setExpanded] = useState(false);

  if (isLoading) return null;
  if (!ctx || (!ctx.summary && !ctx.pending_work && ctx.files_modified === '[]')) {
    return (
      <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-4">
        <h3 className="text-sm font-semibold text-gray-400">Agent Context</h3>
        <p className="text-xs text-gray-600 mt-1">No agent context yet. It will be created after the first agent run completes.</p>
      </div>
    );
  }

  let files: string[] = [];
  try { files = JSON.parse(ctx.files_modified || '[]'); } catch {}

  return (
    <div className="bg-gray-900/50 border border-gray-800 rounded-lg overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-800/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
          <h3 className="text-sm font-semibold text-white">Agent Context</h3>
          {ctx.pending_work && ctx.pending_work !== 'none' && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">has pending work</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {ctx.updated_at && (
            <span className="text-[10px] text-gray-600">
              {new Date(ctx.updated_at).toLocaleString()}
            </span>
          )}
          <span className="text-gray-500 text-sm">{expanded ? '▼' : '▶'}</span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-800 px-4 py-3 space-y-3">
          {/* Summary */}
          {ctx.summary && (
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1">Current State</div>
              <p className="text-sm text-gray-300 whitespace-pre-wrap">{ctx.summary}</p>
            </div>
          )}

          {/* Pending work */}
          {ctx.pending_work && ctx.pending_work !== 'none' && (
            <div>
              <div className="text-[10px] text-amber-400/80 uppercase tracking-wider font-semibold mb-1">Pending Work</div>
              <p className="text-sm text-amber-300/80 whitespace-pre-wrap">{ctx.pending_work}</p>
            </div>
          )}

          {/* Recently modified files */}
          {files.length > 0 && (
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1">
                Recently Modified Files ({files.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {files.map((f, i) => (
                  <span key={i} className="text-[11px] font-mono text-gray-400 bg-gray-800 px-1.5 py-0.5 rounded">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Work history */}
          {ctx.work_history_summary && (
            <div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-1">Work History</div>
              <pre className="text-[11px] text-gray-500 whitespace-pre-wrap font-mono max-h-32 overflow-y-auto">
                {ctx.work_history_summary}
              </pre>
            </div>
          )}

          {/* Reset button */}
          <div className="border-t border-gray-800 pt-2 flex justify-end">
            <button
              onClick={() => {
                if (confirm('Reset agent context? The agent will start fresh with no memory of previous runs.')) {
                  resetContext.mutate(projectId);
                }
              }}
              className="text-xs text-gray-500 hover:text-red-400 transition-colors"
            >
              Reset Context
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
