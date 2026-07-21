// Operator-mode type definitions. Pure types — no imports, no runtime code —
// so the check script (scripts/check-modes.ts) can import registry data in Node.
// See docs/MODES.md for the manifesto, Mode Matrix, and decisions log.

export type ModeId =
  | 'inventor'
  | 'developer'
  | 'ai-operator'
  | 'ceo'
  | 'investor'
  | 'publisher'
  | 'all'
  | 'admin';

// Capability flags declared by components in componentCatalog.ts.
// Modes declare mountConstraints; the shell + check script enforce that every
// component mounted in a mode carries ALL of that mode's required flags.
//   presentationSafe — safe in front of a skeptical outsider (Investor requires)
//   aggregate        — summary/trend/goal/gap surface (CEO requires)
export type CapabilityFlag = 'presentationSafe' | 'aggregate';

export type NotificationCategory =
  | 'agent-activity' // execution queue toasts, agent runs
  | 'approvals'      // terminal approvals, prompt reviews, agent questions
  | 'inbox'          // capture inbox count
  | 'finance'        // spend/budget alerts
  | 'growth'         // publisher signals
  | 'system';        // platform health, fleet offline, registry violations

export interface ModeNavItem {
  componentId: string;            // key into componentCatalog — resolves to/label
  label?: string;                 // optional label override
  overflow?: boolean;             // lands in the "More ▾" dropdown
  popover?: 'project-list';       // preserves the List hover quick-switcher
  badge?: NotificationCategory;   // show this category's live count on the item
}

export interface ModeAccent {
  accent: string;       // --mode-accent        (raw hex, also used for swatches)
  accentSoft: string;   // --mode-accent-soft
  accentText: string;   // --mode-accent-text
  accentBorder: string; // --mode-accent-border
}

export interface ModeDefinition {
  id: ModeId;
  label: string;
  // Superuser-only personas (e.g. 'all') never appear for members and cannot
  // be assigned to them (docs/MODES.md D22).
  superuserOnly?: boolean;
  // The one-liner permanently visible in the mode header (annunciation).
  focusQuestion: string;
  accent: ModeAccent;
  // Digit for Cmd/Ctrl+<digit> switching ('0' for admin).
  shortcut: string;
  // Landing path — must resolve to a route of a componentId in `routes`.
  landing: string;
  nav: ModeNavItem[];
  // componentIds mountable as routes in this mode. Admin uses the '*ALL*'
  // sentinel (expanded by resolveRoutes) — the only see-everything surface.
  routes: string[];
  // componentIds of landing widgets (Now/Next sources, dashboards).
  widgets: string[];
  // Action ids surfaced in the CommandPalette for this mode.
  actions: string[];
  notificationCategories: NotificationCategory[];
  // Every component mounted in this mode must carry ALL of these flags.
  mountConstraints: CapabilityFlag[];
  // Subset of ProjectDetail TAB_KEYS visible in this mode ('all' = no filter).
  projectTabs: string[] | 'all';
}

export interface NowNextItem {
  id: string;
  label: string;
  to: string;
  urgency: 'now' | 'next';
}
