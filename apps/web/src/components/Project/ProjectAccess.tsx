import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { authApi } from '../../lib/api';
import { PROJECT_COMPONENTS } from '../../lib/accessCatalog';

const LEVELS = [
  { value: 'read', label: 'Read-only — view all tabs' },
  { value: 'task', label: 'Task — create & edit tasks' },
  { value: 'execute', label: 'Execute — run prompts & agents' },
  { value: 'full', label: 'Full — all tabs & settings' },
];

export function ProjectAccess() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<{ owner: any; members: any[] }>({ owner: null, members: [] });
  const [invites, setInvites] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState('read');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);  // one-time temp password for a just-created account
  const [expanded, setExpanded] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  async function load() {
    if (!slug) return;
    try {
      const [m, inv] = await Promise.all([authApi.getMembers(slug), authApi.listInvitations(slug)]);
      setData(m); setInvites(inv);
    } catch (e: any) { setErr(e.message); }
  }
  useEffect(() => { load(); }, [slug]);

  // Grant access in one step — no invite, no acceptance. If the email has no
  // account yet, the backend auto-creates one and returns a one-time temp
  // password to share with the new member.
  async function grant(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setMsg(''); setCred(null);
    if (!slug) return;
    const addr = email.trim().toLowerCase();
    try {
      const res = await authApi.addMember(slug, { email: addr, access_level: level });
      if (res?.created && res?.temp_password) {
        setCred({ email: addr, password: res.temp_password });
        setMsg('');
      } else {
        setMsg(`Granted ${addr} ${level} access`);
      }
      setEmail('');
      load();
    } catch (e: any) { setErr(e.message); }
  }

  async function changeLevel(userId: string, access_level: string) {
    if (!slug) return;
    try { await authApi.updateMember(slug, userId, access_level); load(); } catch (e: any) { setErr(e.message); }
  }
  async function removeMember(userId: string) {
    if (!slug) return;
    try { await authApi.removeMember(slug, userId); load(); } catch (e: any) { setErr(e.message); }
  }
  async function revoke(id: string) {
    if (!slug) return;
    try { await authApi.revokeInvitation(slug, id); load(); } catch (e: any) { setErr(e.message); }
  }

  // Component matrix per member. Most components are opt-OUT (checked = visible);
  // opt-IN ones (e.g. web_terminal) default off and need an explicit grant.
  const isChecked = (m: any, comp: { key: string; optIn?: boolean }) =>
    comp.optIn ? (m.granted_components || []).includes(comp.key) : !(m.hidden_components || []).includes(comp.key);

  async function toggleComponent(userId: string, comp: { key: string }, visible: boolean) {
    if (!slug) return;
    setSaving(`${userId}:${comp.key}`); setErr('');
    try {
      await authApi.setMemberComponent(slug, userId, comp.key, visible);
      setData(d => ({
        ...d,
        members: d.members.map(m => {
          if (m.user_id !== userId) return m;
          const hidden = (m.hidden_components || []).filter((x: string) => x !== comp.key);
          const granted = (m.granted_components || []).filter((x: string) => x !== comp.key);
          return {
            ...m,
            hidden_components: visible ? hidden : [...hidden, comp.key],
            granted_components: visible ? [...granted, comp.key] : granted,
          };
        }),
      }));
    } catch (e: any) { setErr(e.message); } finally { setSaving(null); }
  }

  const members = data.members.filter(m => m.user_id !== data.owner?.user_id);

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Project Access</h1>
        <Link to={`/project/${slug}`} className="text-sm text-indigo-400 hover:text-indigo-300">← Back to project</Link>
      </div>

      {msg && <p className="text-sm text-emerald-400 bg-emerald-500/10 rounded-lg px-3 py-2">{msg}</p>}
      {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{err}</p>}

      <form onSubmit={grant} className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-3">
        <h2 className="text-white font-semibold">Grant access</h2>
        <p className="text-gray-500 text-sm">Add someone to this project — access is granted immediately, no email or invite. If the email has no account yet, one is created and you'll get a temp password to share. Pick the feature tabs they see under each member below.</p>
        <div className="flex gap-2 flex-wrap">
          <input type="email" required placeholder="email@example.com" value={email} onChange={e => setEmail(e.target.value)}
            className="flex-1 min-w-[200px] bg-gray-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <select value={level} onChange={e => setLevel(e.target.value)}
            className="bg-gray-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
            {LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
          <button className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium">Grant access</button>
        </div>
        {cred && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 space-y-1">
            <p className="text-sm text-amber-300">New account created for <span className="font-medium">{cred.email}</span>. Share these credentials — the password is shown once:</p>
            <div className="flex items-center gap-2 font-mono text-sm text-white">
              <span className="bg-gray-800 rounded px-2 py-1 select-all">{cred.password}</span>
              <button type="button" onClick={() => navigator.clipboard?.writeText(cred.password)}
                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs">Copy</button>
            </div>
          </div>
        )}
      </form>

      <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-3">
        <h2 className="text-white font-semibold">Members</h2>
        {data.owner && (
          <div className="flex items-center justify-between py-2">
            <div className="text-white">{data.owner.name || data.owner.email} <span className="text-xs text-amber-400 ml-1">Owner</span></div>
            <span className="text-gray-500 text-sm">full · all features</span>
          </div>
        )}
        {members.map(m => (
          <div key={m.user_id} className="border-t border-gray-800 py-2">
            <div className="flex items-center justify-between">
              <div className="text-white truncate">{m.name || m.email}</div>
              <div className="flex items-center gap-2">
                <button onClick={() => setExpanded(expanded === m.user_id ? null : m.user_id)}
                  className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">
                  {expanded === m.user_id ? 'Hide features' : 'Features'}
                </button>
                <select value={m.access_level} onChange={e => changeLevel(m.user_id, e.target.value)}
                  className="bg-gray-800 rounded-lg px-2 py-1 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  {LEVELS.map(l => <option key={l.value} value={l.value}>{l.value}</option>)}
                </select>
                <button onClick={() => removeMember(m.user_id)} className="px-2 py-1 rounded bg-red-900/40 hover:bg-red-900/60 text-red-300 text-sm">Remove</button>
              </div>
            </div>
            {expanded === m.user_id && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5 bg-gray-950/50 rounded-lg p-3">
                {PROJECT_COMPONENTS.map(comp => (
                  <label key={comp.key} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-gray-800/50 cursor-pointer">
                    <input type="checkbox" checked={isChecked(m, comp)}
                      disabled={saving === `${m.user_id}:${comp.key}`}
                      title={comp.optIn ? 'Opt-in — off unless explicitly granted' : undefined}
                      onChange={e => toggleComponent(m.user_id, comp, e.target.checked)}
                      className={`w-4 h-4 cursor-pointer ${comp.optIn ? 'accent-amber-500' : 'accent-indigo-500'}`} />
                    <span className="text-sm text-gray-300">{comp.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
        {members.length === 0 && <p className="text-gray-500 text-sm">No members yet.</p>}
      </div>

      {invites.filter(i => i.status === 'pending').length > 0 && (
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 space-y-3">
          <h2 className="text-white font-semibold">Pending invitations</h2>
          {invites.filter(i => i.status === 'pending').map(i => (
            <div key={i.id} className="flex items-center justify-between py-2 border-t border-gray-800 first:border-0">
              <div className="text-gray-300">{i.email} <span className="text-gray-500 text-sm">· {i.access_level}</span></div>
              <button onClick={() => revoke(i.id)} className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm">Revoke</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
