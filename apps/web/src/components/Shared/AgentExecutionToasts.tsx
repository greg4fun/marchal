import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useExecutionQueue } from '../../hooks/useProjects';

interface Toast {
  id: string;
  promptTitle: string;
  machineName: string;
  status: 'queued' | 'executing' | 'done' | 'error';
  timestamp: number;
}

export function AgentExecutionToasts() {
  const { data: queueEntries = [] } = useExecutionQueue();
  const qc = useQueryClient();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const prevStatuses = useRef<Map<string, string>>(new Map());
  const initialized = useRef(false);

  useEffect(() => {
    const prev = prevStatuses.current;
    const next = new Map<string, string>();

    for (const entry of queueEntries) {
      next.set(entry.id, entry.status);
      const prevStatus = prev.get(entry.id);

      // Skip done entries on first load — only show active stuff
      if (!initialized.current && entry.status === 'done') continue;

      // New queued entry
      if (entry.status === 'queued' && prevStatus !== 'queued') {
        setToasts(t => {
          const filtered = t.filter(x => x.id !== entry.id);
          return [...filtered, {
            id: entry.id,
            promptTitle: (entry.prompt_title || 'Prompt').substring(0, 80),
            machineName: entry.machine_name || 'pending',
            status: 'queued' as const,
            timestamp: Date.now(),
          }];
        });
      }

      // New executing entry (wasn't tracked before, or transitioned to executing)
      if (entry.status === 'executing' && prevStatus !== 'executing') {
        setToasts(t => {
          const filtered = t.filter(x => x.id !== entry.id);
          return [...filtered, {
            id: entry.id,
            promptTitle: (entry.prompt_title || 'Prompt').substring(0, 80),
            machineName: entry.machine_name || 'unknown',
            status: 'executing',
            timestamp: Date.now(),
          }];
        });
      }

      // Completed (was executing or queued, now done)
      if (entry.status === 'done' && prevStatus && prevStatus !== 'done') {
        // A finished run may have closed out its linked tasks server-side
        // (PUT /execution-queue/:id) — refresh task views so they reflect it.
        qc.invalidateQueries({ queryKey: ['tasks'] });
        qc.invalidateQueries({ queryKey: ['tasks-with-children'] });
        qc.invalidateQueries({ queryKey: ['today-tasks'] });
        qc.invalidateQueries({ queryKey: ['dashboard'] });
        qc.invalidateQueries({ queryKey: ['command-prompts'] });
        setToasts(t => {
          const existing = t.find(x => x.id === entry.id);
          if (existing) {
            return t.map(x => x.id === entry.id ? { ...x, status: 'done' as const, timestamp: Date.now() } : x);
          }
          return [...t, {
            id: entry.id,
            promptTitle: (entry.prompt_title || 'Prompt').substring(0, 80),
            machineName: entry.machine_name || 'unknown',
            status: 'done' as const,
            timestamp: Date.now(),
          }];
        });
      }

      // Errored
      if (entry.status === 'error' && prevStatus && prevStatus !== 'error') {
        setToasts(t => t.map(x =>
          x.id === entry.id ? { ...x, status: 'error' as const, timestamp: Date.now() } : x
        ));
      }
    }

    prevStatuses.current = next;
    initialized.current = true;
  }, [queueEntries]);

  // Auto-dismiss done toasts after 8s, error after 15s, queued after 60s
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setToasts(t => t.filter(x =>
        x.status === 'executing' ||
        (x.status === 'queued' && now - x.timestamp < 60000) ||
        (x.status === 'done' && now - x.timestamp < 8000) ||
        (x.status === 'error' && now - x.timestamp < 15000)
      ));
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  function dismiss(id: string) {
    setToasts(t => t.filter(x => x.id !== id));
  }

  if (toasts.length === 0) return null;

  // Cap the stack at 3 visible toasts (most recent) with a "+N more" summary.
  const visibleToasts = toasts.slice(-3);
  const hiddenCount = toasts.length - visibleToasts.length;

  return (
    <div className="fixed top-20 right-4 z-50 space-y-2 max-w-sm">
      {visibleToasts.map(toast => (
        <div
          key={toast.id}
          className={`flex items-start gap-3 px-4 py-3 rounded-lg shadow-xl border backdrop-blur-sm transition-colors ${
            toast.status === 'queued'
              ? 'bg-gray-900/95 border-indigo-500/30'
              : toast.status === 'executing'
              ? 'bg-gray-900/95 border-amber-500/30'
              : toast.status === 'done'
              ? 'bg-gray-900/95 border-green-500/30'
              : 'bg-gray-900/95 border-red-500/30'
          }`}
        >
          {/* Status indicator */}
          <div className="flex-shrink-0 mt-0.5">
            {toast.status === 'queued' && (
              <span className="inline-block w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
            )}
            {toast.status === 'executing' && (
              <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            )}
            {toast.status === 'done' && (
              <span className="inline-block w-2 h-2 rounded-full bg-green-400" />
            )}
            {toast.status === 'error' && (
              <span className="inline-block w-2 h-2 rounded-full bg-red-400" />
            )}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-white truncate">{toast.promptTitle}</div>
            <div className="text-[10px] text-gray-400 mt-0.5">
              {toast.status === 'queued' && `Queued for ${toast.machineName}`}
              {toast.status === 'executing' && `Executing on ${toast.machineName}...`}
              {toast.status === 'done' && `Completed on ${toast.machineName} ✓`}
              {toast.status === 'error' && `Failed on ${toast.machineName}`}
            </div>
          </div>

          {/* Close button */}
          <button
            onClick={() => dismiss(toast.id)}
            className="flex-shrink-0 text-gray-500 hover:text-gray-300 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      ))}
      {hiddenCount > 0 && (
        <Link
          to="/agent-runs"
          className="block px-4 py-2 rounded-lg bg-gray-900/95 border border-gray-800 shadow-xl backdrop-blur-sm text-center text-[11px] text-gray-400 hover:text-white transition-colors"
        >
          +{hiddenCount} more — view all agent runs
        </Link>
      )}
    </div>
  );
}
