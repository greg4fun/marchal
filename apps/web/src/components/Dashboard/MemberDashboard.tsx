import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, authApi } from '../../lib/api';

export function MemberDashboard() {
  const [projects, setProjects] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.getDashboardSummary().then((d: any) => setProjects(d.projects || [])).catch(() => setProjects([])),
      authApi.myInvitations().then(r => setInvites(Array.isArray(r) ? r : [])).catch(() => setInvites([])),
    ]).finally(() => setLoading(false));
  }, []);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-white">Your Projects</h1>

      {invites.length > 0 && (
        <Link to="/invitations" className="block bg-indigo-600/15 border border-indigo-500/30 rounded-xl px-4 py-3 text-indigo-300 hover:bg-indigo-600/25 transition-colors">
          You have {invites.length} pending project invitation{invites.length > 1 ? 's' : ''} → review
        </Link>
      )}

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : projects.length === 0 ? (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center">
          <p className="text-gray-400">You don't have access to any projects yet.</p>
          <p className="text-gray-600 text-sm mt-1">When someone invites you, it'll appear under your avatar menu → Invitations.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map(p => (
            <Link key={p.id} to={`/project/${p.slug}`}
              className="bg-gray-900 border border-gray-800 rounded-xl p-5 hover:border-gray-700 transition-colors">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{p.icon || '🚀'}</span>
                <div className="min-w-0">
                  <div className="text-white font-semibold truncate">{p.name}</div>
                  <div className="text-gray-500 text-xs capitalize">{p.status}</div>
                </div>
              </div>
              {p.tagline && <p className="text-gray-400 text-sm mt-3 line-clamp-2">{p.tagline}</p>}
              <div className="flex gap-3 mt-4 text-xs text-gray-500">
                <span>{p.completed_task_count || 0}/{p.task_count || 0} tasks</span>
                {p.note_count ? <span>{p.note_count} notes</span> : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
