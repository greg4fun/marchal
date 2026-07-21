import { useEffect, useRef } from 'react';
import { useDocFreshness, useRequestDocRefresh } from '../../hooks/useProjects';

interface DocFreshnessRowProps {
  projectId: string;
  docRefreshPending?: number;
}

export function DocFreshnessRow({ projectId, docRefreshPending }: DocFreshnessRowProps) {
  const { data, isLoading } = useDocFreshness(projectId);
  const requestRefresh = useRequestDocRefresh();

  // Auto-request a refresh once per (project, mount) when docs are stale and nothing
  // is already queued. Non-blocking — the fleet agent picks it up on its next poll.
  const autoRequestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data) return;
    if (docRefreshPending) return;
    if (requestRefresh.isPending || requestRefresh.isSuccess) return;
    if (!data.is_stale) return;
    if (autoRequestedFor.current === projectId) return;
    autoRequestedFor.current = projectId;
    requestRefresh.mutate(projectId);
  }, [data, docRefreshPending, projectId, requestRefresh]);

  if (isLoading || !data) return null;

  const isPending = !!docRefreshPending || requestRefresh.isSuccess;
  const { is_stale, reason, last_documentation_update, latest_commit_at, last_doc_check_at, days_stale } = data;

  const statusLabel = isPending
    ? 'Refresh queued'
    : reason === 'no_git_info'
      ? 'No git activity yet'
      : reason === 'never_refreshed'
        ? 'Never refreshed'
        : is_stale
          ? `Stale${days_stale != null ? ` · ${days_stale}d` : ''}`
          : 'Fresh';
  const statusColor = isPending
    ? 'text-cyan-300'
    : reason === 'no_git_info'
      ? 'text-gray-500'
      : is_stale
        ? 'text-amber-300'
        : 'text-green-300';
  const dot = isPending
    ? 'bg-cyan-400 animate-pulse'
    : reason === 'no_git_info'
      ? 'bg-gray-600'
      : is_stale
        ? 'bg-amber-400'
        : 'bg-green-400';

  const tooltip = [
    last_documentation_update ? `Last refresh: ${new Date(last_documentation_update).toLocaleString()}` : 'Last refresh: never',
    latest_commit_at ? `Latest commit: ${new Date(latest_commit_at).toLocaleString()}` : 'No known commits',
    last_doc_check_at ? `Last check: ${new Date(last_doc_check_at).toLocaleString()}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="flex items-center gap-3 bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3" title={tooltip}>
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <span className="text-xs text-gray-500 whitespace-nowrap">Agent Knowledge:</span>
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`} />
        <span className={`text-sm font-medium ${statusColor}`}>{statusLabel}</span>
        <span className="text-[10px] text-gray-600 truncate hidden sm:inline">
          {last_documentation_update
            ? `refreshed ${new Date(last_documentation_update).toLocaleDateString()}`
            : latest_commit_at
              ? `latest commit ${new Date(latest_commit_at).toLocaleDateString()}`
              : 'awaiting fleet agent report'}
        </span>
      </div>
      <button
        onClick={() => requestRefresh.mutate(projectId)}
        disabled={requestRefresh.isPending || isPending}
        className="text-xs px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition-colors disabled:opacity-50 whitespace-nowrap"
      >
        {requestRefresh.isPending ? 'Queueing…' : isPending ? 'Queued' : is_stale ? 'Refresh now' : 'Force refresh'}
      </button>
    </div>
  );
}
