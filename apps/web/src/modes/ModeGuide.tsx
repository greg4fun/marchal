// "?" help button next to the ModeSwitcher — opens a plain-language guide
// explaining what each operator mode is for and how to actually use it.
// Static content keyed by mode id; custom personas (Mode Editor overrides)
// fall back to their focus question + nav surface list from the catalog.
// Lives in src/modes/ (shell) since it reads the registry via useMode.

import { useEffect, useState, type ReactNode } from 'react';
import { useMode } from './ModeContext';
import { OpenInModeButton } from './ModeSwitcher';
import { COMPONENT_CATALOG } from './componentCatalog';
import type { ModeId } from './types';

const catalogLabel = new Map(COMPONENT_CATALOG.map((e) => [e.id, e.label]));

// Per-mode usage guide. `use` entries are concrete steps/actions, not theory.
const GUIDE: Record<string, { what: string; use: ReactNode[] }> = {
  inventor: {
    what: 'The divergent hat — capture every raw thought and decide what is worth building next. Nothing here executes anything; it is all about triaging ideas.',
    use: [
      <>Capture anything from anywhere with <Kbd>⌘N</Kbd> (Quick Capture) — it lands in the <b>Inbox</b>.</>,
      <>Work through the Inbox: each item gets an outcome — promote to idea, task, note, or discard.</>,
      <>Compare promoted ideas on the landing board (scored) and dig into <b>Research</b> — your saved pages, AI memories and pastes.</>,
      <>Use <b>Mind Map</b> to see the idea landscape; promote a winner to a real project from its idea card.</>,
    ],
  },
  developer: {
    what: 'The reactive hat and the default working mode — everything that needs your decision or supervision right now: approvals, running agents, terminals.',
    use: [
      <>The landing <b>Decision Queue</b> shows pending approvals and fleet status — approve or reject from the cards.</>,
      <>Watch and drive live work in <b>Terminals</b> (tmux sessions on your fleet machines).</>,
      <>Queue and execute prompts from the <b>Command Centre</b>; follow results in <b>Agent Runs</b>.</>,
      <>Inside a project you get the operational tabs: tasks, command, terminal, vscode, workflow, vcs.</>,
    ],
  },
  'ai-operator': {
    what: 'The tuning hat — are the agents reliable and cost-efficient? Prompts as versioned assets, run traces, model routing and cost dashboards.',
    use: [
      <>The landing <b>Eval Health</b> board surfaces regressions first — start there.</>,
      <>Edit prompts in the <b>Prompt Library</b>; every change is versioned with history and diffs.</>,
      <>Inspect <b>Traces</b> (agent runs joined with prompt version + eval score) to find what broke.</>,
      <>Adjust <b>Model Routing</b> and check <b>Costs</b> (cost per Mtok, cache state) after changes.</>,
    ],
  },
  ceo: {
    what: 'The zoom-out hat — is the portfolio pointed at the goal? Aggregates, trends, goals and gaps only. It deliberately cannot show terminals or project detail; drill-down is always a jump into the owning mode.',
    use: [
      <>Review the <b>Portfolio</b> board: every project as trend + goal + gap, with "Open in…" jumps.</>,
      <>Set the weekly focus, run the <b>Weekly Review</b>, and track <b>Revenue</b> against the clock.</>,
      <>Talk to the <b>Board</b> (chairman chat, weekly meetings) — strategy questions, not operations.</>,
      <>Check <b>Today</b> for the day's aggregate picture before switching to Developer to act.</>,
    ],
  },
  investor: {
    what: 'The pitch hat — can I pitch this today and survive scrutiny? Everything mounted here is presentation-safe: no terminals, logs, secrets or raw costs can render, so it is safe to screen-share with an outsider.',
    use: [
      <>The landing <b>Pitch Readiness</b> board lists a pitch pack per project with a readiness score — pick the project you want to pitch.</>,
      <>Open its pack and fill the <b>one-pager, deck and DD-room</b> sections. Fields marked as <i>bound</i> pull live platform data automatically; the rest you author by hand.</>,
      <>Deck lint compares your numbers against fundraising benchmarks and flags weak slides — fix flags until the pack reads green.</>,
      <>When you're in front of an investor, hit <b>▶ Demo Mode</b>: a full-screen deck. Navigate with <Kbd>←</Kbd> <Kbd>→</Kbd> or <Kbd>Space</Kbd>, exit with <Kbd>Esc</Kbd>.</>,
      <>Notifications are silenced in this mode on purpose — nothing embarrassing can pop up mid-pitch.</>,
    ],
  },
  publisher: {
    what: 'The outward-broadcast hat — is the world hearing about what is live? Growth playbooks, content pipeline and distribution for shipped products.',
    use: [
      <>The landing shows <b>growth tracks</b> per live product — playbook steps with status.</>,
      <>Plan announcements in the content calendar, write <b>drafts</b>, and work the seeding list / design-partner pipeline.</>,
      <>Use <b>Products</b> (dashboard) to see what is actually live and worth promoting.</>,
    ],
  },
  all: {
    what: 'The escape hatch — the old pre-modes view with everything mounted at once. Superuser only. Use it when you genuinely need to cross-reference surfaces from several modes in one session.',
    use: [
      <>Every nav item from every mode is available; overflow items live under "More".</>,
      <>All notification categories render here — it is the loudest mode by design.</>,
    ],
  },
  admin: {
    what: 'The service corridor — deliberately grey. The only surface that can reach every platform component, plus the platform-health and configuration tools. Duplicates access; never owns a workflow.',
    use: [
      <>The <b>Component Wall</b> reaches anything, including orphans no working mode mounts.</>,
      <>Customise or create personas in the <b>Mode Editor</b>; manage users, personalities and settings.</>,
      <>CEO and Investor have no Settings on purpose — come here (<Kbd>Ctrl 0</Kbd>) for platform config.</>,
    ],
  },
};

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="px-1 py-0.5 rounded bg-gray-800 border border-gray-700 text-[10px] font-mono text-gray-300">
      {children}
    </kbd>
  );
}

