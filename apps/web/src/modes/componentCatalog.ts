// The component inventory with capability flags — the Phase 0 audit as data.
// Every routeable page and mountable widget in the platform has an entry here.
// Feeds: mode route generation (routeTable), the Admin component wall, the
// notification badge map, and the build-failing checks in scripts/check-modes.ts.
//
// `load` thunks are never INVOKED by the check script (it only reads metadata),
// so this file stays importable under Node via tsx.
//
// Flags (see docs/MODES.md §4):
//   presentationSafe — mountable in Investor mode (skeptical-outsider safe)
//   aggregate        — mountable in CEO mode (summary/trend/goal/gap surfaces)

import type { ComponentType } from 'react';
import type { CapabilityFlag, ModeId } from './types';

type Loader = () => Promise<{ default: ComponentType<any> }>;

export interface CatalogEntry {
  id: string;
  label: string;
  // Grouping key for the Admin wall; "Open in [owning mode]" target.
  owningMode: ModeId;
  flags: CapabilityFlag[];
  // Route path — present for routeable components; widgets omit it.
  route?: string;
  kind: 'route' | 'widget';
  // One-line description shown on the Admin wall tile.
  tileHint: string;
  load: Loader;
  // Optional lightweight live-summary tile safe to grid-mount on the wall.
  loadSummary?: Loader;
}

