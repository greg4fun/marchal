// Mobile operator-mode registry — mirrors apps/web/src/modes/registry.ts
// (docs/MODES.md), remapped onto the mobile surfaces. The web registry stays
// the single source of truth for WHAT each persona is about (label, focus
// question, accent); this file only decides which mobile tabs express it.
//
// Mobile deviations from the web Mode Matrix (deliberate):
//   - Settings is visible in EVERY mode — it holds the token/server connection,
//     so hiding it can brick the app (web reaches it via the Admin corridor).
//   - Investor is web-only: mobile has no presentationSafe surface yet.
//   - CEO keeps the aggregate spirit: Board (Chairman/Revenue/Today) + Focus,
//     no Projects tab, no project detail.

import type { Ionicons } from '@expo/vector-icons';

export type MobileTab =
  | 'board'
  | 'index' // Focus
  | 'projects'
  | 'inbox'
  | 'prompts'
  | 'calendar'
  | 'settings';

export const ALL_TABS: MobileTab[] = ['board', 'index', 'projects', 'inbox', 'prompts', 'calendar', 'settings'];

// Project-detail segments on mobile (app/project/[id].tsx).
export type ProjectTab = 'tasks' | 'notes' | 'prompts';

export interface MobileMode {
  id: string;
  label: string;
  focusQuestion: string;
  accent: string;      // raw hex — tab tint, FAB, chips
  accentSoft: string;  // translucent bg
  icon: keyof typeof Ionicons.glyphMap;
  tabs: MobileTab[];
  landing: MobileTab;
  fab: boolean; // quick-capture FAB
  projectTabs: ProjectTab[] | 'all';
  superuserOnly?: boolean;
  webOnly?: boolean; // shown in the switcher but not selectable on mobile
  isCustom?: boolean;
}

export const MOBILE_MODES: MobileMode[] = [
  {
    id: 'inventor',
    label: 'Inventor',
    focusQuestion: "What's worth building next?",
    accent: '#f59e0b',
    accentSoft: 'rgba(245,158,11,0.15)',
    icon: 'bulb-outline',
    tabs: ['inbox', 'projects', 'calendar', 'settings'],
    landing: 'inbox',
    fab: true,
    projectTabs: ['tasks', 'notes'],
  },
  {
    id: 'developer',
    label: 'Developer',
    focusQuestion: 'What needs my decision right now?',
    accent: '#22c55e',
    accentSoft: 'rgba(34,197,94,0.15)',
    icon: 'code-slash-outline',
    tabs: ['index', 'projects', 'prompts', 'settings'],
    landing: 'projects',
    fab: true,
    projectTabs: ['tasks', 'prompts'],
  },
  {
    id: 'ai-operator',
    label: 'AI Operator',
    focusQuestion: 'Are the agents reliable and cost-efficient?',
    accent: '#8b5cf6',
    accentSoft: 'rgba(139,92,246,0.15)',
    icon: 'hardware-chip-outline',
    tabs: ['prompts', 'projects', 'settings'],
    landing: 'prompts',
    fab: false,
    projectTabs: ['prompts'],
  },
  {
    id: 'ceo',
    label: 'CEO',
    focusQuestion: 'Is the portfolio pointed at the goal?',
    accent: '#0ea5e9',
    accentSoft: 'rgba(14,165,233,0.15)',
    icon: 'stats-chart-outline',
    tabs: ['board', 'index', 'calendar', 'settings'],
    landing: 'board',
    fab: true,
    projectTabs: [],
  },
  {
    id: 'investor',
    label: 'Investor / Pitch',
    focusQuestion: 'Can I pitch this today and survive scrutiny?',
    accent: '#f43f5e',
    accentSoft: 'rgba(244,63,94,0.15)',
    icon: 'easel-outline',
    tabs: [],
    landing: 'settings',
    fab: false,
    projectTabs: [],
    webOnly: true,
  },
  {
    id: 'publisher',
    label: 'Publisher / Growth',
    focusQuestion: 'Is the world hearing about what’s live?',
    accent: '#14b8a6',
    accentSoft: 'rgba(20,184,166,0.15)',
    icon: 'megaphone-outline',
    tabs: ['projects', 'inbox', 'calendar', 'settings'],
    landing: 'projects',
    fab: true,
    projectTabs: ['tasks', 'notes'],
  },
  {
    id: 'all',
    label: 'All',
    focusQuestion: 'Everything at once — the pre-modes view.',
    accent: '#6366f1',
    accentSoft: 'rgba(99,102,241,0.15)',
    icon: 'apps-outline',
    tabs: [...ALL_TABS],
    landing: 'board',
    fab: true,
    projectTabs: 'all',
    superuserOnly: true,
  },
  {
    id: 'admin',
    label: 'Admin',
    focusQuestion: 'Where is everything, and is the platform itself healthy?',
    accent: '#6b7280',
    accentSoft: 'rgba(107,114,128,0.15)',
    icon: 'construct-outline',
    tabs: [...ALL_TABS],
    landing: 'settings',
    fab: true,
    projectTabs: 'all',
  },
];

