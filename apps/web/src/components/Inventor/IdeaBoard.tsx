// Idea board — every idea/exploring project sorted by composite score, with
// a compare selection (2–3 ideas side-by-side) and promote actions.

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDashboard } from '../../hooks/useProjects';
import { IdeaCompare } from './IdeaCompare';
import { PromoteIdeaButton } from './PromoteIdeaButton';

export function compositeScore(p: any): number | null {
  const parts = [p.values_score, p.passion_score, p.market_fit_score].filter((v: any) => v != null);
  if (parts.length === 0) return null;
  const positive = parts.reduce((a: number, b: number) => a + b, 0) / parts.length;
  const risks = [p.risk_failure_score, p.risk_success_score].filter((v: any) => v != null);
  const riskPenalty = risks.length ? risks.reduce((a: number, b: number) => a + b, 0) / risks.length / 2 : 0;
  return Math.round((positive - riskPenalty) * 10) / 10;
}

export function useIdeas() {
  const { data: dashboardData, isLoading } = useDashboard();
  const ideas = useMemo(() => {
    const list = ((dashboardData?.projects as any[]) || [])
      .filter((p) => ['idea', 'exploring'].includes(p.status) && !p.archived_at)
      .map((p) => ({ ...p, composite: compositeScore(p) }));
    list.sort((a, b) => (b.composite ?? -1) - (a.composite ?? -1));
    return list;
  }, [dashboardData]);
  return { ideas, isLoading };
}

export function IdeaBoard() {
  const { ideas, isLoading } = useIdeas();
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < 3 ? [...s, id] : s));

  const compareIdeas = ideas.filter((p) => selected.includes(p.id));

  return (
    <div className="space-y-4">
      {comparing && compareIdeas.length >= 2 && (
        <IdeaCompare ideas={compareIdeas} onClose={() => setComparing(false)} />
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-gray-100">Ideas <span className="text-gray-600 font-normal">{ideas.length}</span></h2>
        {selected.length >= 2 && (
          <button
            onClick={() => setComparing(true)}
            className="text-[12px] font-medium rounded-lg px-3 py-1.5 border transition-all active:scale-95"
            style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
          >
            Compare {selected.length} selected
          </button>
        )}
      </div>

      {isLoading ? (
        <p className="text-xs text-gray-500 animate-pulse">Loading ideas…</p>
      ) : ideas.length === 0 ? (
        <div className="text-center py-10 rounded-2xl border border-gray-800 bg-gray-900/50">
          <p className="text-2xl mb-2">💡</p>
          <p className="text-[13px] text-gray-400">No ideas yet.</p>
          <p className="text-[11px] text-gray-600 mt-1">Press ⌘N and capture one, or promote an inbox item.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {ideas.map((p) => {
            const isSelected = selected.includes(p.id);
            return (
              <div
                key={p.id}
                className={`rounded-xl border bg-gray-900/70 p-3.5 transition-colors ${
                  isSelected ? '' : 'border-gray-800 hover:border-gray-700'
                }`}
                style={isSelected ? { borderColor: 'var(--mode-accent)' } : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/project/${p.slug}`} className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-white truncate">{p.icon} {p.name}</div>
                    <div className="text-[11px] text-gray-500 truncate mt-0.5">{p.tagline || '—'}</div>
                  </Link>
                  <button
                    onClick={() => toggle(p.id)}
                    title="Select for compare"
                    className={`w-5 h-5 rounded-md border-2 flex-shrink-0 flex items-center justify-center transition-colors ${
                      isSelected ? 'text-white' : 'border-gray-600 hover:border-gray-400 text-transparent'
                    }`}
                    style={isSelected ? { background: 'var(--mode-accent)', borderColor: 'var(--mode-accent)' } : undefined}
                  >
                    ✓
                  </button>
                </div>
                <div className="flex items-center justify-between mt-3">
                  <span className="flex items-center gap-2">
                    <span className={`text-[10px] font-medium uppercase rounded px-1.5 py-0.5 border ${
                      p.status === 'idea'
                        ? 'text-purple-300 border-purple-500/40 bg-purple-500/10'
                        : 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10'
                    }`}>{p.status}</span>
                    {p.composite != null && (
                      <span className="text-[11px] text-gray-400">score <span className="text-white font-semibold">{p.composite}</span></span>
                    )}
                  </span>
                  <PromoteIdeaButton project={p} compact />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
