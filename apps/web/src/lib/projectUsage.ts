// Tracks how often each project is opened, client-side, so the List nav
// hover-popover can rank projects by "most used". There is no server-side
// usage counter, so we accumulate opens in localStorage keyed by project slug.

const KEY = 'launchpad-project-usage';

type UsageMap = Record<string, number>;

export function getProjectUsage(): UsageMap {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as UsageMap) : {};
  } catch {
    return {};
  }
}

export function recordProjectOpen(slug: string): void {
  if (!slug) return;
  try {
    const usage = getProjectUsage();
    usage[slug] = (usage[slug] || 0) + 1;
    localStorage.setItem(KEY, JSON.stringify(usage));
  } catch {
    // localStorage unavailable — ranking just falls back to recency.
  }
}
