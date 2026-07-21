import { useProjectSpend, useBudgetCheck, useUpdateProject } from '../../hooks/useProjects';
import { useState } from 'react';

export function ProjectSpend({ project }: { project: any }) {
  const { data: spend, isLoading } = useProjectSpend(project.id);
  const { data: budget } = useBudgetCheck(project.id);
  const updateProject = useUpdateProject();
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetForm, setBudgetForm] = useState({
    monthly_budget_usd: project.monthly_budget_usd || '',
    budget_alert_pct: project.budget_alert_pct ?? 80,
    budget_kill_switch: project.budget_kill_switch ?? 0,
  });

  if (isLoading) return <div className="text-gray-500 text-sm">Loading...</div>;

  function saveBudget() {
    updateProject.mutate({
      id: project.id,
      monthly_budget_usd: budgetForm.monthly_budget_usd ? Number(budgetForm.monthly_budget_usd) : null,
      budget_alert_pct: Number(budgetForm.budget_alert_pct),
      budget_kill_switch: budgetForm.budget_kill_switch ? 1 : 0,
    });
    setEditingBudget(false);
  }

  return (
    <div className="space-y-4">
      {/* Budget settings */}
      <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-white">Budget</h3>
          <button
            onClick={() => setEditingBudget(!editingBudget)}
            className="text-xs text-indigo-400 hover:text-indigo-300"
          >
            {editingBudget ? 'Cancel' : 'Edit'}
          </button>
        </div>

        {editingBudget ? (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-gray-500">Monthly Budget (USD)</label>
              <input
                type="number"
                step="0.01"
                value={budgetForm.monthly_budget_usd}
                onChange={(e) => setBudgetForm(f => ({ ...f, monthly_budget_usd: e.target.value }))}
                placeholder="No limit"
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
              />
            </div>
            <div>
              <label className="text-xs text-gray-500">Alert at (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={budgetForm.budget_alert_pct}
                onChange={(e) => setBudgetForm(f => ({ ...f, budget_alert_pct: e.target.value }))}
                className="w-full bg-gray-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setBudgetForm(f => ({ ...f, budget_kill_switch: f.budget_kill_switch ? 0 : 1 }))}
                className={`relative w-8 h-4 rounded-full transition-colors ${budgetForm.budget_kill_switch ? 'bg-red-600' : 'bg-gray-700'}`}
              >
                <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${budgetForm.budget_kill_switch ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </button>
              <span className="text-xs text-gray-400">Kill switch (block agent runs when over budget)</span>
            </div>
            <button onClick={saveBudget} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs">
              Save Budget
            </button>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-gray-500">Monthly limit</span>
              <span className="text-gray-300">{project.monthly_budget_usd ? `$${project.monthly_budget_usd.toFixed(2)}` : 'No limit'}</span>
            </div>
            {budget && project.monthly_budget_usd && (
              <>
                <div className="flex justify-between">
                  <span className="text-gray-500">Spent</span>
                  <span className={budget.alert_triggered ? 'text-amber-400' : 'text-gray-300'}>
                    ${budget.spend.toFixed(4)} ({budget.percent}%)
                  </span>
                </div>
                <div className="bg-gray-800 rounded-full h-2">
                  <div
                    className={`rounded-full h-2 transition-all ${
                      budget.over_budget ? 'bg-red-500' : budget.alert_triggered ? 'bg-amber-500' : 'bg-green-500'
                    }`}
                    style={{ width: `${Math.min(budget.percent, 100)}%` }}
                  />
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Alert at {budget.alert_threshold}%</span>
                  <span className="text-gray-500">Kill switch: {budget.kill_switch ? 'On' : 'Off'}</span>
                </div>
                {budget.blocked && (
                  <p className="text-red-400 font-medium">Agent runs blocked — over budget</p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Month-to-date spend breakdown */}
      {spend && (
        <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-white mb-3">
            Month-to-date Spend — ${spend.total_cost.toFixed(4)}
          </h3>

          <div className="space-y-2">
            {spend.by_feature.map((f: any) => (
              <div key={f.feature} className="flex items-center gap-3">
                <span className="text-xs text-gray-400 w-36 truncate">{f.feature}</span>
                <div className="flex-1 bg-gray-800 rounded-full h-1.5">
                  <div
                    className="bg-indigo-500 rounded-full h-1.5"
                    style={{ width: `${spend.total_cost > 0 ? Math.max((f.cost / spend.total_cost) * 100, 2) : 0}%` }}
                  />
                </div>
                <span className="text-xs text-gray-300 w-20 text-right">${f.cost.toFixed(4)}</span>
                <span className="text-xs text-gray-500 w-10 text-right">{f.calls}x</span>
              </div>
            ))}
            {spend.by_feature.length === 0 && (
              <p className="text-xs text-gray-600">No AI usage this month.</p>
            )}
          </div>

          {/* Daily chart */}
          {spend.daily.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs text-gray-500 uppercase tracking-wider mb-2">Daily Spend</h4>
              <div className="flex items-end gap-1 h-16">
                {spend.daily.map((d: any) => {
                  const maxCost = Math.max(...spend.daily.map((x: any) => x.cost));
                  const height = maxCost > 0 ? (d.cost / maxCost) * 100 : 0;
                  return (
                    <div
                      key={d.day}
                      className="flex-1 bg-indigo-500/60 rounded-t hover:bg-indigo-500 transition-colors"
                      style={{ height: `${Math.max(height, 2)}%` }}
                      title={`${d.day}: $${d.cost.toFixed(4)}`}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-gray-600 mt-1">
                <span>{spend.daily[0]?.day?.slice(5)}</span>
                <span>{spend.daily[spend.daily.length - 1]?.day?.slice(5)}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
