// AI Operator landing (/aiop): the eval health board — anything red
// (regressed) first. Honest empty state when no golden datasets exist yet;
// the numbers only ever come from graded runs, never invented.

import { useState } from 'react';
import {
  useEvalHealth, useEvalDatasets, useCreateEvalDataset,
} from '../../hooks/useAIOperator';
import { useDashboard } from '../../hooks/useProjects';
import { EvalDatasetDetail } from './EvalDatasetDetail';

function pct(v: number | null): string {
  return v == null ? '—' : `${Math.round(v * 100)}%`;
}

export function AIOperatorHome() {
  const { data: health = [], isLoading } = useEvalHealth();
  const { data: datasets = [] } = useEvalDatasets();
  const createDataset = useCreateEvalDataset();
  const { data: dashboardData } = useDashboard();
  const [openDataset, setOpenDataset] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');

  if (openDataset) {
    return (
      <div className="max-w-5xl mx-auto">
        <EvalDatasetDetail datasetId={openDataset} onBack={() => setOpenDataset(null)} />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>🩺</span>
            <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Eval health</h2>
          </div>
          <button
            onClick={() => setCreating((c) => !c)}
            className="text-[12px] font-medium rounded-lg px-3 py-1.5 border transition-all active:scale-95"
            style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
          >
            + Golden dataset
          </button>
        </div>

        {creating && (
          <form
            className="flex flex-wrap gap-2 mb-4 p-3 rounded-xl border border-gray-800 bg-gray-950/50"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              createDataset.mutate(
                { name: name.trim(), project_id: projectId || undefined },
                { onSuccess: () => { setName(''); setCreating(false); } },
              );
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dataset name (e.g. task→prompt quality)"
              className="flex-1 min-w-[200px] bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}
              className="bg-gray-950/60 border border-gray-700/70 rounded-lg px-2 py-1.5 text-[12px] text-gray-300">
              <option value="">No project</option>
              {((dashboardData?.projects as any[]) || []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <button type="submit" disabled={!name.trim() || createDataset.isPending}
              className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">
              Create
            </button>
          </form>
        )}

        {isLoading ? (
          <p className="text-xs text-gray-500 animate-pulse">Checking eval health…</p>
        ) : (health as any[]).length === 0 ? (
          <div className="text-center py-8">
            <p className="text-2xl mb-2">🧪</p>
            <p className="text-[13px] text-gray-400">No golden datasets yet.</p>
            <p className="text-[11px] text-gray-600 mt-1">
              Create one above, then tag real traces from Agent Runs as cases. Reliability numbers appear only from graded runs — nothing here is invented.
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {(health as any[]).map((h) => {
              const regressed = h.delta != null && h.delta < 0;
              return (
                <li key={h.id}>
                  <button
                    onClick={() => setOpenDataset(h.id)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left border transition-colors ${
                      regressed ? 'border-red-500/40 bg-red-500/5 hover:bg-red-500/10' : 'border-transparent hover:bg-gray-800/40'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      h.latest_pass_rate == null ? 'bg-gray-600' : regressed ? 'bg-red-400' : h.latest_pass_rate >= 0.9 ? 'bg-green-400' : 'bg-amber-400'
                    }`} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] text-gray-200 truncate">{h.name}</span>
                      <span className="block text-[11px] text-gray-600">
                        {h.project_name ? `${h.project_icon || ''} ${h.project_name} · ` : ''}{h.case_count} case{h.case_count === 1 ? '' : 's'}
                      </span>
                    </span>
                    <span className="text-right flex-shrink-0">
                      <span className={`block text-[14px] font-bold ${regressed ? 'text-red-300' : 'text-gray-200'}`}>{pct(h.latest_pass_rate)}</span>
                      {h.delta != null && (
                        <span className={`block text-[10px] ${h.delta < 0 ? 'text-red-400' : 'text-green-500'}`}>
                          {h.delta > 0 ? '+' : ''}{Math.round(h.delta * 100)}pt vs prev
                        </span>
                      )}
                      {h.latest_pass_rate == null && <span className="block text-[10px] text-gray-600">no completed run</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {(datasets as any[]).length > (health as any[]).length && null}
      </div>
    </div>
  );
}
