import { useCompletedToday } from '../../hooks/useProjects';
import { useUpdateTask } from '../../hooks/useProjects';

function formatTime(iso: string): string {
  try {
    const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function DoneTodayStrip() {
  const { data, isLoading } = useCompletedToday();
  const updateTask = useUpdateTask();
  const tasks = data?.tasks || [];

  if (isLoading) return null;

  const count = tasks.length;
  const headerLine =
    count === 0
      ? "No completions yet today — pick one thing and start."
      : count === 1
      ? "1 done today · nice."
      : count < 4
      ? `${count} done today · keep going.`
      : `${count} done today · you're crushing it.`;

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-[9px] uppercase tracking-widest text-green-400 font-semibold">Done Today</span>
          <span className="text-xs text-gray-400">{headerLine}</span>
        </div>
        {count > 0 && (
          <span className="text-[10px] text-gray-600">↺ to undo</span>
        )}
      </div>
      {count === 0 ? (
        <div className="text-center py-2 text-[11px] text-gray-600">&#127919;</div>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {tasks.map((t: any) => (
            <div
              key={t.id}
              className="flex-shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-gray-800 border border-gray-700 max-w-[260px]"
              title={`"${t.title}" (completed ${formatTime(t.completed_at)})`}
            >
              <svg className="w-3 h-3 text-green-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              {t.focus_area_color && (
                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.focus_area_color }} />
              )}
              <span className="text-[11px] text-gray-200 truncate">{t.title}</span>
              <span className="text-[9px] text-gray-500 font-mono flex-shrink-0">{formatTime(t.completed_at)}</span>
              <button
                onClick={() => updateTask.mutate({ id: t.id, status: 'todo' })}
                className="p-1 rounded flex-shrink-0 text-gray-500 hover:text-amber-400 hover:bg-gray-700 transition-colors"
                title="Un-complete"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a4 4 0 014 4v4M3 10l4-4m-4 4l4 4" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
