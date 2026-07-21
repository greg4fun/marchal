const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  idea: { label: 'Idea', className: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
  exploring: { label: 'Exploring', className: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  building: { label: 'Building', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  launched: { label: 'Launched', className: 'bg-green-500/20 text-green-300 border-green-500/30' },
  paused: { label: 'Paused', className: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30' },
  abandoned: { label: 'Abandoned', className: 'bg-gray-500/20 text-gray-400 border-gray-500/30' },
  parked: { label: 'Parked', className: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
  hidden: { label: 'Hidden', className: 'bg-gray-800/40 text-gray-600 border-gray-700/30' },
};

export function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.idea;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${config.className}`}>
      {config.label}
    </span>
  );
}