export function ModeGuideButton() {
  const { mode, visibleModes } = useMode();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!mode) return null;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="What are operator modes and how do I use them?"
        className="w-6 h-6 rounded-full border border-gray-700 text-gray-500 hover:text-white hover:border-gray-500 text-[11px] font-semibold transition-colors flex items-center justify-center shrink-0"
      >
        ?
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[75] bg-gray-950/80 backdrop-blur-sm flex items-start justify-center pt-[7vh] px-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <div className="w-full max-w-2xl bg-gray-900 border border-gray-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-800">
              <h2 className="text-sm font-semibold text-white">Operator modes — what &amp; how</h2>
              <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-white text-lg leading-none">×</button>
            </div>

            <div className="px-5 py-4 max-h-[72vh] overflow-y-auto">
              <p className="text-[12px] text-gray-500 mb-4">
                One operator, different hats. A mode filters the whole platform down to one cognitive
                context — pages outside it are not just hidden, they are unmounted. Switch with the
                dropdown, <Kbd>Ctrl 1–8</Kbd>, or <Kbd>⌘K</Kbd> → "Switch to…".
              </p>

              <div className="space-y-5">
                {visibleModes.map((m) => {
                  const g = GUIDE[m.id];
                  const isCurrent = m.id === mode.id;
                  return (
                    <section key={m.id} className={`rounded-lg border p-3.5 ${isCurrent ? 'border-gray-600 bg-gray-800/40' : 'border-gray-800'}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: m.accent.accent }} />
                        <span className="text-sm font-semibold text-white">{m.label}</span>
                        <Kbd>Ctrl {m.shortcut || '—'}</Kbd>
                        {isCurrent && <span className="text-[10px] text-gray-500">(you are here)</span>}
                        {!isCurrent && (
                          <span onClick={() => setOpen(false)} className="ml-auto">
                            <OpenInModeButton modeId={m.id as ModeId}>Try it →</OpenInModeButton>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] italic text-gray-500 mb-2">“{m.focusQuestion}”</p>
                      {g ? (
                        <>
                          <p className="text-[12px] text-gray-300 mb-2">{g.what}</p>
                          <ul className="space-y-1">
                            {g.use.map((step, i) => (
                              <li key={i} className="flex gap-2 text-[12px] text-gray-400">
                                <span className="text-gray-600 shrink-0">{i + 1}.</span>
                                <span>{step}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        // Custom persona from the Mode Editor — describe it from its own nav.
                        <p className="text-[12px] text-gray-400">
                          Custom persona. Surfaces:{' '}
                          {m.nav.map((n) => n.label ?? catalogLabel.get(n.componentId) ?? n.componentId).join(' · ')}.
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
