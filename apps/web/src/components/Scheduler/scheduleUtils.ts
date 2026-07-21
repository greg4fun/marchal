import { SchedulerJob } from '../../hooks/useScheduler';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parseDbUtc(s: string): Date {
  return new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
}

export function parseRunOnDays(job: SchedulerJob): number[] {
  try {
    const d = JSON.parse(job.run_on_days || '[]');
    return Array.isArray(d) ? d : [];
  } catch { return []; }
}

export function humanizeSchedule(job: SchedulerJob): string {
  if (job.schedule_kind === 'interval') {
    const mins = job.interval_minutes || 60;
    const base = mins % 60 === 0 ? `Every ${mins / 60}h` : `Every ${mins}m`;
    return job.active_from && job.active_to ? `${base} (${job.active_from}–${job.active_to})` : base;
  }
  if (job.schedule_kind === 'daily') return `Daily at ${job.run_at_time || '??:??'}`;
  if (job.schedule_kind === 'weekly') {
    const days = parseRunOnDays(job).map(d => DAY_NAMES[d] || '?').join(', ');
    return `${days || '—'} at ${job.run_at_time || '??:??'}`;
  }
  return '—';
}

// Expand a job's occurrences between two instants, anchored on next_run_at.
// Interval jobs step forward naively (window clamping is approximated by
// skipping instants whose LOCAL wall clock falls outside the window — good
// enough for a preview timeline; the server owns the real computation).
export function expandOccurrences(job: SchedulerJob, from: Date, to: Date): Date[] {
  if (!job.enabled || !job.next_run_at) return [];
  const first = parseDbUtc(job.next_run_at);
  if (first.getTime() > to.getTime()) return [];
  const out: Date[] = [];

  if (job.schedule_kind === 'interval') {
    const stepMs = Math.max(1, job.interval_minutes || 60) * 60000;
    const windowOk = (d: Date) => {
      if (!job.active_from || !job.active_to) return true;
      const hm = d.getHours() * 60 + d.getMinutes();
      const [a, b] = [job.active_from, job.active_to].map(s => +s.slice(0, 2) * 60 + +s.slice(3, 5));
      return a >= b || (hm >= a && hm <= b);
    };
    for (let t = first.getTime(); t <= to.getTime() && out.length < 50; t += stepMs) {
      const d = new Date(t);
      if (t >= from.getTime() && windowOk(d)) out.push(d);
    }
    return out;
  }

  if (job.schedule_kind === 'daily') {
    for (let t = first.getTime(); t <= to.getTime() && out.length < 50; t += 24 * 3600 * 1000) {
      if (t >= from.getTime()) out.push(new Date(t));
    }
    return out;
  }

  if (job.schedule_kind === 'weekly') {
    const days = parseRunOnDays(job);
    for (let t = first.getTime(); t <= to.getTime() && out.length < 50; t += 24 * 3600 * 1000) {
      const d = new Date(t);
      if (t >= from.getTime() && days.includes(d.getDay())) out.push(d);
    }
    return out;
  }
  return out;
}

export interface Occurrence { job: SchedulerJob; at: Date; }

export function groupOccurrences(list: Occurrence[]): { label: string; items: Occurrence[] }[] {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const tomorrowStart = midnight.getTime() + 24 * 3600 * 1000;
  const dayAfterStart = tomorrowStart + 24 * 3600 * 1000;
  const buckets: { label: string; items: Occurrence[] }[] = [
    { label: 'Today', items: [] },
    { label: 'Tomorrow', items: [] },
    { label: 'This week', items: [] },
  ];
  for (const occ of [...list].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const t = occ.at.getTime();
    if (t < tomorrowStart) buckets[0].items.push(occ);
    else if (t < dayAfterStart) buckets[1].items.push(occ);
    else buckets[2].items.push(occ);
  }
  return buckets.filter(b => b.items.length > 0);
}

export function timeSince(dateStr?: string | null): string {
  if (!dateStr) return 'never';
  const diff = Date.now() - parseDbUtc(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export const JOB_TYPE_META: Record<string, { emoji: string; label: string }> = {
  prompt: { emoji: '🧠', label: 'Prompt run' },
  ai_news: { emoji: '📰', label: 'AI news digest' },
  chairman_checkin: { emoji: '🤵', label: 'Chairman check-in' },
  board_query: { emoji: '🏛', label: 'Board query' },
  board_meeting: { emoji: '🏛', label: 'Board meeting' },
};
