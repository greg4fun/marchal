// Which fleet machine is the BROWSER physically on?
//
// "Machine I'm on" (browser presence) is deliberately distinct from "machine
// the project's code is on" (project.default_machine_id). Executions are pinned
// server-side to the code machine; this module only routes and labels
// terminals: when you sit at the project's own machine the terminal connects to
// localhost (fast, no LAN/cert hops), otherwise it goes to that machine's
// terminal_url.
//
// Detection is data-driven so nothing deployment-specific is hardcoded: the
// local terminal server reports the same identity env the fleet agent
// registers with (falling back to the OS hostname), and we match it against
// the machines table.

export type LocalIdentity = {
  service: string;
  machine_hostname: string | null;
  machine_name: string | null;
  os_hostname: string;
};

type MachineLike = { id: string; hostname?: string | null; display_name?: string | null };

// One probe per (page load, url). The result is stable for a session — you
// don't change which physical machine the browser is on without a reload.
const probeCache = new Map<string, Promise<LocalIdentity | null>>();

export function probeLocalIdentity(localTerminalUrl: string): Promise<LocalIdentity | null> {
  const httpUrl = localTerminalUrl
    .replace(/^wss:\/\//, 'https://')
    .replace(/^ws:\/\//, 'http://')
    .replace(/\/+$/, '');
  let p = probeCache.get(httpUrl);
  if (!p) {
    p = (async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1500);
        const res = await fetch(`${httpUrl}/identity`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        return data?.service === 'marshal-terminal' || data?.service === 'launchpad-terminal' /* legacy */ ? (data as LocalIdentity) : null;
      } catch {
        // No local terminal server answering — browser is not on a fleet
        // machine (phone, other laptop), or the self-signed cert isn't
        // accepted yet. Either way: treat as "not local".
        return null;
      }
    })();
    probeCache.set(httpUrl, p);
  }
  return p;
}

// Match the probed identity against the machines table. Prefers the pinned
// MACHINE_HOSTNAME the fleet agent registers with; falls back to the OS
// hostname and display name so manually-launched terminal servers still match.
export function matchMachineId(identity: LocalIdentity | null, machines: MachineLike[]): string | null {
  if (!identity) return null;
  const names = [identity.machine_hostname, identity.os_hostname, identity.machine_name]
    .filter(Boolean)
    .map(s => String(s).toLowerCase());
  const hit = machines.find(m =>
    names.includes(String(m.hostname || '').toLowerCase()) ||
    names.includes(String(m.display_name || '').toLowerCase())
  );
  return hit?.id || null;
}
