// Read-only view of the mode registry (/admin/registry) — the registry is
// config, so Admin can inspect it. Editing happens in code (registry.ts);
// this view makes the current wiring visible while building new modes.

import { useState } from 'react';
import { MODES, resolveRoutes } from '../../modes/registry';
import { catalogById } from '../../modes/componentCatalog';

export function RegistryViewer() {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-3 max-w-4xl">
      <p className="text-[12px] text-gray-500">
        Source of truth: <code className="text-gray-400">src/modes/registry.ts</code> — validated on every build by
        <code className="text-gray-400"> npm run check:modes</code>. Adding a mode = a registry entry + views (docs/MODES.md §6).
      </p>
      {MODES.map((m) => {
        const routes = resolveRoutes(m);
        const isOpen = open === m.id;
        return (
          <div key={m.id} className="rounded-xl border border-gray-800 bg-gray-900/70 overflow-hidden">
            <button
              onClick={() => setOpen(isOpen ? null : m.id)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-800/40 transition-colors"
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: m.accent.accent }} />
              <span className="text-sm font-medium text-gray-200">{m.label}</span>
              <span className="text-[11px] text-gray-500 flex-1 truncate">{m.focusQuestion}</span>
              <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-[10px] font-mono text-gray-500">⌘{m.shortcut}</kbd>
              <span className="text-[11px] text-gray-600">{routes.length} routes</span>
            </button>
            {isOpen && (
              <div className="border-t border-gray-800 px-4 py-3 grid sm:grid-cols-2 gap-4 text-[12px]">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Routes</div>
                  <ul className="space-y-1">
                    {routes.map((id) => (
                      <li key={id} className="text-gray-400">
                        <span className="text-gray-300">{catalogById.get(id)?.label ?? id}</span>
                        <span className="text-gray-600 font-mono ml-2">{catalogById.get(id)?.route}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Constraints</div>
                    <span className="text-gray-400">{m.mountConstraints.length ? m.mountConstraints.join(', ') : 'none'}</span>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Notification categories</div>
                    <span className="text-gray-400">{m.notificationCategories.length ? m.notificationCategories.join(', ') : 'silent'}</span>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Project tabs</div>
                    <span className="text-gray-400">{m.projectTabs === 'all' ? 'all' : m.projectTabs.length ? m.projectTabs.join(', ') : 'none (no project detail)'}</span>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Landing</div>
                    <span className="text-gray-400 font-mono">{m.landing}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
