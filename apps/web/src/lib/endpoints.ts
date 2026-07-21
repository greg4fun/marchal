// Per-project local dev + production endpoint helpers.
//
// Local dev servers run on a STABLE, deterministic high port derived from the
// project slug (20000–29999) so the "Open Local" URL is bookmarkable and avoids
// the common ports marshal's own infra already uses (3000 xterm, 5173 Vite,
// 8080/8443 code-server, 8787 API). The user starts their dev server on this
// port; marshal only surfaces it.
//
// Keep this hash in sync with the copy in apps/web/functions/api/[[route]].ts
// (portForSlug), which stamps local_port at project creation.
export function portForSlug(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return 20000 + (h % 10000); // 20000–29999, stable per slug
}

export function localPortForProject(project: { slug: string; local_port?: number | null }): number {
  return project.local_port ?? portForSlug(project.slug);
}

// Resolve the LAN host for a project's local server. Prefer the reported LAN IP
// of the project's execution-target machine (machines.ip_address, sent by the
// fleet agent's heartbeat); fall back to any online machine, then to the host
// the dashboard is being served from.
export function localHostForProject(
  project: { default_machine_id?: string | null },
  machines: any[],
): string {
  const target =
    machines.find((m) => m.id === project.default_machine_id) ||
    machines.find((m) => m.status === 'online') ||
    machines[0];
  return target?.ip_address || window.location.hostname || 'localhost';
}

// The auto-detected local URL (machine LAN IP + hashed port), ignoring any
// manual override — used as the placeholder/default in the editor.
export function autoLocalUrlForProject(
  project: { slug: string; local_port?: number | null; default_machine_id?: string | null },
  machines: any[],
): string {
  return `http://${localHostForProject(project, machines)}:${localPortForProject(project)}`;
}

// The effective local URL: a manual override (project.local_url) if set,
// otherwise the auto-detected URL.
export function localUrlForProject(
  project: { slug: string; local_port?: number | null; default_machine_id?: string | null; local_url?: string | null },
  machines: any[],
): string {
  const manual = (project.local_url || '').trim();
  return manual || autoLocalUrlForProject(project, machines);
}
