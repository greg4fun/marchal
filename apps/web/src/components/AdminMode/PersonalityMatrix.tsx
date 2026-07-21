// Personality matrix (/admin/personalities) — every board agent's personality
// with its git-style version history (v1, v2, v3 … each with who changed it
// and a summary of what was improved) and the Coach's 1:1 sessions.
// Personality changes are authorized only for the CEO, the Coach and the Chairman
// (enforced server-side in PUT /board/agents/:id).

import { useEffect, useState } from 'react';

async function request<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

type MatrixRow = {
  id: string;
  name: string;
  provider: string;
  model: string | null;
  role: string | null;
  agent_type: string;
  enabled: number;
  is_chairman: number;
  health_status: string | null;
  personality: string | null;
  current_version: number | null;
  last_changed_by: string | null;
  last_change_summary: string | null;
  last_changed_at: string | null;
  last_coached_at: string | null;
};

type Version = {
  id: string;
  version: number;
  personality: string | null;
  role: string | null;
  changed_by: string;
  change_summary: string | null;
  created_at: string;
};

type CoachSession = {
  id: string;
  run_id: string;
  transcript: string | null;
  assessment: string | null;
  action: string;
  personality_version: number | null;
  created_at: string;
};

const HEALTH_DOT: Record<string, string> = {
  healthy: 'bg-green-400',
  degraded: 'bg-yellow-400',
  unhealthy: 'bg-red-400',
  unknown: 'bg-gray-600',
};

const CHANGED_BY_BADGE: Record<string, string> = {
  coach: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
  wendy: 'bg-pink-500/15 text-pink-300 border-pink-500/30', // legacy alias
  chairman: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  ceo: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  system: 'bg-gray-500/15 text-gray-400 border-gray-600/40',
};

function fmtDate(d: string | null): string {
  if (!d) return '—';
  return d.replace('T', ' ').substring(0, 16);
}

export function PersonalityMatrix() {
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [versions, setVersions] = useState<Record<string, Version[]>>({});
  const [sessions, setSessions] = useState<Record<string, CoachSession[]>>({});
  const [openVersion, setOpenVersion] = useState<string | null>(null);

  useEffect(() => {
    request<MatrixRow[]>('/board/personality-matrix')
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, []);

  const toggle = async (id: string) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!versions[id]) {
      try {
        const [v, s] = await Promise.all([
          request<Version[]>(`/board/agents/${id}/personality-versions`),
          request<CoachSession[]>(`/coaching/agents/${id}/sessions`),
        ]);
        setVersions(prev => ({ ...prev, [id]: v }));
        setSessions(prev => ({ ...prev, [id]: s }));
      } catch { /* leave empty */ }
    }
  };

  if (loading) return <div className="text-gray-500 text-sm animate-pulse">Loading personality matrix…</div>;

  return (
    <div className="space-y-3 max-w-5xl">
      <p className="text-[12px] text-gray-500">
        Every personality change is versioned (v1, v2, v3 …) with who changed it and what was improved.
        Only the CEO, the <span className="text-pink-300">Coach</span> and the <span className="text-indigo-300">Chairman</span> are
        authorized to change personalities; the Coach holds weekly 1:1s with each agent (Wednesdays 07:00).
      </p>
      {rows.map((r) => {
        const isOpen = openId === r.id;
        const vs = versions[r.id] || [];
        const ss = sessions[r.id] || [];
        return (
          <div key={r.id} className="rounded-xl border border-gray-800 bg-gray-900/70 overflow-hidden">
            <button
              onClick={() => toggle(r.id)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-800/40 transition-colors"
            >
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${HEALTH_DOT[r.health_status || 'unknown'] || 'bg-gray-600'}`} />
              <span className="text-sm font-medium text-gray-200 shrink-0">{r.name}</span>
              {r.is_chairman ? <span className="text-[10px] px-1.5 py-0.5 rounded border bg-indigo-500/15 text-indigo-300 border-indigo-500/30 shrink-0">chairman</span> : null}
              {r.agent_type === 'coach' ? <span className="text-[10px] px-1.5 py-0.5 rounded border bg-pink-500/15 text-pink-300 border-pink-500/30 shrink-0">coach</span> : null}
              {!r.enabled ? <span className="text-[10px] text-gray-600 shrink-0">disabled</span> : null}
              <span className="text-[11px] text-gray-500 flex-1 truncate">{r.role || '—'}</span>
              <span className="text-[11px] text-gray-500 font-mono shrink-0">v{r.current_version ?? 1}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${CHANGED_BY_BADGE[r.last_changed_by || 'system'] || CHANGED_BY_BADGE.system}`}>
                {r.last_changed_by || 'system'}
              </span>
              <span className="text-[11px] text-gray-600 shrink-0">{fmtDate(r.last_changed_at)}</span>
            </button>
            {isOpen && (
              <div className="border-t border-gray-800 px-4 py-3 space-y-4 text-[12px]">
                {r.last_change_summary && (
                  <div className="text-gray-400"><span className="text-gray-600">Latest change:</span> {r.last_change_summary}</div>
                )}
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">
                    Version history {vs.length ? `(${vs.length})` : ''}
                  </div>
                  <ul className="space-y-1.5">
                    {vs.map((v) => {
                      const vOpen = openVersion === v.id;
                      return (
                        <li key={v.id} className="rounded-lg border border-gray-800/70 bg-gray-950/40">
                          <button onClick={() => setOpenVersion(vOpen ? null : v.id)} className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-800/30">
                            <span className="font-mono text-gray-300 shrink-0">v{v.version}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${CHANGED_BY_BADGE[v.changed_by] || CHANGED_BY_BADGE.system}`}>{v.changed_by}</span>
                            <span className="text-gray-500 flex-1 truncate">{v.change_summary || '—'}</span>
                            <span className="text-gray-600 shrink-0">{fmtDate(v.created_at)}</span>
                          </button>
                          {vOpen && (
                            <div className="border-t border-gray-800/70 px-3 py-2">
                              {v.change_summary && <div className="text-gray-400 mb-2">{v.change_summary}</div>}
                              <pre className="whitespace-pre-wrap text-[11px] text-gray-500 max-h-64 overflow-y-auto">{v.personality || '(empty)'}</pre>
                            </div>
                          )}
                        </li>
                      );
                    })}
                    {vs.length === 0 && <li className="text-gray-600">No versions recorded yet.</li>}
                  </ul>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">
                    Coach 1:1 sessions {ss.length ? `(${ss.length})` : ''}{r.last_coached_at ? ` — last ${fmtDate(r.last_coached_at)}` : ''}
                  </div>
                  <ul className="space-y-1.5">
                    {ss.map((s) => (
                      <li key={s.id} className="rounded-lg border border-gray-800/70 bg-gray-950/40 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${
                            s.action === 'personality_updated' ? 'bg-pink-500/15 text-pink-300 border-pink-500/30'
                            : s.action === 'error' ? 'bg-red-500/15 text-red-300 border-red-500/30'
                            : 'bg-gray-500/15 text-gray-400 border-gray-600/40'
                          }`}>
                            {s.action === 'personality_updated' ? `updated → v${s.personality_version}` : s.action}
                          </span>
                          <span className="text-gray-600 shrink-0">{fmtDate(s.created_at)}</span>
                        </div>
                        {s.assessment && <div className="text-gray-400 mt-1.5">{s.assessment}</div>}
                      </li>
                    ))}
                    {ss.length === 0 && <li className="text-gray-600">Not coached yet — the Coach's first sweep runs Wednesday 07:00.</li>}
                  </ul>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
