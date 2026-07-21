export function getHealthColor(lastActivityAt: string) {
  const days = Math.floor((Date.now() - new Date(lastActivityAt).getTime()) / 86400000);
  if (days <= 3) return { color: '#22c55e', label: 'Active', urgency: 0, days };
  if (days <= 7) return { color: '#f59e0b', label: 'Cooling', urgency: 1, days };
  if (days <= 14) return { color: '#f97316', label: 'Stalling', urgency: 2, days };
  if (days <= 30) return { color: '#ef4444', label: 'Neglected', urgency: 3, days };
  return { color: '#9ca3af', label: 'Abandoned?', urgency: 4, days };
}

export function formatDaysAgo(days: number): string {
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days}d ago`;
}
