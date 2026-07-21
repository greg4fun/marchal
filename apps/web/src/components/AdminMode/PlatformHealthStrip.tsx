// Platform health at a glance — fleet, queue depth, approvals, inbox, and
// registry violations. Top strip of the Admin wall; Admin's Now/Next source.

import { useMemo } from 'react';
import {
  useMachines, useExecutionQueue, useTerminalApprovals, useInboxCount,
} from '../../hooks/useProjects';
import { MODES, resolveRoutes } from '../../modes/registry';
import { COMPONENT_CATALOG } from '../../modes/componentCatalog';
import { validateModes } from '../../modes/validate';

const ACTIVE_STATUSES = new Set(['queued', 'waiting_for_machine', 'picked_up', 'executing']);

function Stat({ label, value, tone }: { label: string; value: string | number; tone: 'ok' | 'warn' | 'bad' }) {
  const color = tone === 'ok' ? 'text-green-400' : tone === 'warn' ? 'text-amber-400' : 'text-red-400';
  return (
    <div className="flex-1 min-w-[120px] bg-gray-900/70 border border-gray-800 rounded-xl px-3.5 py-2.5">
      <div className={`text-lg font-bold ${color}`}>{value}</div>
      <div className="text-[10px] text-gray-500 uppercase tracking-wide">{label}</div>
    </div>
  );
}

export function PlatformHealthStrip() {
  const { data: machines = [] } = useMachines();
  const { data: queue = [] } = useExecutionQueue();
  const { data: approvals = [] } = useTerminalApprovals();
  const { data: inboxData } = useInboxCount();

  const { violations } = useMemo(
    () => validateModes(MODES, COMPONENT_CATALOG, resolveRoutes),
    [],
  );

  const online = (machines as any[]).filter((m) => m.status === 'online').length;
  const total = (machines as any[]).length;
  const active = (queue as any[]).filter((e) => ACTIVE_STATUSES.has(e.status)).length;
  const errored = (queue as any[]).filter((e) => e.status === 'error').length;

  return (
    <div className="flex flex-wrap gap-2.5">
      <Stat label="machines online" value={`${online}/${total}`} tone={total > 0 && online === total ? 'ok' : online > 0 ? 'warn' : 'bad'} />
      <Stat label="queue active" value={active} tone={active > 0 ? 'warn' : 'ok'} />
      <Stat label="queue errors" value={errored} tone={errored > 0 ? 'bad' : 'ok'} />
      <Stat label="approvals waiting" value={(approvals as any[]).length} tone={(approvals as any[]).length > 0 ? 'warn' : 'ok'} />
      <Stat label="inbox unprocessed" value={inboxData?.count ?? 0} tone={(inboxData?.count ?? 0) > 10 ? 'warn' : 'ok'} />
      <Stat label="registry violations" value={violations.length} tone={violations.length > 0 ? 'bad' : 'ok'} />
    </div>
  );
}
