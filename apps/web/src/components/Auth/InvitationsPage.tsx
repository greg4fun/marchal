import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../../lib/api';

export function InvitationsPage() {
  const [invites, setInvites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const navigate = useNavigate();

  async function load() {
    setLoading(true);
    try { setInvites(await authApi.myInvitations()); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function accept(id: string, slug: string) {
    try { await authApi.acceptInvitation(id); navigate(`/project/${slug}`); }
    catch (e: any) { setErr(e.message); }
  }
  async function decline(id: string) {
    try { await authApi.declineInvitation(id); load(); }
    catch (e: any) { setErr(e.message); }
  }

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-bold text-white">Project Invitations</h1>
      {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{err}</p>}
      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : invites.length === 0 ? (
        <p className="text-gray-500">No pending invitations.</p>
      ) : (
        <div className="space-y-3">
          {invites.map(inv => (
            <div key={inv.id} className="bg-gray-900 rounded-xl border border-gray-800 p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{inv.project_icon || '🚀'}</span>
                <div>
                  <div className="text-white font-medium">{inv.project_name}</div>
                  <div className="text-gray-500 text-sm">Access: <span className="capitalize">{inv.access_level}</span></div>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => accept(inv.id, inv.project_slug)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm">Accept</button>
                <button onClick={() => decline(inv.id)}
                  className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">Decline</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
