// AI Operator cost dashboards (/costs): cost per Mtok by model/feature/project
// from ai_usage_log, plus the SpendDashboard wrapped below. Cache hit rate is
// NOT tracked yet — the panel says so honestly instead of showing a number.

import { useState } from 'react';
import { useAiCostSummary } from '../../hooks/useAIOperator';
import { SpendDashboard } from '../Spend/SpendDashboard';

type Group = 'model' | 'feature' | 'project';

export function CostDashboards() {
  const [group, setGroup] = useState<Group>('model');
  const [days, setDays] = useState(30);
  const { data, isLoading } = useAiCostSummary({ group, days });

  return (
    <div className="space-y-5">
      <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>💸</span>
            <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Cost per unit</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {(['model', 'feature', 'project'] as Group[]).map((g) => (
              <button key={g} onClick={() => setGroup(g)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${group === g ? '' : 'border-gray-800 text-gray-500 hover:text-gray-300'}`}
                style={group === g ? { background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' } : undefined}
              >by {g}</button>
            ))}
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}
              className="bg-gray-950/60 border border-gray-800 rounded-lg px-2 py-1 text-[11px] text-gray-300">
              <option value={7}>7d</option><option value={30}>30d</option><option value={90}>90d</option>
            </select>
          </div>
        </div>

        {isLoading ? (
          <p className="text-xs text-gray-500 animate-pulse">Crunching…</p>
        ) : !data || (data.rows || []).length === 0 ? (
          <p className="text-[12px] text-gray-600">No metered AI usage in this window.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-4 mb-3 text-[12px] text-gray-400">
              <span>Total <span className="text-white font-semibold">${Number(data.total?.cost_usd || 0).toFixed(2)}</span></span>
              <span>{Number(data.total?.calls || 0)} calls</span>
              <span>{Math.round(((data.total?.input_tokens || 0) + (data.total?.output_tokens || 0)) / 1000)}k tokens</span>
            </div>
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-gray-600 text-left">
                  <th className="py-1 font-medium">{group}</th>
                  <th className="py-1 font-medium text-right">cost</th>
                  <th className="py-1 font-medium text-right">calls</th>
                  <th className="py-1 font-medium text-right">$/Mtok</th>
                </tr>
              </thead>
              <tbody>
                {(data.rows as any[]).map((r) => (
                  <tr key={r.key} className="border-t border-gray-800/60">
                    <td className="py-1.5 text-gray-300 font-mono truncate max-w-[200px]">
                      {group === 'project' ? `${r.project_icon || ''} ${r.project_name || r.key || 'unknown'}` : (r.key || 'unknown')}
                    </td>
                    <td className="py-1.5 text-right text-gray-200">${Number(r.cost_usd || 0).toFixed(2)}</td>
                    <td className="py-1.5 text-right text-gray-500">{r.calls}</td>
                    <td className="py-1.5 text-right text-gray-400">{r.cost_per_mtok != null ? `$${Number(r.cost_per_mtok).toFixed(2)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* Honest cache panel — no number until it's actually tracked */}
        <div className="mt-4 pt-3 border-t border-gray-800 flex items-center justify-between">
          <span className="text-[12px] text-gray-400">Prompt-cache hit rate</span>
          <span className="text-[11px] text-gray-600 italic">
            not tracked yet — ai_usage_log has no cache columns; add cache_read/cache_write token logging to light this up
          </span>
        </div>
      </div>

      {/* The existing spend dashboard, re-homed into AI Operator */}
      <SpendDashboard />
    </div>
  );
}
