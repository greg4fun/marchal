import { useEffect, useState } from 'react';
import { useActiveTask, formatElapsed } from '../../hooks/useActiveTask';
import { useUpdateTask, useCaptureInbox } from '../../hooks/useProjects';
import { triggerCelebration } from './CelebrationBurst';

export function RightNowBar() {
  const { active, clear } = useActiveTask();
  const updateTask = useUpdateTask();
  const captureInbox = useCaptureInbox();
  const [elapsed, setElapsed] = useState(() => (active ? Date.now() - active.startedAt : 0));
  const [dumping, setDumping] = useState(false);
  const [dumpText, setDumpText] = useState('');

  useEffect(() => {
    if (!active) return;
    setElapsed(Date.now() - active.startedAt);
    const id = setInterval(() => setElapsed(Date.now() - active.startedAt), 1000);
    return () => clearInterval(id);
  }, [active]);

  if (!active) {
    return (
      <div className="rounded-xl border border-dashed border-gray-700 bg-gray-900/30 px-4 py-3 text-center text-xs text-gray-500">
        Nothing active right now &middot; Click <span className="text-indigo-400">&#9654; Start</span> on a card to focus on one thing.
      </div>
    );
  }

  async function handleDone() {
    if (!active) return;
    const rect = document.getElementById('right-now-done-btn')?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.top + rect.height / 2 : 120;
    try {
      await updateTask.mutateAsync({ id: active.id, status: 'done' });
      triggerCelebration(cx, cy);
    } catch (e) {
      console.error('Failed to mark active task done', e);
    }
    clear();
  }

  function handlePark() {
    clear();
  }

  async function handleDump() {
    if (!dumpText.trim()) { setDumping(false); return; }
    await captureInbox.mutateAsync({ content: dumpText.trim() });
    setDumpText('');
    setDumping(false);
  }

  return (
    <div className="rounded-xl border border-indigo-500/40 bg-gradient-to-r from-indigo-950/60 via-gray-900 to-gray-900 px-3 sm:px-4 py-3 animate-now-glow">
      <div className="flex items-center gap-3">
        <div className="flex-shrink-0">
          <div className="text-[9px] uppercase tracking-widest text-indigo-300 font-semibold">Now</div>
          <div className="text-lg sm:text-xl font-mono tabular-nums text-white font-bold leading-tight">
            {formatElapsed(elapsed)}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm sm:text-base font-semibold text-white truncate" title={active.title}>
            {active.title}
          </div>
          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-gray-400">
            {active.projectIcon && <span>{active.projectIcon}</span>}
            {active.projectName && <span className="truncate max-w-[120px]">{active.projectName}</span>}
            {active.areaName && (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: active.areaColor || '#6366f1' }} />
                {active.areaName}
              </span>
            )}
            {active.priority && active.priority !== 'medium' && (
              <span className="uppercase">{active.priority}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            id="right-now-done-btn"
            onClick={handleDone}
            disabled={updateTask.isPending}
            className="px-3 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-white text-xs font-bold transition-colors disabled:opacity-50"
            title="Mark complete"
          >
            <span className="hidden sm:inline">&#10003; Done</span>
            <span className="sm:hidden">&#10003;</span>
          </button>
          <button
            onClick={handlePark}
            className="px-2.5 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-medium transition-colors"
            title="Park (stop timer, keep task)"
          >
            <span className="hidden sm:inline">&#9208; Park</span>
            <span className="sm:hidden">&#9208;</span>
          </button>
          <button
            onClick={() => { setDumping(true); setDumpText(''); }}
            className="px-2.5 py-2 rounded-lg bg-amber-600/80 hover:bg-amber-500 text-white text-xs font-medium transition-colors"
            title="Brain dump (capture thought to inbox without leaving)"
          >
            <span className="hidden sm:inline">&#129504; Dump</span>
            <span className="sm:hidden">&#129504;</span>
          </button>
        </div>
      </div>
      {dumping && (
        <div className="mt-2 flex items-center gap-2">
          <input
            autoFocus
            value={dumpText}
            onChange={e => setDumpText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') handleDump();
              if (e.key === 'Escape') { setDumping(false); setDumpText(''); }
            }}
            placeholder="Park this thought to inbox..."
            className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-amber-500 border border-amber-500/30"
          />
          <button
            onClick={handleDump}
            className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