export const DEFAULT_MODE_ID = 'all'; // superuser default — preserves the pre-modes 7-tab layout

// Web componentCatalog id → the mobile tab that expresses it. Used to (a) map
// Mode-Editor custom personas onto mobile tabs and (b) apply per-user catalog
// denies (user_catalog_access.visible=0) from /me/access.
const COMPONENT_TO_TAB: Record<string, MobileTab> = {
  board: 'board',
  revenue: 'board',
  today: 'board',
  'ceo-home': 'board',
  focus: 'index',
  inbox: 'inbox',
  'inventor-home': 'inbox',
  list: 'projects',
  dashboard: 'projects',
  'dev-home': 'projects',
  'publisher-home': 'projects',
  'command-centre': 'prompts',
  'prompt-library': 'prompts',
  'aiop-home': 'prompts',
  scheduler: 'calendar',
  settings: 'settings',
};

// The tab disappears only when its PRIMARY component is denied — a tab that
// aggregates several components stays if any other mapping still allows it.
const TAB_PRIMARY_COMPONENT: Record<MobileTab, string | null> = {
  board: 'board',
  index: 'focus',
  projects: 'list',
  inbox: 'inbox',
  prompts: 'command-centre',
  calendar: 'scheduler',
  settings: null, // never deniable on mobile — holds the connection settings
};

export function applyCatalogDeny(tabs: MobileTab[], catalogHidden: string[]): MobileTab[] {
  if (!catalogHidden.length) return tabs;
  const denied = new Set(catalogHidden);
  return tabs.filter((t) => {
    const primary = TAB_PRIMARY_COMPONENT[t];
    return !primary || !denied.has(primary);
  });
}

// Web projectTabs keys → mobile project-detail segments.
const PROJECT_TAB_MAP: Record<string, ProjectTab> = {
  tasks: 'tasks',
  notes: 'notes',
  command: 'prompts',
  ai: 'prompts',
};

// ── Mode Editor overrides (settings key `mode_overrides`, docs/MODES.md D20) ──
// Mobile honours: hidden built-ins, label/focusQuestion/accent patches, and
// custom personas (mapped onto mobile tabs via their nav/routes componentIds).

interface ModePatch {
  label?: string;
  focusQuestion?: string;
  accent?: { accent: string; accentSoft: string };
  nav?: { componentId: string }[];
  routes?: string[];
  projectTabs?: string[] | 'all';
  isCustom?: boolean;
}

export interface ModeOverrides {
  version: 1;
  modes: Record<string, ModePatch>;
  hidden?: string[];
}

export function mergeOverrides(overrides: ModeOverrides | null): MobileMode[] {
  const base: MobileMode[] = MOBILE_MODES.map((m) => ({ ...m, tabs: [...m.tabs] }));
  if (!overrides || overrides.version !== 1) return base;

  const hidden = new Set((overrides.hidden ?? []).filter((id) => id !== 'admin'));
  const out: MobileMode[] = [];

  for (const m of base) {
    if (hidden.has(m.id)) continue;
    const patch = overrides.modes?.[m.id];
    if (!patch || m.id === 'admin') { out.push(m); continue; }
    out.push({
      ...m,
      label: patch.label ?? m.label,
      focusQuestion: patch.focusQuestion ?? m.focusQuestion,
      accent: patch.accent?.accent ?? m.accent,
      accentSoft: patch.accent?.accentSoft ?? m.accentSoft,
    });
  }

  for (const [id, patch] of Object.entries(overrides.modes ?? {})) {
    if (MOBILE_MODES.some((m) => m.id === id) || !patch.isCustom) continue;
    const componentIds = [
      ...(patch.nav ?? []).map((n) => n.componentId),
      ...(patch.routes ?? []),
    ];
    const tabs: MobileTab[] = [];
    for (const cid of componentIds) {
      const tab = COMPONENT_TO_TAB[cid];
      if (tab && !tabs.includes(tab)) tabs.push(tab);
    }
    if (!tabs.includes('settings')) tabs.push('settings');
    const projectTabs: ProjectTab[] | 'all' =
      patch.projectTabs === 'all' || patch.projectTabs === undefined
        ? 'all'
        : (patch.projectTabs.map((t) => PROJECT_TAB_MAP[t]).filter(Boolean) as ProjectTab[]);
    out.push({
      id,
      label: patch.label ?? id,
      focusQuestion: patch.focusQuestion ?? '',
      accent: patch.accent?.accent ?? '#6366f1',
      accentSoft: patch.accent?.accentSoft ?? 'rgba(99,102,241,0.15)',
      icon: 'person-outline',
      tabs,
      landing: tabs[0] ?? 'settings',
      fab: tabs.includes('inbox') || tabs.includes('projects'),
      projectTabs,
      isCustom: true,
    });
  }

  return out;
}
