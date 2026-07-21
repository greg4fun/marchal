import { useEffect, useState } from 'react';
import { authApi } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { PROJECT_COMPONENTS, GLOBAL_SECTIONS } from '../../lib/accessCatalog';
import { MODES } from '../../modes/registry';
import { COMPONENT_CATALOG } from '../../modes/componentCatalog';

const LEVELS = ['none', 'read', 'task', 'execute', 'full'];

export function UsersAdmin() {
  const { user: me, isSuperuser } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', password: '', role: 'member' });
  const [accessUser, setAccessUser] = useState<any | null>(null);

  async function load() {
    try { setUsers(await authApi.listUsers()); } catch (e: any) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  if (!isSuperuser) return <div className="p-6 text-gray-400">Superuser access required.</div>;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await authApi.createUser(form);
      setMsg(`Created ${form.email}`);
      setForm({ email: '', name: '', password: '', role: 'member' });
      setShowCreate(false);
      load();
    } catch (e: any) { setErr(e.message); }
  }

  async function setRole(id: string, role: string) {
    try { await authApi.updateUser(id, { role }); load(); } catch (e: any) { setErr(e.message); }
  }
  async function setStatus(id: string, status: string) {
    try { await authApi.updateUser(id, { status }); load(); } catch (e: any) { setErr(e.message); }
  }
  async function resetPassword(id: string) {
    const pw = prompt('New password (min 8 chars):');
    if (!pw) return;
    try { await authApi.updateUser(id, { password: pw }); setMsg('Password reset'); } catch (e: any) { setErr(e.message); }
  }
  async function remove(id: string, email: string) {
    if (!confirm(`Delete user ${email}? This cannot be undone.`)) return;
    try { await authApi.deleteUser(id); load(); } catch (e: any) { setErr(e.message); }
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Users</h1>
        <button onClick={() => setShowCreate(s => !s)}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium">
          {showCreate ? 'Cancel' : '+ New user'}
        </button>
      </div>

      {msg && <p className="text-sm text-emerald-400 bg-emerald-500/10 rounded-lg px-3 py-2">{msg}</p>}
      {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{err}</p>}

      {showCreate && (
        <form onSubmit={create} className="bg-gray-900 rounded-xl border border-gray-800 p-5 grid grid-cols-2 gap-3">
          <input placeholder="Email" type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}
            className="bg-gray-800 rounded-lg px-3 py-2 text-white col-span-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <input placeholder="Name (optional)" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
            className="bg-gray-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}
            className="bg-gray-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <option value="member">Member</option>
            <option value="superuser">Superuser</option>
          </select>
          <input placeholder="Temporary password (min 8)" type="text" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}
            className="bg-gray-800 rounded-lg px-3 py-2 text-white col-span-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <button className="col-span-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium">Create account</button>
        </form>
      )}

      <div className="bg-gray-900 rounded-xl border border-gray-800 divide-y divide-gray-800">
        {users.map(u => (
          <div key={u.id} className="p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="text-white font-medium truncate">{u.name || u.email} {u.id === me?.id && <span className="text-xs text-indigo-400">(you)</span>}</div>
              <div className="text-gray-500 text-sm truncate">{u.email}</div>
              <div className="text-gray-600 text-xs mt-0.5">
                {u.role === 'superuser' ? 'Full access to all projects' : `owns ${u.owned_count || 0} · member of ${u.member_count || 0}`}
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className={`px-2 py-0.5 rounded-full text-xs ${u.role === 'superuser' ? 'bg-amber-500/15 text-amber-400' : 'bg-gray-700 text-gray-300'}`}>{u.role}</span>
              <span className={`px-2 py-0.5 rounded-full text-xs ${u.status === 'active' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>{u.status}</span>
              {u.role !== 'superuser' && (
                <button onClick={() => setAccessUser(u)}
                  className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white">Access</button>
              )}
              <button onClick={() => setRole(u.id, u.role === 'superuser' ? 'member' : 'superuser')}
                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">{u.role === 'superuser' ? 'Demote' : 'Promote'}</button>
              <button onClick={() => setStatus(u.id, u.status === 'active' ? 'disabled' : 'active')}
                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">{u.status === 'active' ? 'Disable' : 'Enable'}</button>
              <button onClick={() => resetPassword(u.id)} className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Reset PW</button>
              {u.id !== me?.id && <button onClick={() => remove(u.id, u.email)} className="px-2 py-1 rounded bg-red-900/40 hover:bg-red-900/60 text-red-300">Delete</button>}
            </div>
          </div>
        ))}
      </div>

      {accessUser && (
        <UserAccessMatrix user={accessUser} onClose={() => { setAccessUser(null); load(); }} />
      )}
    </div>
  );
}

function UserAccessMatrix({ user, onClose }: { user: any; onClose: () => void }) {
  const [tab, setTab] = useState<'projects' | 'components' | 'sections' | 'modes'>('projects');
  const [rows, setRows] = useState<any[]>([]);              // all projects + level (Projects tab)
  const [config, setConfig] = useState<any>({ projects: [], hidden_components: [], sections: [] });
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const [userModes, setUserModes] = useState<string[]>([]);
  const [catalogHidden, setCatalogHidden] = useState<string[]>([]);

  async function load() {
    setLoading(true);
    try {
      const [r, cfg, um] = await Promise.all([
        authApi.getUserAccess(user.id),
        authApi.getAccessConfig(user.id),
        authApi.getUserModes(user.id).catch(() => ({ modes: [], catalog_hidden: [] })),
      ]);
      setRows(r); setConfig(cfg);
      setUserModes(um.modes || []); setCatalogHidden(um.catalog_hidden || []);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }

  // Operator modes (D21): persona assignment + granular component denials.
  async function toggleMode(modeId: string, on: boolean) {
    const next = on ? [...new Set([...userModes, modeId])] : userModes.filter((m) => m !== modeId);
    setUserModes(next);
    setSaving('m:' + modeId);
    try { await authApi.setUserModes(user.id, next); } catch (e: any) { setErr(e.message); load(); }
    finally { setSaving(null); }
  }
  async function toggleCatalog(componentId: string, visible: boolean) {
    setCatalogHidden((h) => visible ? h.filter((c) => c !== componentId) : [...new Set([...h, componentId])]);
    setSaving('cc:' + componentId);
    try { await authApi.setUserCatalogAccess(user.id, componentId, visible); } catch (e: any) { setErr(e.message); load(); }
    finally { setSaving(null); }
  }
  useEffect(() => { load(); }, [user.id]);

  // Projects tab — access level
  async function changeLevel(projectId: string, level: string) {
    setSaving('lvl:' + projectId); setErr('');
    try {
      await authApi.setUserAccess(user.id, projectId, level);
      setRows(rs => rs.map(r => r.project_id === projectId ? { ...r, access_level: level === 'none' ? null : level } : r));
      load(); // refresh accessible-projects list for the Components tab
    } catch (e: any) { setErr(e.message); } finally { setSaving(null); }
  }

  // Components tab. Most components are opt-OUT (checked = visible, default on).
  // Opt-IN components (e.g. web_terminal) default OFF and require an explicit
  // visible=1 grant, tracked in granted_components.
  const isHidden = (pid: string, comp: string) =>
    (config.hidden_components || []).some((h: any) => h.project_id === pid && h.component === comp);
  const isGranted = (pid: string, comp: string) =>
    (config.granted_components || []).some((g: any) => g.project_id === pid && g.component === comp);
  const isComponentChecked = (pid: string, comp: { key: string; optIn?: boolean }) =>
    comp.optIn ? isGranted(pid, comp.key) : !isHidden(pid, comp.key);
  async function toggleComponent(pid: string, comp: string, visible: boolean) {
    setSaving(`c:${pid}:${comp}`); setErr('');
    try {
      await authApi.setUserComponent(user.id, pid, comp, visible);
      setConfig((cfg: any) => {
        const hiddenOthers = (cfg.hidden_components || []).filter((h: any) => !(h.project_id === pid && h.component === comp));
        const grantedOthers = (cfg.granted_components || []).filter((g: any) => !(g.project_id === pid && g.component === comp));
        return {
          ...cfg,
          hidden_components: visible ? hiddenOthers : [...hiddenOthers, { project_id: pid, component: comp }],
          granted_components: visible ? [...grantedOthers, { project_id: pid, component: comp }] : grantedOthers,
        };
      });
    } catch (e: any) { setErr(e.message); } finally { setSaving(null); }
  }

  // Sections tab — global section grants (checked = granted)
  const hasSection = (key: string) => (config.sections || []).includes(key);
  async function toggleSection(key: string, visible: boolean) {
    setSaving('s:' + key); setErr('');
    try {
      await authApi.setUserSection(user.id, key, visible);
      setConfig((cfg: any) => ({
        ...cfg,
        sections: visible ? [...new Set([...(cfg.sections || []), key])] : (cfg.sections || []).filter((s: string) => s !== key),
      }));
    } catch (e: any) { setErr(e.message); } finally { setSaving(null); }
  }

  const filteredProjects = rows.filter(r => r.name.toLowerCase().includes(filter.toLowerCase()));
  const accessibleProjects = (config.projects || []).filter((p: any) => p.name.toLowerCase().includes(filter.toLowerCase()));
  const grantedCount = rows.filter(r => r.is_owner || r.access_level).length;

  const TabBtn = ({ id, label }: { id: any; label: string }) => (
    <button onClick={() => setTab(id)}
      className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === id ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-800'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="bg-gray-900 border border-gray-800 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Access — {user.name || user.email}</h2>
            <p className="text-gray-500 text-sm">{grantedCount} project{grantedCount === 1 ? '' : 's'} · changes save instantly</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-xl leading-none">×</button>
        </div>

        <div className="px-4 pt-3 flex gap-1">
          <TabBtn id="projects" label="Project access" />
          <TabBtn id="components" label="Components" />
          <TabBtn id="sections" label="Global sections" />
          <TabBtn id="modes" label="Operator modes" />
        </div>

        {(tab === 'projects' || tab === 'components') && (
          <div className="p-4 pb-2">
            <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Filter projects…"
              className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
        )}
        {err && <p className="mx-4 mt-1 text-sm text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{err}</p>}

        <div className="overflow-auto p-3">
          {loading ? <p className="text-gray-500 p-4">Loading…</p> : (
            <>
              {/* PROJECT ACCESS */}
              {tab === 'projects' && filteredProjects.map(r => (
                <div key={r.project_id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-gray-800/50">
                  <div className="flex items-center gap-2 min-w-0">
                    <span>{r.icon || '🚀'}</span>
                    <span className="text-white text-sm truncate">{r.name}</span>
                  </div>
                  {r.is_owner ? <span className="text-xs text-amber-400 px-2 py-1">Owner · full</span> : (
                    <select value={r.access_level || 'none'} disabled={saving === 'lvl:' + r.project_id}
                      onChange={e => changeLevel(r.project_id, e.target.value)}
                      className={`bg-gray-800 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 ${r.access_level ? 'text-white' : 'text-gray-500'}`}>
                      {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                    </select>
                  )}
                </div>
              ))}

              {/* COMPONENTS GRID */}
              {tab === 'components' && (
                accessibleProjects.length === 0 ? (
                  <p className="text-gray-500 p-4 text-sm">Grant this user access to a project first (Project access tab).</p>
                ) : (
                  <table className="text-sm border-collapse">
                    <thead>
                      <tr>
                        <th className="sticky left-0 bg-gray-900 text-left text-gray-400 font-medium px-2 py-2">Project</th>
                        {PROJECT_COMPONENTS.map(comp => (
                          <th key={comp.key} className="px-2 py-2 text-gray-400 font-medium whitespace-nowrap text-xs">{comp.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {accessibleProjects.map((p: any) => (
                        <tr key={p.id} className="hover:bg-gray-800/40">
                          <td className="sticky left-0 bg-gray-900 px-2 py-1.5 text-white whitespace-nowrap max-w-[160px] truncate">{p.icon} {p.name}</td>
                          {PROJECT_COMPONENTS.map(comp => (
                            <td key={comp.key} className="px-2 py-1.5 text-center">
                              <input type="checkbox" checked={isComponentChecked(p.id, comp)}
                                disabled={saving === `c:${p.id}:${comp.key}`}
                                title={comp.optIn ? 'Opt-in — off unless explicitly granted' : undefined}
                                onChange={e => toggleComponent(p.id, comp.key, e.target.checked)}
                                className={`w-4 h-4 cursor-pointer ${comp.optIn ? 'accent-amber-500' : 'accent-indigo-500'}`} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {/* OPERATOR MODES (D21): personas + granular catalog denials */}
              {tab === 'modes' && (
                <div className="space-y-4">
                  <div>
                    <p className="text-gray-500 text-xs px-2 pb-2">
                      Assign one or more personas. A member with personas gets the mode shell
                      (switcher, focus questions, filtered nav) instead of the legacy section nav.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-1">
                      {MODES.filter((m) => m.id !== 'admin' && !m.superuserOnly).map((m) => (
                        <label key={m.id} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-gray-800/50 cursor-pointer">
                          <input type="checkbox" checked={userModes.includes(m.id)} disabled={saving === 'm:' + m.id}
                            onChange={(e) => toggleMode(m.id, e.target.checked)}
                            className="w-4 h-4 accent-indigo-500 cursor-pointer" />
                          <span className="w-2.5 h-2.5 rounded-full" style={{ background: m.accent.accent }} />
                          <span className="text-white text-sm flex-1">{m.label}</span>
                          <span className="text-[10px] text-gray-600 truncate max-w-[160px]">{m.focusQuestion}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-gray-400 text-xs font-medium px-2">Component overrides</p>
                    <p className="text-gray-500 text-xs px-2 pb-2">
                      Unchecked = hidden for this user EVERYWHERE, overriding whatever their modes show
                      (e.g. deny Terminals and Developer mode renders without terminals). UI visibility —
                      endpoint security stays the platform permission layer.
                    </p>
                    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-x-3 gap-y-0.5">
                      {COMPONENT_CATALOG.filter((e) => e.kind === 'route').map((e) => (
                        <label key={e.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-gray-800/50 cursor-pointer" title={e.tileHint}>
                          <input type="checkbox" checked={!catalogHidden.includes(e.id)} disabled={saving === 'cc:' + e.id}
                            onChange={(ev) => toggleCatalog(e.id, ev.target.checked)}
                            className="w-4 h-4 accent-indigo-500 cursor-pointer" />
                          <span className="text-gray-200 text-sm flex-1 truncate">{e.label}</span>
                          <span className="text-[9px] text-gray-600 font-mono">{e.route}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* GLOBAL SECTIONS */}
              {tab === 'sections' && (
                <div className="space-y-1">
                  <p className="text-gray-500 text-xs px-2 pb-2">Off by default. Enable a section to let this member open it (they'll see your global data there).</p>
                  {GLOBAL_SECTIONS.map(s => (
                    <label key={s.key} className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-gray-800/50 cursor-pointer">
                      <span className="text-white text-sm">{s.label}</span>
                      <input type="checkbox" checked={hasSection(s.key)} disabled={saving === 's:' + s.key}
                        onChange={e => toggleSection(s.key, e.target.checked)}
                        className="w-4 h-4 accent-indigo-500 cursor-pointer" />
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
