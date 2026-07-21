// Mode Editor (/admin/modes) — build and modify operator personas in the UI
// (docs/MODES.md D20). Patch built-in modes, create new ones, choose exactly
// which components each persona sees. Every change is validated with the SAME
// rules the build enforces before it can be saved; capability flags stay
// code-defined; Admin itself is not editable so nothing can become
// unreachable. Storage is vendor-neutral: server key/value store or pure
// localStorage, plus JSON export/import for portability anywhere.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  emptyOverrides, getStore, getStorePreference, setStorePreference, loadOverrides,
  mergeOverrides, validateMerged, BASE_MODES,
  type ModeOverrides, type ModePatch, type StoreKind,
} from '../../modes/overrides';
import { COMPONENT_CATALOG, catalogById } from '../../modes/componentCatalog';
import type { CapabilityFlag, ModeDefinition, NotificationCategory } from '../../modes/types';

const PROJECT_TAB_KEYS = ['tasks', 'notes', 'plan', 'command', 'terminal', 'web-terminal', 'vscode', 'ai', 'agent-runs', 'workflow', 'files', 'spend', 'vcs'];
const CATEGORIES: NotificationCategory[] = ['agent-activity', 'approvals', 'inbox', 'finance', 'growth', 'system'];
const FLAGS: CapabilityFlag[] = ['presentationSafe', 'aggregate'];
const SHORTCUTS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

// Derive the soft/text/border shades from one base hex so the operator picks
// a single colour.
function accentFromHex(hex: string) {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16), g = parseInt(m.slice(2, 4), 16), b = parseInt(m.slice(4, 6), 16);
  const lighten = (v: number) => Math.min(255, Math.round(v + (255 - v) * 0.35));
  const text = `#${[r, g, b].map((v) => lighten(v).toString(16).padStart(2, '0')).join('')}`;
  return {
    accent: hex,
    accentSoft: `rgba(${r},${g},${b},0.12)`,
    accentText: text,
    accentBorder: `rgba(${r},${g},${b},0.4)`,
  };
}

