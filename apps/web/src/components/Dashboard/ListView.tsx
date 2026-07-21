import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDashboard } from '../../hooks/useProjects';
import { StatusBadge } from '../Shared/StatusBadge';
import { getHealthColor, formatDaysAgo } from '../../lib/health';

type SortField = 'name' | 'status' | 'last_activity_at' | 'created_at' | 'task_count';

export function ListView() {
  const { data, isLoading } = useDashboard();
  const [sortField, setSortField] = useState<SortField>('last_activity_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  const projects = [...(data?.projects || [])].sort((a: any, b: any) => {
    let cmp = 0;
    if (sortField === 'name') cmp = a.name.localeCompare(b.name);
    else if (sortField === 'status') cmp = a.status.localeCompare(b.status);
    else if (sortField === 'task_count') cmp = (a.task_count || 0) - (b.task_count || 0);
    else cmp = new Date(a[sortField]).getTime() - new Date(b[sortField]).getTime();
    return sortDir === 'desc' ? -cmp : cmp;
  });

  function toggleSort(field: SortField) {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortDir('desc'); }
  }

  const SortHeader = ({ field, children }: { field: SortField; children: string }) => (
    <th
      className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:text-gray-300"
      onClick={() => toggleSort(field)}
    >
      {children} {sortField === field && (sortDir === 'asc' ? '↑' : '↓')}
    </th>
  );

  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-x-auto">
      <table className="w-full min-w-[480px]">
        <thead className="border-b border-gray-800">
          <tr>
            <SortHeader field="name">Project</SortHeader>
            <SortHeader field="status">Status</SortHeader>
            <SortHeader field="task_count">Tasks</SortHeader>
            <SortHeader field="last_activity_at">Last Active</SortHeader>
            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:text-gray-300 hidden sm:table-cell" onClick={() => toggleSort('created_at')}>
              Created {sortField === 'created_at' && (sortDir === 'asc' ? '↑' : '↓')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800/50">
          {projects.map((p: any) => {
            const health = getHealthColor(p.last_activity_at);
            return (
              <tr key={p.id} className="hover:bg-gray-800/30 transition-colors">
                <td className="px-3 sm:px-4 py-3">
                  <Link to={`/project/${p.slug}`} className="flex items-center gap-2 hover:text-indigo-400">
                    <span>{p.icon}</span>
                    <span className="font-medium text-white text-sm sm:text-base">{p.name}</span>
                  </Link>
                </td>
                <td className="px-3 sm:px-4 py-3"><StatusBadge status={p.status} /></td>
                <td className="px-3 sm:px-4 py-3 text-sm text-gray-400">
                  {p.completed_task_count}/{p.task_count}
                </td>
                <td className="px-3 sm:px-4 py-3">
                  <span className="text-sm font-medium" style={{ color: health.color }}>
                    {formatDaysAgo(health.days)}
                  </span>
                </td>
                <td className="px-4 py-3 text-sm text-gray-500 hidden sm:table-cell">
                  {new Date(p.created_at).toLocaleDateString()}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
