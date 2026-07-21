// Developer mode landing (/dev): "What needs my decision right now?"
// Approval queue front and centre (oldest blocked agent first), fleet status
// and recent execution activity at the side. One primary action per screen —
// approving is it.

import { Link } from 'react-router-dom';
import { useExecutionQueue } from '../../hooks/useProjects';
import { ApprovalQueue } from './ApprovalQueue';
import { FleetStatusWidget } from './FleetStatusWidget';

const STATUS_TONE: Record<string, string> = {
  executing: 'text-green-400',
  picked_up: 'text-green-400',
  queued: 'text-amber-400',
  waiting_for_machine: 'text-amber-400',
  done: 'text-gray-500',
  synced: 'text-gray-500',
  committed: 'text-gray-400',
  error: 'text-red-400',
};

function RecentRuns() {
  const { data: queue = [] } = useExecutionQueue();
  const recent = (queue as any[]).slice(0, 6);

  return (
    <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px] bg-gray-700/40">🛠</span>
          <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Recent activity</h2>
        </div>
        <Link to="/agent-runs" className="text-[11px] text-gray-500 hover:text-gray-200 transition-colors">
          All runs →
        </Link>
      </div>
      {recent.length === 0 ? (
        <p className="text-[12px] text-gray-600">Queue is empty.</p>
      ) : (
        <ul className="space-y-1.5">
          {recent.map((e) => (
            <li key={e.id} className="flex items-center gap-2 min-w-0">
              <span className={`text-[10px] font-medium uppercase w-20 flex-shrink-0 ${STATUS_TONE[e.status] || 'text-gray-500'}`}>
                {e.status.replace(/_/g, ' ')}
              </span>
              <span className="text-[12px] text-gray-400 truncate flex-1">
                {e.project_icon || ''} {e.prompt_title || e.prompt_id}
              </span>
              <span className="text-[10px] text-gray-600 flex-shrink-0">{e.machine_name || ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DeveloperHome() {
  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
        <ApprovalQueue />
        <div className="space-y-5 lg:sticky lg:top-28">
          <FleetStatusWidget />
          <RecentRuns />
        </div>
      </div>
    </div>
  );
}
