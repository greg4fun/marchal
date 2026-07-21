// CEO mode landing (/ceo): "Is the portfolio pointed at the goal?"
// Aggregates ONLY (spec hard rule): weekly focus pinned on top, one card per
// project with health/spend/pitch/publish roll-ups and its single biggest gap
// named in plain words, the gap list, and goals. Every detail affordance is
// an ANNUNCIATED jump into the owning mode (OpenInModeButton) — CEO never
// expands detail inline.

import { useState } from 'react';
import {
  useCeoPortfolio, useCeoGaps, useWeeklyFocus, useSetWeeklyFocus, useUpdateIngestTask,
} from '../../hooks/useCeoPublisher';
import { OpenInModeButton } from '../../modes/ModeSwitcher';
import { GoalsMilestones } from './GoalsMilestones';
import type { ModeId } from '../../modes/types';

const HEALTH_DOT: Record<string, string> = {
  green: 'bg-green-400', amber: 'bg-amber-400', red: 'bg-red-400',
};

function WeeklyFocusPin() {
  const { data: focus } = useWeeklyFocus();
  const setFocus = useSetWeeklyFocus();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  return (
    <div className="rounded-2xl border px-4 sm:px-5 py-4 bg-gradient-to-br from-gray-900 to-gray-950" style={{ borderColor: 'var(--mode-accent-border)' }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--mode-accent-text)' }}>
            This week's focus — one thing
          </p>
          {editing ? (
            <form
              className="flex gap-2 mt-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim()) return;
                setFocus.mutate({ text: text.trim() });
                setEditing(false);
              }}
            >
              <input
                autoFocus value={text} onChange={(e) => setText(e.target.value)}
                placeholder="The single thing this week…"
                className="flex-1 bg-gray-950/60 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none"
              />
              <button type="submit" className="text-[12px] text-gray-300 hover:text-white px-2">Set</button>
            </form>
          ) : (
            <p className="text-lg sm:text-xl font-semibold text-white mt-1 truncate">
              {focus?.text || <span className="text-gray-600 font-normal text-base">No weekly focus set — pick one thing.</span>}
            </p>
          )}
          {focus?.week_start && !editing && (
            <p className="text-[11px] text-gray-600 mt-0.5">week of {focus.week_start}</p>
          )}
        </div>
        {!editing && (
          <button
            onClick={() => { setText(focus?.text || ''); setEditing(true); }}
            className="text-[11px] text-gray-500 hover:text-white border border-gray-700 hover:border-gray-500 rounded-lg px-2.5 py-1.5 flex-shrink-0 transition-colors"
          >
            {focus?.text ? 'Change' : 'Set focus'}
          </button>
        )}
      </div>
    </div>
  );
}

function GapList() {
  const { data: gaps = [], isLoading } = useCeoGaps();
  const updateIngest = useUpdateIngestTask();

  return (
    <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px] bg-amber-500/15">🕳</span>
        <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Gaps</h2>
        <span className="text-[11px] text-gray-600">{(gaps as any[]).length}</span>
      </div>
      {isLoading ? (
        <p className="text-xs text-gray-500 animate-pulse">Deriving gaps…</p>
      ) : (gaps as any[]).length === 0 ? (
        <p className="text-[12px] text-gray-500">No gaps — the portfolio is covered.</p>
      ) : (
        <ul className="space-y-1.5">
          {(gaps as any[]).slice(0, 10).map((g, i) => (
            <li key={`${g.kind}-${g.project_id ?? i}`} className="flex items-center gap-2">
              <span className="flex-1 min-w-0 text-[12px] text-gray-300 truncate">
                {g.project ? `${g.project.icon || ''} ${g.project.name}: ` : ''}{g.label}
              </span>
              <OpenInModeButton modeId={g.mode as ModeId} to={g.route}>
                Open in {String(g.mode).replace('-', ' ')}
              </OpenInModeButton>
              {g.kind === 'ingest_pending' && (
                <button
                  onClick={() => updateIngest.mutate({ id: g.ingest_task_id, status: 'dismissed' })}
                  className="text-[10px] text-gray-600 hover:text-gray-400"
                  title="Dismiss"
                >✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PortfolioBoard() {
  const { data: portfolio = [], isLoading } = useCeoPortfolio();

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <WeeklyFocusPin />

      <div className="grid lg:grid-cols-[1fr_330px] gap-5 items-start">
        {/* Portfolio cards */}
        <div className="space-y-3">
          {isLoading ? (
            <p className="text-xs text-gray-500 animate-pulse">Loading portfolio…</p>
          ) : (portfolio as any[]).length === 0 ? (
            <p className="text-[13px] text-gray-500 text-center py-8">No active projects.</p>
          ) : (
            (portfolio as any[]).map((p) => (
              <div key={p.id} className="rounded-2xl border border-gray-800 bg-gray-900/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className={`mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${HEALTH_DOT[p.health]}`} title={`health: ${p.health}`} />
                    <div className="min-w-0">
                      <span className="block text-[14px] font-semibold text-white truncate">{p.icon} {p.name}</span>
                      <span className="block text-[11px] text-gray-500 truncate">{p.status} · {p.tagline || '—'}</span>
                    </div>
                  </div>
                  <OpenInModeButton modeId="developer" to={`/project/${p.slug}`}>
                    Open in Developer
                  </OpenInModeButton>
                </div>

                {/* Aggregate strip */}
                <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[11px] text-gray-500">
                  <span>{p.open_tasks} open task{p.open_tasks === 1 ? '' : 's'}</span>
                  <span>
                    30d spend <span className="text-gray-300">${Number(p.spend_30d || 0).toFixed(0)}</span>
                    {p.monthly_budget_usd != null && <span className="text-gray-600"> / ${p.monthly_budget_usd}</span>}
                  </span>
                  <span>
                    pitch{' '}
                    {p.pitch_completeness != null
                      ? <span className="text-gray-300">{Math.round(p.pitch_completeness * 100)}%</span>
                      : <span className="text-gray-600">none</span>}
                  </span>
                  <span>
                    published 7d <span className={p.publish_7d > 0 ? 'text-gray-300' : 'text-gray-600'}>{p.publish_7d}</span>
                  </span>
                </div>

                {/* The single biggest gap, in plain words */}
                {p.biggest_gap && (
                  <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-gray-800/70">
                    <span className="text-[11px] text-amber-400/90 flex-1 truncate">⚠ {p.biggest_gap.label}</span>
                    <OpenInModeButton modeId={p.biggest_gap.mode as ModeId} to={p.biggest_gap.route}>
                      Fix in {String(p.biggest_gap.mode).replace('-', ' ')}
                    </OpenInModeButton>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Side: gaps + goals */}
        <div className="space-y-5 lg:sticky lg:top-28">
          <GapList />
          <GoalsMilestones />
        </div>
      </div>
    </div>
  );
}
