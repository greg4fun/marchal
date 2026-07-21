// Honest empty-state landings for modes whose real home arrives in a later
// phase. Each names the single next action (spec §10) instead of faking content.
// Replaced per phase by swapping the catalog `load` thunk — the id, route, and
// registry entry stay stable.

import type { ComponentType } from 'react';
import type { ModeId } from './types';

const COPY: Record<ModeId, { title: string; body: string; next: string }> = {
  inventor: {
    title: 'Idea Inbox',
    body: 'The Inventor home (scored ideas + research library) arrives in Phase 3.',
    next: 'Until then: process captures in Inbox, or press ⌘N to capture an idea now.',
  },
  developer: {
    title: 'Decision Queue',
    body: 'The Developer home (approval queue + fleet status) arrives in Phase 2.',
    next: 'Until then: open Terminals or Prompts from the nav.',
  },
  'ai-operator': {
    title: 'Eval Health',
    body: 'The AI Operator home (eval health board) arrives in Phase 3.',
    next: 'Until then: open Prompts, Agent Runs, or Spend from the nav.',
  },
  ceo: {
    title: 'Portfolio',
    body: 'The CEO home (portfolio board with weekly focus) arrives in Phase 4.',
    next: 'Until then: open Today or Board from the nav.',
  },
  investor: {
    title: 'Pitch Readiness',
    body: 'Pitch Packs (deck, diligence answers, unit economics) arrive in Phase 5.',
    next: 'Nothing presentation-unsafe can mount here — this mode stays silent until then.',
  },
  publisher: {
    title: 'Next Up',
    body: 'Growth Tracks (channels, calendar, launch playbooks) arrive in Phase 4.',
    next: 'Until then: open a project and work its Plan tab.',
  },
  all: {
    title: 'Everything',
    body: 'The All persona shows the pre-modes view.',
    next: 'Every component is in the nav or the More menu.',
  },
  admin: {
    title: 'Component Wall',
    body: 'The component wall (every platform component as inspectable tiles) arrives in Phase 2.',
    next: 'Until then: Settings and Users are in the nav.',
  },
};

export function makePlaceholder(modeId: ModeId): ComponentType {
  function Placeholder() {
    const copy = COPY[modeId];
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div
          className="w-12 h-12 rounded-full mb-4 border-2 flex items-center justify-center text-lg"
          style={{ borderColor: 'var(--mode-accent-border)', background: 'var(--mode-accent-soft)' }}
        >
          <span style={{ color: 'var(--mode-accent-text)' }}>◈</span>
        </div>
        <h1 className="text-lg font-semibold text-white mb-1">{copy.title}</h1>
        <p className="text-sm text-gray-400 max-w-md">{copy.body}</p>
        <p className="text-xs text-gray-500 mt-3 max-w-md">{copy.next}</p>
      </div>
    );
  }
  Placeholder.displayName = `ModeLandingPlaceholder(${modeId})`;
  return Placeholder;
}
