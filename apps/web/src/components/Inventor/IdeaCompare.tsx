// Side-by-side comparison of 2–3 ideas across the five score axes that
// already live on the projects table, plus the AI recommendation.

import { Link } from 'react-router-dom';
import { PromoteIdeaButton } from './PromoteIdeaButton';

const AXES: { key: string; label: string; invert?: boolean }[] = [
  { key: 'values_score', label: 'Values fit' },
  { key: 'passion_score', label: 'Passion' },
  { key: 'market_fit_score', label: 'Market fit' },
  { key: 'risk_failure_score', label: 'Failure risk', invert: true },
  { key: 'risk_success_score', label: 'Success risk', invert: true },
];

function ScoreBar({ value, invert }: { value: number | null; invert?: boolean }) {
  if (value == null) return <span className="text-[11px] text-gray-600">not scored</span>;
  const pct = Math.max(0, Math.min(100, value * 10));
  const good = invert ? value <= 4 : value >= 7;
  const bad = invert ? value >= 7 : value <= 3;
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full bg-gray-800 overflow-hidden">
        <div
          className={`h-full rounded-full ${good ? 'bg-green-500' : bad ? 'bg-red-500' : 'bg-amber-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-[11px] text-gray-400 w-6 text-right">{value}</span>
    </div>
  );
}

export function IdeaCompare({ ideas, onClose }: { ideas: any[]; onClose: () => void }) {
  return (
    <div className="rounded-2xl border bg-gray-900/80 p-4 sm:p-5" style={{ borderColor: 'var(--mode-accent-border)' }}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-[15px] font-semibold text-gray-100">Compare</h2>
        <button onClick={onClose} className="text-[11px] text-gray-500 hover:text-white transition-colors">Close ✕</button>
      </div>
      <div className={`grid gap-4 ${ideas.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
        {ideas.map((p) => (
          <div key={p.id} className="rounded-xl border border-gray-800 bg-gray-950/50 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <Link to={`/project/${p.slug}`} className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{p.icon} {p.name}</div>
                <div className="text-[11px] text-gray-500 truncate">{p.tagline || p.status}</div>
              </Link>
              <PromoteIdeaButton project={p} compact />
            </div>
            <div className="space-y-2">
              {AXES.map((a) => (
                <div key={a.key}>
                  <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-0.5">{a.label}</div>
                  <ScoreBar value={p[a.key] ?? null} invert={a.invert} />
                </div>
              ))}
            </div>
            {p.ai_recommendation && (
              <p className="text-[11px] text-gray-400 leading-relaxed border-t border-gray-800 pt-2">
                🤖 {String(p.ai_recommendation).slice(0, 220)}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
