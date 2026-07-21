// Canonical env-var access for the fleet daemons: MARSHAL_* preferred,
// LAUNCHPAD_* accepted as a deprecated alias (the fleet scripts predate the
// rebrand and existing installs still export the old names).
const warned = new Set<string>();

function warnOnce(name: string): void {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(
    `[env] LAUNCHPAD_${name} is deprecated — rename it to MARSHAL_${name} (accepted for now).`
  );
}

/** Read MARSHAL_<name>, falling back to LAUNCHPAD_<name> (with a one-time deprecation warning). */
export function env(name: string, fallback?: string): string | undefined {
  const marshal = process.env[`MARSHAL_${name}`];
  if (marshal !== undefined && marshal !== '') return marshal;
  const legacy = process.env[`LAUNCHPAD_${name}`];
  if (legacy !== undefined && legacy !== '') {
    warnOnce(name);
    return legacy;
  }
  return fallback;
}
