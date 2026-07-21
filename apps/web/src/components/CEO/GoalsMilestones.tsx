// Portfolio goals + milestones — the CEO's authored layer (everything else on
// the portfolio board is derived from live data).

import { useState } from 'react';
import {
  useGoals, useCreateGoal, useUpdateGoal, useCreateMilestone, useUpdateMilestone,
} from '../../hooks/useCeoPublisher';

export function GoalsMilestones() {
  const { data: goals = [], isLoading } = useGoals();
  const createGoal = useCreateGoal();
  const updateGoal = useUpdateGoal();
  const createMilestone = useCreateMilestone();
  const updateMilestone = useUpdateMilestone();
  const [newGoal, setNewGoal] = useState('');
  const [newMilestone, setNewMilestone] = useState<{ goalId: string; title: string } | null>(null);

  const active = (goals as any[]).filter((g) => g.status === 'active');

  return (
    <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>🎯</span>
        <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Goals</h2>
      </div>

      {isLoading ? (
        <p className="text-xs text-gray-500 animate-pulse">Loading…</p>
      ) : active.length === 0 ? (
        <p className="text-[12px] text-gray-600 mb-3">No active goals — set the first one below.</p>
      ) : (
        <ul className="space-y-3 mb-3">
          {active.map((g: any) => (
            <li key={g.id} className="rounded-xl border border-gray-800 bg-gray-950/40 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-[13px] text-gray-200">{g.project_icon ? `${g.project_icon} ` : ''}{g.title}</span>
                  <span className="block text-[11px] text-gray-600 mt-0.5">
                    {g.project_name || 'Portfolio'}{g.target_date ? ` · by ${g.target_date}` : ''}
                  </span>
                </div>
                <button
                  onClick={() => updateGoal.mutate({ id: g.id, status: 'achieved' })}
                  className="text-[10px] text-gray-500 hover:text-green-300 border border-gray-700 hover:border-green-500/50 rounded px-1.5 py-0.5 flex-shrink-0 transition-colors"
                >
                  achieved
                </button>
              </div>
              {(g.milestones || []).length > 0 && (
                <ul className="mt-2 space-y-1 border-l border-gray-800 pl-3">
                  {g.milestones.map((m: any) => (
                    <li key={m.id} className="flex items-center gap-2 text-[12px]">
                      <button
                        onClick={() => updateMilestone.mutate({ id: m.id, status: m.status === 'done' ? 'pending' : 'done' })}
                        className={`w-3.5 h-3.5 rounded border flex-shrink-0 ${m.status === 'done' ? 'bg-green-500/30 border-green-500' : 'border-gray-600'}`}
                      />
                      <span className={m.status === 'done' ? 'text-gray-600 line-through' : 'text-gray-400'}>{m.title}</span>
                      {m.due_date && <span className="text-gray-700">{m.due_date}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {newMilestone !== null && newMilestone.goalId === g.id ? (
                <form
                  className="flex gap-1.5 mt-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const title = newMilestone?.title.trim();
                    if (!title) return;
                    createMilestone.mutate({ goalId: g.id, title });
                    setNewMilestone(null);
                  }}
                >
                  <input
                    autoFocus value={newMilestone.title}
                    onChange={(e) => setNewMilestone({ goalId: g.id, title: e.target.value })}
                    placeholder="Milestone…"
                    className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded px-2 py-1 text-[11px] text-gray-200 focus:outline-none"
                  />
                  <button type="submit" className="text-[10px] text-gray-400 hover:text-white px-1.5">add</button>
                </form>
              ) : (
                <button onClick={() => setNewMilestone({ goalId: g.id, title: '' })} className="text-[10px] text-gray-600 hover:text-gray-400 mt-1.5 transition-colors">
                  + milestone
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newGoal.trim()) return;
          createGoal.mutate({ title: newGoal.trim() });
          setNewGoal('');
        }}
      >
        <input
          value={newGoal}
          onChange={(e) => setNewGoal(e.target.value)}
          placeholder="New goal…"
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500"
        />
        <button
          type="submit" disabled={!newGoal.trim() || createGoal.isPending}
          className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40"
        >
          Set goal
        </button>
      </form>
    </div>
  );
}
