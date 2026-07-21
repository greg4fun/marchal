// Notification scoping for inline toast surfaces (spec §4.5): the execution
// toasts render only when 'agent-activity' is live for the current mode (or
// quiet-other-modes is off). Counts keep flowing regardless — the queue hook
// is also consumed by useModeNotifications, so unmounting the toasts loses
// nothing. On remount AgentExecutionToasts suppresses stale done-toasts by
// design (its initialized guard) — do not "fix" that.

import { AgentExecutionToasts } from '../components/Shared/AgentExecutionToasts';

export function ModeScopedToasts({ live }: { live: boolean }) {
  return live ? <AgentExecutionToasts /> : null;
}