export function ModeEditor() {
  const [overrides, setOverrides] = useState<ModeOverrides>(emptyOverrides());
  const [loaded, setLoaded] = useState(false);
  const [storeKind, setStoreKind] = useState<StoreKind>(getStorePreference());
  const [selected, setSelected] = useState<string>('inventor');
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadOverrides().then((o) => { if (o) setOverrides(o); setLoaded(true); });
  }, []);

  // Live preview of the merged registry + validation (same rules as the build).
  const merged = useMemo(() => mergeOverrides(overrides), [overrides]);
  const violations = useMemo(() => validateMerged(merged), [merged]);

  const mode = merged.find((m) => m.id === selected);
  const isBuiltIn = BASE_MODES.some((m) => m.id === selected);
  const isAdmin = selected === 'admin';
  const isHidden = (overrides.hidden ?? []).includes(selected);

  function patchMode(patch: Partial<ModePatch>) {
    setOverrides((o) => ({
      ...o,
      modes: { ...o.modes, [selected]: { ...(o.modes[selected] ?? (isBuiltIn ? {} : { isCustom: true })), ...patch } },
    }));
  }

  function toggleRoute(componentId: string) {
    if (!mode) return;
    const has = mode.routes.includes(componentId);
    let routes = has ? mode.routes.filter((r) => r !== componentId) : [...mode.routes, componentId];
    // Nav items must reference routed components — drop them together.
    let nav = mode.nav.filter((n) => routes.includes(n.componentId));
    let landing = mode.landing;
    // Landing must stay reachable — repoint to the first routed component.
    const landingStillValid = routes.some((id) => catalogById.get(id)?.route === landing);
    if (!landingStillValid) landing = catalogById.get(routes[0] ?? '')?.route ?? '/';
    patchMode({ routes, nav, landing });
  }

  function toggleNav(componentId: string, overflow = false) {
    if (!mode) return;
    const existing = mode.nav.find((n) => n.componentId === componentId);
    let nav;
    if (!existing) nav = [...mode.nav, { componentId, ...(overflow ? { overflow: true } : {}) }];
    else if (!!existing.overflow !== overflow) nav = mode.nav.map((n) => n.componentId === componentId ? { ...n, overflow } : n);
    else nav = mode.nav.filter((n) => n.componentId !== componentId);
    patchMode({ nav });
  }

  function createMode() {
    const label = prompt('Name for the new persona (e.g. "Trader", "Ops")?')?.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    if (!id || merged.some((m) => m.id === id)) { setError(`A mode with id "${id}" already exists`); return; }
    const usedShortcuts = new Set(merged.map((m) => m.shortcut));
    const shortcut = SHORTCUTS.slice(1).find((s) => !usedShortcuts.has(s)) ?? '';
    setOverrides((o) => ({
      ...o,
      modes: {
        ...o.modes,
        [id]: {
          isCustom: true,
          label,
          focusQuestion: 'What is this persona for?',
          accent: accentFromHex('#e879f9'),
          shortcut,
          routes: ['dashboard', 'list', 'project-detail', 'settings'],
          nav: [{ componentId: 'dashboard' }, { componentId: 'list' }],
          landing: '/',
          projectTabs: 'all',
          notificationCategories: [],
          mountConstraints: [],
        },
      },
    }));
    setSelected(id);
  }

  function deleteOrHide() {
    if (isAdmin) return;
    if (isBuiltIn) {
      setOverrides((o) => ({
        ...o,
        hidden: isHidden ? (o.hidden ?? []).filter((h) => h !== selected) : [...(o.hidden ?? []), selected],
      }));
    } else {
      setOverrides((o) => {
        const modes = { ...o.modes };
        delete modes[selected];
        return { ...o, modes };
      });
      setSelected('inventor');
    }
  }

  async function save() {
    if (violations.length > 0) return;
    setSaving(true); setError(null);
    try {
      setStorePreference(storeKind);
      await getStore(storeKind).save(overrides);
      setSavedFlash(true);
      // Modes are boot-time config — a reload keeps every consumer coherent.
      setTimeout(() => window.location.reload(), 600);
    } catch (e: any) {
      setError(`Save failed (${storeKind} store): ${e?.message || e}`);
      setSaving(false);
    }
  }

  async function resetAll() {
    if (!confirm('Discard ALL mode overrides and return to the code registry?')) return;
    try { await getStore('server').clear(); } catch {}
    try { await getStore('local').clear(); } catch {}
    window.location.reload();
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(overrides, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'marshal-mode-overrides.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importJson(file: File) {
    file.text().then((text) => {
      try {
        const parsed = JSON.parse(text);
        if (parsed?.version !== 1 || typeof parsed?.modes !== 'object') throw new Error('not a mode-overrides file');
        setOverrides(parsed);
        setError(null);
      } catch (e: any) { setError(`Import failed: ${e?.message || e}`); }
    });
  }

  if (!loaded) return <p className="text-xs text-gray-500 animate-pulse">Loading overrides…</p>;

  return (
    <div className="space-y-4">
      {/* Toolbar: storage + portability */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-800 bg-gray-900/60 px-3.5 py-2.5">
        <span className="text-[11px] text-gray-500">Store:</span>
        {(['server', 'local'] as StoreKind[]).map((k) => (
          <button
            key={k} onClick={() => setStoreKind(k)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
              storeKind === k ? 'border-gray-500 text-white bg-gray-800' : 'border-gray-800 text-gray-500 hover:text-gray-300'
            }`}
            title={k === 'server'
              ? 'Generic key/value settings endpoint — works with any backend (D1, SQLite, Postgres…)'
              : 'Browser localStorage — fully local hosting, zero backend'}
          >
            {k === 'server' ? 'Server (key/value)' : 'Local (browser)'}
          </button>
        ))}
        <span className="flex-1" />
        <button onClick={exportJson} className="text-[11px] text-gray-400 hover:text-white border border-gray-700 rounded-lg px-2.5 py-1 transition-colors">Export JSON</button>
        <button onClick={() => fileRef.current?.click()} className="text-[11px] text-gray-400 hover:text-white border border-gray-700 rounded-lg px-2.5 py-1 transition-colors">Import JSON</button>
        <input ref={fileRef} type="file" accept="application/json" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
        <button onClick={resetAll} className="text-[11px] text-red-400/80 hover:text-red-300 border border-red-500/30 rounded-lg px-2.5 py-1 transition-colors">Reset all</button>
      </div>

      {/* Validation verdict — the same rules the build enforces */}
      <div className={`rounded-xl border px-3.5 py-2.5 ${
        violations.length === 0 ? 'border-green-500/30 bg-green-500/5' : 'border-red-500/40 bg-red-500/10'
      }`}>
        <div className="flex items-center gap-3">
          <span className={`text-[12px] font-semibold ${violations.length === 0 ? 'text-green-400' : 'text-red-300'}`}>
            {violations.length === 0 ? '✓ Valid — safe to save' : `✗ ${violations.length} violation(s) — fix before saving`}
          </span>
          <span className="flex-1" />
          <button
            onClick={save}
            disabled={violations.length > 0 || saving}
            className="text-[12px] font-medium rounded-lg px-4 py-1.5 border transition-all active:scale-95 disabled:opacity-40"
            style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
          >
            {saving ? (savedFlash ? 'Saved — reloading…' : 'Saving…') : 'Save & apply'}
          </button>
        </div>
        {violations.slice(0, 5).map((v, i) => (
          <p key={i} className="text-[11px] text-red-300/90 font-mono mt-1">[{v.modeId}] {v.kind}: {v.detail}</p>
        ))}
        {error && <p className="text-[11px] text-red-300 mt-1">{error}</p>}
      </div>

      <div className="grid lg:grid-cols-[240px_1fr] gap-4 items-start">
        {/* Mode list */}
        <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-2 space-y-0.5 lg:sticky lg:top-28">
          {merged.map((m) => (
            <button
              key={m.id}
              onClick={() => setSelected(m.id)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                selected === m.id ? 'bg-gray-800' : 'hover:bg-gray-800/50'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: m.accent.accent }} />
              <span className={`text-[13px] flex-1 truncate ${selected === m.id ? 'text-white' : 'text-gray-300'}`}>{m.label}</span>
              {!BASE_MODES.some((b) => b.id === m.id) && <span className="text-[9px] text-fuchsia-300 border border-fuchsia-500/40 rounded px-1">custom</span>}
              {m.id === 'admin' && <span className="text-[9px] text-gray-600 border border-gray-700 rounded px-1">code</span>}
            </button>
          ))}
          {(overrides.hidden ?? []).map((id) => (
            <button key={id} onClick={() => setSelected(id)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left opacity-50 ${selected === id ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}>
              <span className="w-2.5 h-2.5 rounded-full bg-gray-700 flex-shrink-0" />
              <span className="text-[13px] text-gray-500 flex-1 truncate line-through">{BASE_MODES.find((m) => m.id === id)?.label ?? id}</span>
              <span className="text-[9px] text-gray-600">hidden</span>
            </button>
          ))}
          <button
            onClick={createMode}
            className="w-full mt-1 px-2.5 py-2 rounded-lg text-left text-[13px] text-gray-400 hover:text-white border border-dashed border-gray-700 hover:border-gray-500 transition-colors"
          >
            + New persona
          </button>
        </div>

        {/* Editor panel */}
        {isAdmin ? (
          <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-5">
            <p className="text-[13px] text-gray-300 font-medium">Admin is defined in code.</p>
            <p className="text-[12px] text-gray-500 mt-1">
              The service corridor always reaches 100% of components — keeping it out of the editor guarantees
              nothing you build here can ever become unreachable. Edit <code className="text-gray-400">src/modes/registry.ts</code> if you must.
            </p>
          </div>
        ) : isHidden ? (
          <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-5">
            <p className="text-[13px] text-gray-400">This built-in mode is hidden from the switcher.</p>
            <button onClick={deleteOrHide} className="mt-2 text-[12px] text-gray-300 hover:text-white border border-gray-700 rounded-lg px-3 py-1.5 transition-colors">Unhide</button>
          </div>
        ) : mode ? (
          <div className="space-y-4">
            {/* Identity */}
            <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[10px] uppercase tracking-wide text-gray-600">Label</span>
                <input value={mode.label} onChange={(e) => patchMode({ label: e.target.value })}
                  className="w-full mt-1 bg-gray-950/60 border border-gray-700 rounded-lg px-2.5 py-1.5 text-[13px] text-white focus:outline-none focus:border-gray-500" />
              </label>
              <label className="block">
                <span className="text-[10px] uppercase tracking-wide text-gray-600">Shortcut (Ctrl/⌘ + digit)</span>
                <select value={mode.shortcut} onChange={(e) => patchMode({ shortcut: e.target.value })}
                  className="w-full mt-1 bg-gray-950/60 border border-gray-700 rounded-lg px-2 py-1.5 text-[13px] text-gray-200">
                  {SHORTCUTS.map((sc) => <option key={sc} value={sc}>{sc || '(none)'}</option>)}
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[10px] uppercase tracking-wide text-gray-600">Focus question — the one thing this persona answers</span>
                <input value={mode.focusQuestion} onChange={(e) => patchMode({ focusQuestion: e.target.value })}
                  className="w-full mt-1 bg-gray-950/60 border border-gray-700 rounded-lg px-2.5 py-1.5 text-[13px] text-gray-200 focus:outline-none focus:border-gray-500" />
              </label>
              <label className="block">
                <span className="text-[10px] uppercase tracking-wide text-gray-600">Accent</span>
                <span className="flex items-center gap-2 mt-1">
                  <input type="color" value={mode.accent.accent}
                    onChange={(e) => patchMode({ accent: accentFromHex(e.target.value) })}
                    className="w-9 h-9 rounded cursor-pointer bg-transparent border border-gray-700" />
                  <span className="text-[11px] font-mono text-gray-500">{mode.accent.accent}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                    style={{ background: mode.accent.accentSoft, borderColor: mode.accent.accentBorder, color: mode.accent.accentText }}>
                    {mode.label}
                  </span>
                </span>
              </label>
              <label className="block">
                <span className="text-[10px] uppercase tracking-wide text-gray-600">Landing page</span>
                <select value={mode.landing} onChange={(e) => patchMode({ landing: e.target.value })}
                  className="w-full mt-1 bg-gray-950/60 border border-gray-700 rounded-lg px-2 py-1.5 text-[13px] text-gray-200">
                  {mode.routes.map((id) => catalogById.get(id)).filter((e) => e?.route && !e.route.includes(':')).map((e) => (
                    <option key={e!.id} value={e!.route}>{e!.label} ({e!.route})</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Components — who sees what */}
            <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
              <p className="text-[12px] font-semibold text-gray-200 mb-0.5">Components in this persona</p>
              <p className="text-[11px] text-gray-600 mb-3">
                ☑ mounted · <span className="text-gray-400">nav</span> = in the top bar · <span className="text-gray-400">more</span> = in the More ▾ dropdown.
                Flags are code-defined; a persona with constraints only accepts matching components.
              </p>
              <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1">
                {COMPONENT_CATALOG.filter((e) => e.kind === 'route').map((e) => {
                  const routed = mode.routes.includes(e.id);
                  const navItem = mode.nav.find((n) => n.componentId === e.id);
                  const blocked = mode.mountConstraints.some((f) => !e.flags.includes(f));
                  return (
                    <div key={e.id} className={`flex items-center gap-2 py-1 ${blocked && !routed ? 'opacity-40' : ''}`}>
                      <input type="checkbox" checked={routed} disabled={blocked && !routed}
                        onChange={() => toggleRoute(e.id)}
                        className="accent-current" style={{ color: mode.accent.accent }} />
                      <span className="text-[12px] text-gray-300 flex-1 truncate" title={e.tileHint}>{e.label}</span>
                      {e.flags.map((f) => (
                        <span key={f} className="text-[8px] text-gray-600 border border-gray-800 rounded px-1">{f === 'presentationSafe' ? 'safe' : 'aggr'}</span>
                      ))}
                      {routed && !e.route?.includes(':') && (
                        <>
                          <button onClick={() => toggleNav(e.id, false)}
                            className={`text-[9px] rounded px-1 py-0.5 border transition-colors ${navItem && !navItem.overflow ? 'text-white bg-gray-700 border-gray-600' : 'text-gray-600 border-gray-800 hover:text-gray-400'}`}>nav</button>
                          <button onClick={() => toggleNav(e.id, true)}
                            className={`text-[9px] rounded px-1 py-0.5 border transition-colors ${navItem?.overflow ? 'text-white bg-gray-700 border-gray-600' : 'text-gray-600 border-gray-800 hover:text-gray-400'}`}>more</button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Behaviour */}
            <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 grid sm:grid-cols-3 gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Notifications shown inline</p>
                {CATEGORIES.map((cat) => (
                  <label key={cat} className="flex items-center gap-2 py-0.5 text-[12px] text-gray-300">
                    <input type="checkbox" checked={mode.notificationCategories.includes(cat)}
                      onChange={() => patchMode({
                        notificationCategories: mode.notificationCategories.includes(cat)
                          ? mode.notificationCategories.filter((cc) => cc !== cat)
                          : [...mode.notificationCategories, cat],
                      })} />
                    {cat}
                  </label>
                ))}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Mount constraints</p>
                {FLAGS.map((f) => (
                  <label key={f} className="flex items-center gap-2 py-0.5 text-[12px] text-gray-300">
                    <input type="checkbox" checked={mode.mountConstraints.includes(f)}
                      onChange={() => patchMode({
                        mountConstraints: mode.mountConstraints.includes(f)
                          ? mode.mountConstraints.filter((ff) => ff !== f)
                          : [...mode.mountConstraints, f],
                      })} />
                    {f}
                  </label>
                ))}
                <p className="text-[10px] text-gray-600 mt-1">Every mounted component must carry all checked flags — validated above.</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Project tabs</p>
                <label className="flex items-center gap-2 py-0.5 text-[12px] text-gray-300">
                  <input type="checkbox" checked={mode.projectTabs === 'all'}
                    onChange={() => patchMode({ projectTabs: mode.projectTabs === 'all' ? [] : 'all' })} />
                  all tabs
                </label>
                {mode.projectTabs !== 'all' && PROJECT_TAB_KEYS.map((t) => (
                  <label key={t} className="flex items-center gap-2 py-0.5 text-[12px] text-gray-400">
                    <input type="checkbox" checked={(mode.projectTabs as string[]).includes(t)}
                      onChange={() => {
                        const tabs = mode.projectTabs as string[];
                        patchMode({ projectTabs: tabs.includes(t) ? tabs.filter((tt) => tt !== t) : [...tabs, t] });
                      }} />
                    {t}
                  </label>
                ))}
              </div>
            </div>

            {/* Danger */}
            <div className="flex justify-end">
              <button onClick={deleteOrHide}
                className="text-[11px] text-red-400/80 hover:text-red-300 border border-red-500/30 rounded-lg px-3 py-1.5 transition-colors">
                {isBuiltIn ? 'Hide this built-in mode' : 'Delete this persona'}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
