// Capability-flag audit (/admin/flags) — runs the SAME validation the build
// enforces (src/modes/validate.ts), in the browser, plus the full flag table:
// which components are presentationSafe, which are aggregate, which are
// orphans (owned by admin / unreachable in working modes).

import { useMemo } from 'react';
import { MODES, resolveRoutes } from '../../modes/registry';
import { COMPONENT_CATALOG } from '../../modes/componentCatalog';
import { validateModes } from '../../modes/validate';
import { modeById } from '../../modes/registry';

export function FlagAudit() {
  const { violations, warnings } = useMemo(
    () => validateModes(MODES, COMPONENT_CATALOG, resolveRoutes),
    [],
  );

  // Which working modes reach each component (admin excluded — it reaches all).
  const reachIndex = useMemo(() => {
    const idx = new Map<string, string[]>();
    for (const m of MODES.filter((m) => m.id !== 'admin')) {
      for (const id of resolveRoutes(m)) {
        idx.set(id, [...(idx.get(id) ?? []), m.label]);
      }
    }
    return idx;
  }, []);

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Verdict — same output the build check enforces */}
      <div className={`rounded-xl border px-4 py-3 ${
        violations.length === 0
          ? 'border-green-500/30 bg-green-500/5 text-green-400'
          : 'border-red-500/40 bg-red-500/10 text-red-300'
      }`}>
        <div className="text-sm font-semibold">
          {violations.length === 0 ? '✓ Registry valid — the build check passes' : `✗ ${violations.length} violation(s) — the build is failing`}
        </div>
        {violations.map((v, i) => (
          <div key={i} className="text-[12px] mt-1 font-mono">[{v.modeId}] {v.kind}: {v.detail}</div>
        ))}
        {warnings.map((w, i) => (
          <div key={i} className="text-[12px] mt-1 font-mono text-amber-400">⚠ {w.detail}</div>
        ))}
      </div>

      {/* Flag table */}
      <div className="rounded-xl border border-gray-800 overflow-hidden">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="bg-gray-900 text-gray-500 text-left">
              <th className="px-3 py-2 font-medium">Component</th>
              <th className="px-3 py-2 font-medium">Owner</th>
              <th className="px-3 py-2 font-medium text-center">presentationSafe</th>
              <th className="px-3 py-2 font-medium text-center">aggregate</th>
              <th className="px-3 py-2 font-medium">Reachable from</th>
            </tr>
          </thead>
          <tbody>
            {COMPONENT_CATALOG.filter((e) => e.kind === 'route').map((e) => {
              const reach = reachIndex.get(e.id) ?? [];
              const orphan = reach.length === 0;
              return (
                <tr key={e.id} className="border-t border-gray-800/70">
                  <td className="px-3 py-2 text-gray-300">{e.label}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-gray-400">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: modeById.get(e.owningMode)?.accent.accent }} />
                      {modeById.get(e.owningMode)?.label}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center">{e.flags.includes('presentationSafe') ? <span className="text-rose-300">✓</span> : <span className="text-gray-700">—</span>}</td>
                  <td className="px-3 py-2 text-center">{e.flags.includes('aggregate') ? <span className="text-sky-300">✓</span> : <span className="text-gray-700">—</span>}</td>
                  <td className="px-3 py-2">
                    {orphan
                      ? <span className="text-amber-400">Admin only (orphan)</span>
                      : <span className="text-gray-500">{reach.join(', ')}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
