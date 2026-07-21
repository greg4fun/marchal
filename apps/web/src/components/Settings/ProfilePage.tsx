import { useEffect, useState } from 'react';
import { authApi } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    authApi.getMe().then(me => setName(me.name || '')).catch(() => {});
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setMsg(''); setErr(''); setSaving(true);
    try {
      await authApi.updateMe({ name });
      await refresh();
      setMsg('Profile updated');
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(''); setErr('');
    if (password !== confirm) { setErr('Passwords do not match'); return; }
    if (password.length < 8) { setErr('Password must be at least 8 characters'); return; }
    setSaving(true);
    try {
      await authApi.updateMe({ password, currentPassword });
      setMsg('Password changed');
      setCurrentPassword(''); setPassword(''); setConfirm('');
    } catch (e: any) { setErr(e.message); } finally { setSaving(false); }
  }

  return (
    <div className="max-w-xl space-y-8">
      <div>
        <h1 className="text-xl font-bold text-white">Your Account</h1>
        <p className="text-gray-500 text-sm mt-1">{user?.email} · <span className="capitalize">{user?.role}</span></p>
      </div>

      {msg && <p className="text-sm text-emerald-400 bg-emerald-500/10 rounded-lg px-3 py-2">{msg}</p>}
      {err && <p className="text-sm text-red-400 bg-red-500/10 rounded-lg px-3 py-2">{err}</p>}

      <form onSubmit={saveProfile} className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
        <h2 className="text-white font-semibold">Display name</h2>
        <input value={name} onChange={e => setName(e.target.value)}
          className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <button disabled={saving} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium disabled:opacity-50">Save</button>
      </form>

      <form onSubmit={changePassword} className="bg-gray-900 rounded-xl border border-gray-800 p-6 space-y-4">
        <h2 className="text-white font-semibold">Change password</h2>
        <input type="password" placeholder="Current password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} required
          className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <input type="password" placeholder="New password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required
          className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <input type="password" placeholder="Confirm new password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} required
          className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <button disabled={saving} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium disabled:opacity-50">Change password</button>
      </form>
    </div>
  );
}
