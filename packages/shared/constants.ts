export const PROJECT_STATUSES = [
  { value: 'idea', label: 'Idea', color: '#a78bfa' },
  { value: 'exploring', label: 'Exploring', color: '#60a5fa' },
  { value: 'building', label: 'Building', color: '#34d399' },
  { value: 'launched', label: 'Launched', color: '#22c55e' },
  { value: 'paused', label: 'Paused', color: '#fbbf24' },
  { value: 'abandoned', label: 'Abandoned', color: '#9ca3af' },
  { value: 'parked', label: 'Parked', color: '#94a3b8' },
  { value: 'hidden', label: 'Hidden', color: '#4b5563' },
] as const;

export const TASK_PRIORITIES = [
  { value: 'critical', label: 'Critical', color: '#ef4444' },
  { value: 'high', label: 'High', color: '#f97316' },
  { value: 'medium', label: 'Medium', color: '#fbbf24' },
  { value: 'low', label: 'Low', color: '#60a5fa' },
  { value: 'someday', label: 'Someday', color: '#9ca3af' },
] as const;

export const PROJECT_ICONS = [
  '🚀', '💡', '🔥', '⚡', '🎯', '🛠️', '📱', '🌐', '🤖', '📊',
  '🎨', '🔬', '💰', '🏗️', '🧪', '📡', '🎮', '🧠', '💎', '🌟',
];

export const PROJECT_COLORS = [
  '#6366f1', '#8b5cf6', '#a855f7', '#d946ef',
  '#ec4899', '#f43f5e', '#ef4444', '#f97316',
  '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1',
];

export function getHealthColor(lastActivityAt: string): { color: string; label: string; urgency: number; days: number } {
  const days = Math.floor((Date.now() - new Date(lastActivityAt).getTime()) / 86400000);
  if (days <= 3) return { color: '#22c55e', label: 'Active', urgency: 0, days };
  if (days <= 7) return { color: '#f59e0b', label: 'Cooling', urgency: 1, days };
  if (days <= 14) return { color: '#f97316', label: 'Stalling', urgency: 2, days };
  if (days <= 30) return { color: '#ef4444', label: 'Neglected', urgency: 3, days };
  return { color: '#9ca3af', label: 'Abandoned?', urgency: 4, days };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 60);
}
