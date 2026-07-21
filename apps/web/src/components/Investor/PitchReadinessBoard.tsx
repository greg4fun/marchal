// Investor mode landing (/investor): "Can I pitch this today and survive
// scrutiny?" Each pack with a completeness score and its single biggest gap
// named. Everything on this surface is presentationSafe by constraint.

import { useNavigate } from 'react-router-dom';
import { usePitchReadiness, useBootstrapPitchPacks } from '../../hooks/useInvestor';

const AUDIENCE_LABEL: Record<string, string> = {
  vc: 'VC', internal: 'Internal leadership', enterprise: 'Enterprise sponsor',
};

export function PitchReadinessBoard() {
  const { data: packs = [], isLoading } = usePitchReadiness();
  const bootstrap = useBootstrapPitchPacks();
  const navigate = useNavigate();

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>🎤</span>
            <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Pitch readiness</h2>
          </div>
          <button
            onClick={() => bootstrap.mutate()}
            disabled={bootstrap.isPending}
            className="text-[12px] font-medium rounded-lg px-3 py-1.5 border transition-all active:scale-95 disabled:opacity-40"
            style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
            title="Create a pack for every project (skips existing; one-pagers seed from READMEs, marked for review)"
          >
            {bootstrap.isPending ? 'Bootstrapping…' : 'Bootstrap packs'}
          </button>
        </div>

        {isLoading ? (
          <p className="text-xs text-gray-500 animate-pulse">Loading packs…</p>
        ) : (packs as any[]).length === 0 ? (
          <div className="text-center py-8">
            <p className="text-2xl mb-2">🗂</p>
            <p className="text-[13px] text-gray-400">No pitch packs yet.</p>
            <p className="text-[11px] text-gray-600 mt-1">
              Bootstrap creates one per project — one-pagers seed from project READMEs, everything else starts honestly empty.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {(packs as any[]).map((pk) => {
              const pct = Math.round((pk.completeness_score || 0) * 100);
              return (
                <li key={pk.id}>
                  <button
                    onClick={() => navigate(`/investor/pack/${pk.id}`)}
                    className="w-full rounded-xl border border-gray-800 bg-gray-950/40 hover:border-gray-600 p-3.5 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[14px] font-semibold text-white flex-1 truncate">
                        {pk.project_icon} {pk.project_name}
                      </span>
                      <span className="text-[10px] text-gray-500 border border-gray-700 rounded px-1.5 py-0.5">
                        {AUDIENCE_LABEL[pk.audience] || pk.audience}
                      </span>
                      <span className="text-[15px] font-bold" style={{ color: pct >= 80 ? '#4ade80' : 'var(--mode-accent-text)' }}>
                        {pct}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-gray-800 overflow-hidden">
                      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: pct >= 80 ? '#22c55e' : 'var(--mode-accent)' }} />
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1.5">
                      {pct >= 100 ? '✓ Ready to pitch' : <>Biggest gap: <span className="text-gray-300">{pk.biggest_gap}</span></>}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
