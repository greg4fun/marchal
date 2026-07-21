// Fleet machine status — per-machine online dot + active queue depth.
// Aggregate-flagged widget; also grid-mountable on the Admin wall.

import { useMachines, useExecutionQueue } from '../../hooks/useProjects';

const ACTIVE_STATUSES = new Set(['queued', 'waiting_for_machine', 'picked_up', 'executing']);

export function FleetStatusWidget() {
  const { data: machines = [], isLoading } = useMachines();
  const { data: queue = [] } = useExecutionQueue();

  const activeByMachine = new Map<string, number>();
  for (const e of queue as any[]) {
    if (ACTIVE_STATUSES.has(e.status)) {
      activeByMachine.set(e.target_machine_id, (activeByMachine.get(e.target_machine_id) ?? 0) + 1);
    }
  }

  return (
    <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px] bg-green-500/15">🖥</span>
        <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Fleet</h2>
      </div>
      {isLoading ? (
        <p className="text-xs text-gray-500 animate-pulse">Pinging machines…</p>
      ) : (machines as any[]).length === 0 ? (
        <p className="text-[12px] text-gray-600">No machines registered.</p>
      ) : (
        <ul className="space-y-2">
          {(machines as any[]).map((m) => {
            const online = m.status === 'online';
            const active = activeByMachine.get(m.id) ?? 0;
            return (
              <li key={m.id} className="flex items-center gap-2.5">
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${online ? 'bg-green-400' : 'bg-gray-600'}`} />
                <span className={`text-[13px] flex-1 truncate ${online ? 'text-gray-200' : 'text-gray-500'}`}>
                  {m.display_name || m.hostname}
                </span>
                {active > 0 && (
                  <span className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded-full" style={{ background: 'var(--mode-accent)' }}>
                    {active} running
                  </span>
                )}
                {!online && <span className="text-[10px] text-gray-600 uppercase">offline</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