// Existing components use named exports — every thunk maps them to default.
export const COMPONENT_CATALOG: CatalogEntry[] = [
  // ── Mode homes (stable ids; implementations arrive per phase) ─────────────
  {
    id: 'inventor-home', label: 'Idea Inbox', owningMode: 'inventor', flags: [],
    route: '/inventor', kind: 'route', tileHint: 'Inventor landing — capture inbox + top scored ideas',
    load: () => import('../components/Inventor/InventorHome').then(m => ({ default: m.InventorHome })),
  },
  {
    id: 'dev-home', label: 'Decision Queue', owningMode: 'developer', flags: [],
    route: '/dev', kind: 'route', tileHint: 'Developer landing — approvals, fleet status, recent runs',
    load: () => import('../components/Developer/DeveloperHome').then(m => ({ default: m.DeveloperHome })),
  },
  {
    id: 'aiop-home', label: 'Eval Health', owningMode: 'ai-operator', flags: [],
    route: '/aiop', kind: 'route', tileHint: 'AI Operator landing — eval health board, regressions first',
    load: () => import('../components/AIOperator/AIOperatorHome').then(m => ({ default: m.AIOperatorHome })),
  },
  {
    id: 'research-library', label: 'Research', owningMode: 'inventor', flags: [],
    route: '/research', kind: 'route', tileHint: 'Knowledge layer — AI memories, saved pages, pastes',
    load: () => import('../components/Inventor/ResearchLibrary').then(m => ({ default: m.ResearchLibrary })),
  },
  {
    id: 'prompt-library', label: 'Prompt Library', owningMode: 'ai-operator', flags: [],
    route: '/prompt-library', kind: 'route', tileHint: 'Prompts as versioned assets — history + diffs',
    load: () => import('../components/AIOperator/PromptLibrary').then(m => ({ default: m.PromptLibrary })),
  },
  {
    id: 'model-routing', label: 'Routing', owningMode: 'ai-operator', flags: [],
    route: '/routing', kind: 'route', tileHint: 'Which model serves which task class',
    load: () => import('../components/AIOperator/ModelRoutingConfig').then(m => ({ default: m.ModelRoutingConfig })),
  },
  {
    id: 'costs', label: 'Costs', owningMode: 'ai-operator', flags: [],
    route: '/costs', kind: 'route', tileHint: 'Cost/Mtok by model·feature·project + spend dashboard',
    load: () => import('../components/AIOperator/CostDashboards').then(m => ({ default: m.CostDashboards })),
  },
  {
    id: 'ceo-home', label: 'Portfolio', owningMode: 'ceo', flags: ['aggregate'],
    route: '/ceo', kind: 'route', tileHint: 'CEO landing — portfolio board with weekly focus pinned',
    load: () => import('../components/CEO/PortfolioBoard').then(m => ({ default: m.PortfolioBoard })),
  },
  {
    id: 'actionables-hub', label: 'Actionables', owningMode: 'ceo', flags: ['aggregate'],
    route: '/actionables', kind: 'route', tileHint: 'Every agent followup awaiting you — review, edit, approve to task, execute, dismiss',
    load: () => import('../components/CEO/ActionablesHub').then(m => ({ default: m.ActionablesHub })),
  },
  {
    id: 'investor-home', label: 'Pitch Readiness', owningMode: 'investor', flags: ['presentationSafe'],
    route: '/investor', kind: 'route', tileHint: 'Investor landing — pitch-pack completeness per project',
    load: () => import('../components/Investor/PitchReadinessBoard').then(m => ({ default: m.PitchReadinessBoard })),
  },
  {
    id: 'pitch-pack-editor', label: 'Pitch Pack', owningMode: 'investor', flags: ['presentationSafe'],
    route: '/investor/pack/:id', kind: 'route', tileHint: 'One-pager, deck+lint, diligence answers, economics, bindings',
    load: () => import('../components/Investor/PitchPackEditor').then(m => ({ default: m.PitchPackEditor })),
  },
  {
    id: 'pitch-demo', label: 'Demo Mode', owningMode: 'investor', flags: ['presentationSafe'],
    route: '/investor/pack/:id/demo', kind: 'route', tileHint: 'Fullscreen presentation-safe deck viewer',
    load: () => import('../components/Investor/DemoMode').then(m => ({ default: m.DemoMode })),
  },
  {
    id: 'publisher-home', label: 'Next Up', owningMode: 'publisher', flags: [],
    route: '/publisher', kind: 'route', tileHint: 'Publisher landing — next publish/launch step + week calendar',
    load: () => import('../components/Publisher/PublisherHome').then(m => ({ default: m.PublisherHome })),
  },
  {
    id: 'component-wall', label: 'Component Wall', owningMode: 'admin', flags: [],
    route: '/admin/wall', kind: 'route', tileHint: 'Every platform component as inspectable tiles',
    load: () => import('../components/AdminMode/ComponentWall').then(m => ({ default: m.ComponentWall })),
  },
  {
    id: 'mode-editor', label: 'Mode Editor', owningMode: 'admin', flags: [],
    route: '/admin/modes', kind: 'route', tileHint: 'Build/modify personas — assign components per mode (UI overrides)',
    load: () => import('../components/AdminMode/ModeEditor').then(m => ({ default: m.ModeEditor })),
  },
  {
    id: 'registry-viewer', label: 'Mode Registry', owningMode: 'admin', flags: [],
    route: '/admin/registry', kind: 'route', tileHint: 'The mode registry as an inspectable table',
    load: () => import('../components/AdminMode/RegistryViewer').then(m => ({ default: m.RegistryViewer })),
  },
  {
    id: 'personality-matrix', label: 'Personalities', owningMode: 'admin', flags: [],
    route: '/admin/personalities', kind: 'route', tileHint: 'Board agent personalities — git-style version history + coaching log',
    load: () => import('../components/AdminMode/PersonalityMatrix').then(m => ({ default: m.PersonalityMatrix })),
  },
  {
    id: 'flag-audit', label: 'Flag Audit', owningMode: 'admin', flags: [],
    route: '/admin/flags', kind: 'route', tileHint: 'Capability flags + registry validation (same as the build check)',
    load: () => import('../components/AdminMode/FlagAudit').then(m => ({ default: m.FlagAudit })),
  },

  // ── Existing pages ────────────────────────────────────────────────────────
  {
    id: 'dashboard', label: 'Dashboard', owningMode: 'developer', flags: [],
    route: '/', kind: 'route', tileHint: 'Project grid with AI news + coach card',
    load: () => import('../components/Dashboard/Dashboard').then(m => ({ default: m.Dashboard })),
  },
  {
    id: 'project-detail', label: 'Project', owningMode: 'developer', flags: [],
    route: '/project/:slug', kind: 'route', tileHint: 'Project detail — tabs filtered per mode',
    load: () => import('../components/Project/ProjectDetail').then(m => ({ default: m.ProjectDetail })),
  },
  {
    id: 'spec-editor', label: 'Spec Editor', owningMode: 'inventor', flags: [],
    route: '/project/:slug/spec', kind: 'route', tileHint: 'Full-page project spec / manifesto editor',
    load: () => import('../components/Project/SpecEditor').then(m => ({ default: m.SpecEditor })),
  },
  {
    id: 'project-access', label: 'Project Access', owningMode: 'admin', flags: [],
    route: '/project/:slug/access', kind: 'route', tileHint: 'Share a project, member permission levels',
    load: () => import('../components/Project/ProjectAccess').then(m => ({ default: m.ProjectAccess })),
  },
  {
    id: 'settings', label: 'Settings', owningMode: 'admin', flags: [],
    route: '/settings', kind: 'route', tileHint: 'System / personal / account settings',
    load: () => import('../components/Settings/Settings').then(m => ({ default: m.Settings })),
  },
  {
    id: 'invitations', label: 'Invitations', owningMode: 'admin', flags: [],
    route: '/invitations', kind: 'route', tileHint: 'Pending project invitations',
    load: () => import('../components/Auth/InvitationsPage').then(m => ({ default: m.InvitationsPage })),
  },
  {
    id: 'focus', label: 'Focus', owningMode: 'ceo', flags: ['aggregate'],
    route: '/focus', kind: 'route', tileHint: 'Daily focus hub — progress ring, right-now bar',
    load: () => import('../components/Focus/FocusPage').then(m => ({ default: m.FocusPage })),
  },
  {
    id: 'inbox', label: 'Inbox', owningMode: 'inventor', flags: [],
    route: '/inbox', kind: 'route', tileHint: 'Capture inbox — process text/voice into projects',
    load: () => import('../components/Inbox/InboxProcessor').then(m => ({ default: m.InboxProcessor })),
  },
  {
    id: 'review', label: 'Weekly Review', owningMode: 'ceo', flags: ['aggregate'],
    route: '/review', kind: 'route', tileHint: 'Weekly wins / improvements / goals',
    load: () => import('../components/Focus/WeeklyReview').then(m => ({ default: m.WeeklyReview })),
  },
  {
    id: 'list', label: 'Projects', owningMode: 'developer', flags: [],
    route: '/list', kind: 'route', tileHint: 'Flat project list (renamed from "List" — less confusing)',
    load: () => import('../components/Dashboard/ListView').then(m => ({ default: m.ListView })),
  },
  {
    id: 'mindmap', label: 'Map', owningMode: 'inventor', flags: [],
    route: '/mindmap', kind: 'route', tileHint: 'Idea landscape — projects by status, pan/zoom',
    load: () => import('../components/MindMap/MindMap').then(m => ({ default: m.MindMap })),
  },
  {
    id: 'agent-runs', label: 'Agent Runs', owningMode: 'developer', flags: [],
    route: '/agent-runs', kind: 'route', tileHint: 'Global agent execution history',
    load: () => import('../components/AgentRuns/GlobalAgentRuns').then(m => ({ default: m.GlobalAgentRuns })),
  },
  {
    id: 'spend', label: 'Spend', owningMode: 'ai-operator', flags: [],
    route: '/spend', kind: 'route', tileHint: 'AI cost dashboards — tokens, per-feature breakdown',
    load: () => import('../components/Spend/SpendDashboard').then(m => ({ default: m.SpendDashboard })),
  },
  {
    id: 'browser', label: 'Browser', owningMode: 'admin', flags: [],
    route: '/browser', kind: 'route', tileHint: 'Browser sessions/snapshots (folding into Research Library)',
    load: () => import('../components/Browser/BrowserDashboard').then(m => ({ default: m.BrowserDashboard })),
  },
  {
    id: 'paperclip', label: 'Orchestrator', owningMode: 'developer', flags: [],
    route: '/paperclip', kind: 'route', tileHint: 'Dispatch commands to per-company orchestrator agents',
    load: () => import('../components/Orchestrator/OrchestratorDashboard').then(m => ({ default: m.OrchestratorDashboard })),
  },
  {
    // Board + Chairman live in CEO per decision D7 (docs/MODES.md): strategy/
    // advisory instruments, flagged aggregate. The embedded Terminal tab is
    // hidden when mounted under an aggregate-constrained mode (routeTable).
    id: 'board', label: 'Board', owningMode: 'ceo', flags: ['aggregate'],
    route: '/board', kind: 'route', tileHint: 'Board of directors — queries, meetings, chairman',
    load: () => import('../components/Board/BoardPage').then(m => ({ default: m.BoardPage })),
  },
  {
    id: 'cfo', label: 'CFO (iframe)', owningMode: 'admin', flags: [],
    route: '/cfo', kind: 'route', tileHint: 'External CFO app iframe — Admin-only (orphan, D14)',
    load: () => import('../components/CFO/CFOTab').then(m => ({ default: m.CFOTab })),
  },
  {
    id: 'command-centre', label: 'Prompts', owningMode: 'developer', flags: [],
    route: '/command-centre', kind: 'route', tileHint: 'Global prompt library + execution queue (dual-homed D9)',
    load: () => import('../components/CommandCentre/GlobalCommandCentre').then(m => ({ default: m.GlobalCommandCentre })),
  },
  {
    id: 'terminal', label: 'Terminal', owningMode: 'developer', flags: [],
    route: '/terminal', kind: 'route', tileHint: 'Legacy single terminal (deletion candidate)',
    load: () => import('../components/Terminal/Terminal').then(m => ({ default: m.TerminalPage })),
  },
  {
    id: 'terminals', label: 'Terminals', owningMode: 'developer', flags: [],
    route: '/terminals', kind: 'route', tileHint: 'Multi-pane terminals across fleet machines',
    load: () => import('../components/Terminals/TerminalsPage').then(m => ({ default: m.TerminalsPage })),
  },
  {
    // Kept in CEO per decision D8 (user, 2026-07-09) alongside Goals/Milestones.
    id: 'revenue', label: 'Revenue', owningMode: 'ceo', flags: ['aggregate'],
    route: '/revenue', kind: 'route', tileHint: 'Week-1 revenue sprint checklist (kept per D8)',
    load: () => import('../components/Revenue/RevenueClock').then(m => ({ default: m.RevenueClock })),
  },
  {
    id: 'today', label: 'Today', owningMode: 'ceo', flags: ['aggregate'],
    route: '/today', kind: 'route', tileHint: 'Executive daily brief — due tasks, waiting-on-you',
    load: () => import('../components/Today/TodayPage').then(m => ({ default: m.TodayPage })),
  },
  {
    id: 'scheduler', label: 'Scheduler', owningMode: 'developer', flags: [],
    route: '/scheduler', kind: 'route', tileHint: 'Cron jobs — prompts, check-ins, board meetings',
    load: () => import('../components/Scheduler/SchedulerPage').then(m => ({ default: m.SchedulerPage })),
  },
  {
    id: 'users-admin', label: 'Users', owningMode: 'admin', flags: [],
    route: '/admin/users', kind: 'route', tileHint: 'User accounts + per-user access grants',
    load: () => import('../components/Admin/UsersAdmin').then(m => ({ default: m.UsersAdmin })),
  },
];

export const catalogById: Map<string, CatalogEntry> = new Map(
  COMPONENT_CATALOG.map((e) => [e.id, e]),
);
