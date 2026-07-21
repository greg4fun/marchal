import { getHealthColor, formatDaysAgo } from '../../lib/health';

export function HealthIndicator({ lastActivityAt }: { lastActivityAt: string }) {
  const health = getHealthColor(lastActivityAt);

  return (
    <div className="flex items-center gap-1.5" title={`${health.label} - ${formatDaysAgo(health.days)}`}>
      <div
        className="w-2.5 h-2.5 rounded-full"
        style={{ backgroundColor: health.color }}
      />
      <span className="text-xs font-medium" style={{ color: health.color }}>
        {formatDaysAgo(health.days)}
      </span>
    </div>
  );
}
