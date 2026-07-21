// THE mode registry — single source of truth for the operator-mode system.
// Pure data: adding a mode is a new entry here + its views (docs/MODES.md §6).
// Validated on every build by scripts/check-modes.ts; violations fail the build.
//
// Components never read this to ask "which mode am I in" — the shell
// (App.tsx route generation, Layout nav, routeTable props) consumes it.

import type { ModeDefinition, ModeId } from './types';
import { COMPONENT_CATALOG } from './componentCatalog';

// Shared utility surfaces present in every working mode EXCEPT the
// constraint-bearing ones (CEO = aggregate-only, Investor = presentationSafe-only).
// Settings/access/invitations are reached from those two via Admin (Cmd+0) —
// the service corridor is the designed path (docs/MODES.md D3).
const UTILITY_ROUTES = ['settings', 'invitations', 'project-access'];

export const MODES: ModeDefinition[] = [
  {
    id: 'inventor',
    label: 'Inventor',
    focusQuestion: "What's worth building next?",
    accent: {
      accent: '#f59e0b',
      accentSoft: 'rgba(245,158,11,0.12)',
      accentText: '#fbbf24',
      accentBorder: 'rgba(245,158,11,0.4)',
    },
    shortcut: '1',
    landing: '/inventor',
    nav: [
      { componentId: 'inventor-home' },
      { componentId: 'inbox', badge: 'inbox' },
      { componentId: 'research-library' },
      { componentId: 'mindmap' },
      { componentId: 'list', popover: 'project-list' },
    ],
    routes: ['inventor-home', 'inbox', 'research-library', 'mindmap', 'list', 'project-detail', 'spec-editor', ...UTILITY_ROUTES],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['inbox'],
    mountConstraints: [],
    projectTabs: ['tasks', 'spec', 'notes', 'plan', 'files'],
  },
  {
    id: 'developer',
    label: 'Developer',
    focusQuestion: 'What needs my decision right now?',
    accent: {
      accent: '#22c55e',
      accentSoft: 'rgba(34,197,94,0.12)',
      accentText: '#4ade80',
      accentBorder: 'rgba(34,197,94,0.4)',
    },
    shortcut: '2',
    landing: '/dev',
    nav: [
      { componentId: 'dev-home', badge: 'approvals' },
      { componentId: 'terminals' },
      { componentId: 'command-centre' },
      { componentId: 'agent-runs', badge: 'agent-activity' },
      { componentId: 'list', popover: 'project-list' },
      { componentId: 'dashboard', overflow: true },
      { componentId: 'scheduler', overflow: true },
      { componentId: 'paperclip', overflow: true },
      { componentId: 'terminal', overflow: true },
    ],
    routes: [
      'dev-home', 'terminals', 'terminal', 'command-centre', 'agent-runs',
      'scheduler', 'paperclip', 'list', 'dashboard', 'project-detail', 'spec-editor',
      ...UTILITY_ROUTES,
    ],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['approvals', 'agent-activity'],
    mountConstraints: [],
    projectTabs: ['tasks', 'spec', 'command', 'terminal', 'web-terminal', 'vscode', 'agent-runs', 'workflow', 'files', 'vcs'],
  },
  {
    id: 'ai-operator',
    label: 'AI Operator',
    focusQuestion: 'Are the agents reliable and cost-efficient?',
    accent: {
      accent: '#8b5cf6',
      accentSoft: 'rgba(139,92,246,0.12)',
      accentText: '#a78bfa',
      accentBorder: 'rgba(139,92,246,0.4)',
    },
    shortcut: '3',
    landing: '/aiop',
    nav: [
      { componentId: 'aiop-home' },
      { componentId: 'prompt-library' },
      { componentId: 'agent-runs', label: 'Traces', badge: 'agent-activity' },
      { componentId: 'model-routing' },
      { componentId: 'costs' },
      { componentId: 'command-centre', overflow: true },
    ],
    routes: ['aiop-home', 'prompt-library', 'model-routing', 'costs', 'command-centre', 'agent-runs', 'spend', 'project-detail', ...UTILITY_ROUTES],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['agent-activity'],
    mountConstraints: [],
    projectTabs: ['ai', 'agent-runs', 'command', 'workflow', 'spec'],
  },
  {
    id: 'ceo',
    label: 'CEO',
    focusQuestion: 'Is the portfolio pointed at the goal?',
    accent: {
      accent: '#0ea5e9',
      accentSoft: 'rgba(14,165,233,0.12)',
      accentText: '#38bdf8',
      accentBorder: 'rgba(14,165,233,0.4)',
    },
    shortcut: '4',
    landing: '/ceo',
    // Aggregate-only (spec hard rule): no project-detail, no settings, no
    // operational surfaces. Detail is always a jump into the owning mode.
    nav: [
      { componentId: 'ceo-home' },
      { componentId: 'actionables-hub', badge: 'approvals' },
      { componentId: 'today' },
      { componentId: 'board' },
      { componentId: 'revenue' },
      { componentId: 'focus' },
      { componentId: 'review', overflow: true },
    ],
    routes: ['ceo-home', 'actionables-hub', 'today', 'board', 'revenue', 'focus', 'review'],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['finance', 'approvals'],
    mountConstraints: ['aggregate'],
    projectTabs: [],
  },
  {
    id: 'investor',
    label: 'Investor / Pitch',
    focusQuestion: 'Can I pitch this today and survive scrutiny?',
    accent: {
      accent: '#f43f5e',
      accentSoft: 'rgba(244,63,94,0.12)',
      accentText: '#fb7185',
      accentBorder: 'rgba(244,63,94,0.4)',
    },
    shortcut: '5',
    landing: '/investor',
    nav: [{ componentId: 'investor-home' }],
    // presentationSafe-only (spec hard rule): everything here is curated.
    routes: ['investor-home', 'pitch-pack-editor', 'pitch-demo'],
    widgets: [],
    actions: [],
    // Silence — this is a presentation surface.
    notificationCategories: [],
    mountConstraints: ['presentationSafe'],
    projectTabs: [],
  },
  {
    id: 'publisher',
    label: 'Publisher / Growth',
    focusQuestion: 'Is the world hearing about what’s live?',
    accent: {
      accent: '#14b8a6',
      accentSoft: 'rgba(20,184,166,0.12)',
      accentText: '#2dd4bf',
      accentBorder: 'rgba(20,184,166,0.4)',
    },
    shortcut: '6',
    landing: '/publisher',
    nav: [
      { componentId: 'publisher-home' },
      { componentId: 'dashboard', label: 'Products' },
      { componentId: 'list', popover: 'project-list' },
    ],
    routes: ['publisher-home', 'dashboard', 'list', 'project-detail', ...UTILITY_ROUTES],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['growth'],
    mountConstraints: [],
    projectTabs: ['notes', 'files', 'tasks', 'plan', 'spec'],
  },
  {
    // The everything persona (D22): the pre-modes superuser view as a proper
    // working mode. Superuser-only — never visible to or assignable to
    // members; Admin remains the utilitarian corridor, this is the styled
    // "just show me everything" escape hatch.
    id: 'all',
    label: 'All',
    superuserOnly: true,
    focusQuestion: 'Everything at once — the pre-modes view.',
    accent: {
      accent: '#6366f1',
      accentSoft: 'rgba(99,102,241,0.12)',
      accentText: '#818cf8',
      accentBorder: 'rgba(99,102,241,0.4)',
    },
    shortcut: '8',
    landing: '/today',
    nav: [
      { componentId: 'today' },
      { componentId: 'revenue' },
      { componentId: 'focus' },
      { componentId: 'dashboard' },
      { componentId: 'list', popover: 'project-list' },
      { componentId: 'terminals' },
      { componentId: 'board' },
      { componentId: 'command-centre' },
      { componentId: 'settings' },
      { componentId: 'mindmap', overflow: true },
      { componentId: 'inbox', overflow: true, badge: 'inbox' },
      { componentId: 'review', overflow: true },
      { componentId: 'paperclip', overflow: true },
      { componentId: 'scheduler', overflow: true },
      { componentId: 'browser', overflow: true },
      { componentId: 'agent-runs', overflow: true },
      { componentId: 'spend', overflow: true },
      { componentId: 'terminal', overflow: true },
      { componentId: 'inventor-home', overflow: true },
      { componentId: 'dev-home', overflow: true },
      { componentId: 'aiop-home', overflow: true },
      { componentId: 'ceo-home', overflow: true },
      { componentId: 'actionables-hub', overflow: true },
      { componentId: 'investor-home', overflow: true },
      { componentId: 'publisher-home', overflow: true },
      { componentId: 'research-library', overflow: true },
      { componentId: 'prompt-library', overflow: true },
      { componentId: 'costs', overflow: true },
    ],
    routes: ['*ALL*'],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['agent-activity', 'approvals', 'inbox', 'finance', 'growth', 'system'],
    mountConstraints: [],
    projectTabs: 'all',
  },
  {
    id: 'admin',
    label: 'Admin',
    focusQuestion: 'Where is everything, and is the platform itself healthy?',
    // Deliberately monochrome — the service corridor is not a living room.
    accent: {
      accent: '#6b7280',
      accentSoft: 'rgba(107,114,128,0.12)',
      accentText: '#9ca3af',
      accentBorder: 'rgba(107,114,128,0.4)',
    },
    shortcut: '0',
    landing: '/admin/wall',
    nav: [
      { componentId: 'component-wall', badge: 'system' },
      { componentId: 'mode-editor' },
      { componentId: 'personality-matrix' },
      { componentId: 'registry-viewer' },
      { componentId: 'flag-audit' },
      { componentId: 'users-admin' },
      { componentId: 'settings' },
    ],
    // The ONLY see-everything surface (docs/MODES.md §1). Expanded from the
    // catalog by resolveRoutes so new components are Admin-reachable by default.
    routes: ['*ALL*'],
    widgets: [],
    actions: ['quick-add'],
    notificationCategories: ['system', 'approvals', 'agent-activity', 'inbox', 'finance', 'growth'],
    mountConstraints: [],
    projectTabs: 'all',
  },
];

export const modeById: Map<ModeId, ModeDefinition> = new Map(MODES.map((m) => [m.id, m]));

export const DEFAULT_MODE: ModeId = 'developer';

// Expands Admin's '*ALL*' sentinel to every routeable catalog id.
export function resolveRoutes(mode: ModeDefinition): string[] {
  if (mode.routes.includes('*ALL*')) {
    return COMPONENT_CATALOG.filter((e) => e.kind === 'route').map((e) => e.id);
  }
  return mode.routes;
}
