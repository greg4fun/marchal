import { useActivity } from '../../hooks/useProjects';

const ACTION_ICONS: Record<string, string> = {
  project_created: '🎉',
  project_updated: '✏️',
  task_added: '📋',
  task_completed: '✅',
  task_updated: '📋',
  note_added: '📝',
  voice_transcribed: '🎤',
  commit_detected: '💻',
  spec_updated: '📄',
};

export function ActivityTimeline({ projectId }: { projectId: string }) {
  const { data: activities = [], isLoading } = useActivity(projectId);

  if (isLoading) return <div className="text-gray-500">Loading activity...</div>;

  if (activities.length === 0) {
    return <p className="text-center text-gray-600 py-8">No activity yet.</p>;
  }

  return (
    <div className="space-y-1">
      {activities.map((activity: any) => (
        <div key={activity.id} className="flex items-start gap-3 py-2 px-3 rounded-lg hover:bg-gray-900/50">
          <span className="text-sm mt-0.5">{ACTION_ICONS[activity.action] || '📌'}</span>
          <div className="flex-1 min-w-0">
            <span className="text-sm text-gray-300">{formatAction(activity.action)}</span>
            {activity.detail && (
              <span className="text-sm text-gray-500 ml-1 truncate">— {activity.detail}</span>
            )}
          </div>
          <span className="text-xs text-gray-600 whitespace-nowrap">
            {formatTimeAgo(activity.created_at)}
          </span>
        </div>
      ))}
    </div>
  );
}

function formatAction(action: string): string {
  return action.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatTimeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
