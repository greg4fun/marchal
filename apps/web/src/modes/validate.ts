// Pure validation logic shared by scripts/check-modes.ts (build-failing) and
// the Admin FlagAudit view (in-browser). No React, no DOM types — must stay
// importable under Node via tsx.

import type { ModeDefinition, NotificationCategory } from './types';
import type { CatalogEntry } from './componentCatalog';

export interface ModeViolation {
  modeId: string;
  kind:
    | 'duplicate-id'
    | 'duplicate-shortcut'
    | 'unknown-component'
    | 'landing-unreachable'
    | 'constraint-violation'
    | 'nav-not-routed'
    | 'bad-category'
    | 'admin-incomplete';
  detail: string;
}

export interface ModeWarning {
  kind: 'unreachable-component';
  detail: string;
}

const KNOWN_CATEGORIES: NotificationCategory[] = [
  'agent-activity', 'approvals', 'inbox', 'finance', 'growth', 'system',
];

export function validateModes(
  modes: ModeDefinition[],
  catalog: CatalogEntry[],
  resolveRoutes: (m: ModeDefinition) => string[],
): { violations: ModeViolation[]; warnings: ModeWarning[] } {
  const violations: ModeViolation[] = [];
  const warnings: ModeWarning[] = [];
  const byId = new Map(catalog.map((e) => [e.id, e]));

  // 1. Unique ids + shortcuts
  const seenIds = new Set<string>();
  const seenShortcuts = new Set<string>();
  for (const m of modes) {
    if (seenIds.has(m.id)) violations.push({ modeId: m.id, kind: 'duplicate-id', detail: `duplicate mode id '${m.id}'` });
    seenIds.add(m.id);
    if (seenShortcuts.has(m.shortcut)) violations.push({ modeId: m.id, kind: 'duplicate-shortcut', detail: `shortcut '${m.shortcut}' already taken` });
    seenShortcuts.add(m.shortcut);
  }

  const reachable = new Set<string>();

  for (const m of modes) {
    const routes = resolveRoutes(m);
    routes.forEach((r) => reachable.add(r));

    // 2. Every referenced componentId exists
    for (const id of [...routes, ...m.widgets, ...m.nav.map((n) => n.componentId)]) {
      if (id !== '*ALL*' && !byId.has(id)) {
        violations.push({ modeId: m.id, kind: 'unknown-component', detail: `unknown componentId '${id}'` });
      }
    }

    // 3. Landing resolves to a route of a componentId in routes
    const landingEntry = routes
      .map((id) => byId.get(id))
      .find((e) => e?.route === m.landing);
    if (!landingEntry) {
      violations.push({ modeId: m.id, kind: 'landing-unreachable', detail: `landing '${m.landing}' does not match any routed component` });
    }

    // 4. mountConstraints: every routed + widget component carries ALL required flags
    if (m.mountConstraints.length > 0) {
      for (const id of [...routes, ...m.widgets]) {
        const entry = byId.get(id);
        if (!entry) continue;
        const missing = m.mountConstraints.filter((f) => !entry.flags.includes(f));
        if (missing.length > 0) {
          violations.push({
            modeId: m.id,
            kind: 'constraint-violation',
            detail: `'${id}' lacks required flag(s) [${missing.join(', ')}] for mode '${m.id}'`,
          });
        }
      }
    }

    // 5. Nav items reference routed components
    for (const n of m.nav) {
      if (byId.has(n.componentId) && !routes.includes(n.componentId)) {
        violations.push({ modeId: m.id, kind: 'nav-not-routed', detail: `nav item '${n.componentId}' is not in routes` });
      }
    }

    // 6. Notification categories are known
    for (const c of m.notificationCategories) {
      if (!KNOWN_CATEGORIES.includes(c)) {
        violations.push({ modeId: m.id, kind: 'bad-category', detail: `unknown notification category '${c}'` });
      }
    }
  }

  // 7. Admin covers 100% of routeable catalog; anything unreachable anywhere is a warning
  const admin = modes.find((m) => m.id === 'admin');
  if (admin) {
    const adminRoutes = new Set(resolveRoutes(admin));
    for (const e of catalog.filter((e) => e.kind === 'route')) {
      if (!adminRoutes.has(e.id)) {
        violations.push({ modeId: 'admin', kind: 'admin-incomplete', detail: `catalog entry '${e.id}' not reachable from Admin` });
      }
    }
  }
  for (const e of catalog.filter((e) => e.kind === 'route')) {
    if (!reachable.has(e.id)) {
      warnings.push({ kind: 'unreachable-component', detail: `'${e.id}' is not routed in any mode (dead surface)` });
    }
  }

  return { violations, warnings };
}
