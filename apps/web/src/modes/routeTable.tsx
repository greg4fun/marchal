// Binds catalog componentIds to route paths + lazy elements. The ONLY file
// that turns ids into JSX. Mode-derived props (allowedTabs, hiddenTabs) are
// injected HERE — components stay mode-blind and receive plain props.

import { lazy, type LazyExoticComponent, type ComponentType, type ReactNode } from 'react';
import type { ModeDefinition } from './types';
import { catalogById } from './componentCatalog';
import { resolveRoutes } from './registry';

const lazyCache = new Map<string, LazyExoticComponent<ComponentType<any>>>();

function lazyFor(id: string): LazyExoticComponent<ComponentType<any>> {
  let c = lazyCache.get(id);
  if (!c) {
    const entry = catalogById.get(id);
    if (!entry) throw new Error(`routeTable: unknown componentId '${id}'`);
    c = lazy(entry.load);
    lazyCache.set(id, c);
  }
  return c;
}

export interface RouteSpec {
  path: string;
  componentId: string;
  element: (mode: ModeDefinition) => ReactNode;
}

function defaultElement(id: string) {
  return () => {
    const C = lazyFor(id);
    return <C />;
  };
}

// One row per routeable catalog entry. Most render bare; adapted components
// receive shell-computed props here.
function buildRow(id: string): RouteSpec {
  const entry = catalogById.get(id)!;
  switch (id) {
    case 'project-detail':
      return {
        path: entry.route!,
        componentId: id,
        element: (mode) => {
          const C = lazyFor(id);
          return <C allowedTabs={mode.projectTabs} />;
        },
      };
    case 'board':
      return {
        path: entry.route!,
        componentId: id,
        element: (mode) => {
          const C = lazyFor(id);
          // In aggregate-constrained modes (CEO) the board's embedded Terminal
          // ('chairman') + CFO-iframe tabs are hidden (docs/MODES.md D7).
          // Admin mounts the full board.
          const hiddenTabs = mode.mountConstraints.includes('aggregate') ? ['chairman', 'cfo'] : [];
          return <C hiddenTabs={hiddenTabs} />;
        },
      };
    default:
      return { path: entry.route!, componentId: id, element: defaultElement(id) };
  }
}

const rowCache = new Map<string, RouteSpec>();

export function routesForMode(mode: ModeDefinition): RouteSpec[] {
  return resolveRoutes(mode)
    .map((id) => catalogById.get(id))
    .filter((e): e is NonNullable<typeof e> => !!e && e.kind === 'route' && !!e.route)
    .map((e) => {
      let row = rowCache.get(e.id);
      if (!row) {
        row = buildRow(e.id);
        rowCache.set(e.id, row);
      }
      return row;
    });
}

// Fire-and-forget chunk prefetch so a mode switch lands on a warm landing.
export function prefetchModeLanding(mode: ModeDefinition) {
  const landingEntry = resolveRoutes(mode)
    .map((id) => catalogById.get(id))
    .find((e) => e?.route === mode.landing);
  landingEntry?.load().catch(() => {});
}
