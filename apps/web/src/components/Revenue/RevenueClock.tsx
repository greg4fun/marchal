import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAllCommandPrompts, useTerminalApprovals, useAnswerTerminalApproval } from '../../hooks/useProjects';

// Week-1 revenue plan set by the board on 2 July 2026 (consensus query
// d9d9224a9cc54a96; gate audit cd46c28e9a3d428a). Edit DAYS/DECISIONS when
// the board revises the plan — checkbox progress is keyed by item id and
// persisted in localStorage, so keep ids stable across edits.
const DEADLINE = new Date('2026-07-09T23:59:59+01:00').getTime();
const STORAGE_KEY = 'revenue-clock-done';

// Project tags shown on each item so it's obvious which venture a line moves.
// tone drives the pill colour; label is what the reader sees.
const PROJECTS: Record<string, { label: string; tone: string }> = {
  legaldoc: { label: 'LegalDocScraper', tone: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' },
  academy: { label: 'Academy', tone: 'bg-sky-500/10 text-sky-300 border-sky-500/30' },
  marshal: { label: 'Marshal', tone: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/30' },
  content: { label: 'Build-in-public', tone: 'bg-orange-500/10 text-orange-300 border-orange-500/30' },
  portfolio: { label: 'Whole portfolio', tone: 'bg-gray-500/10 text-gray-300 border-gray-500/30' },
  you: { label: 'You', tone: 'bg-amber-500/10 text-amber-300 border-amber-500/30' },
};

interface ClockItem {
  id: string;
  text: string;
  who: string;
  ceo?: boolean;
  project?: keyof typeof PROJECTS;
  // Plain-English "what this actually is" shown when the row is expanded.
  detail?: string;
  // What has to be true for this to count as done, and whether you're blocking it.
  needs?: string;
}

interface ClockDay {
  day: string;
  date: string;
  badge?: { label: string; tone: 'gate' | 'ceo' | 'deadline' };
  items: ClockItem[];
}

const DECISIONS = [
  {
    id: 'dec-1',
    n: '①',
    title: 'Pricing',
    body: 'Templates: single £4–19, bundle/sub ~£29–49/mo. Academy: £79 founding deposit or £399 cohort seat.',
    hint: 'Comps: Rocket Lawyer £34.99/mo, Gavel $83–417/mo.',
  },
  {
    id: 'dec-2',
    n: '②',
    title: 'Legal-risk posture',
    body: 'Approve the disclaimer/terms wrapper ("templates, not legal advice") and the audit verdict on what can be sold.',
    hint: 'Board drafts everything; you say yes/no.',
  },
  {
    id: 'dec-3',
    n: '③',
    title: 'Public narrative',
    body: 'Approve the build-in-public angle: "my AI board shipped a paid product in 72 hours."',
    hint: 'Coach: keep scraped-legal-docs low-profile; the Academy is the public face.',
  },
];

const DAYS: ClockDay[] = [
  {
    day: 'Thu 3 Jul',
    date: 'Day 1',
    badge: { label: 'Gate', tone: 'gate' },
    items: [
      {
        id: 'audit',
        text: 'Licensing / provenance audit of the 3,817 templates (GREEN/AMBER/RED, sell/transform/exclude)',
        who: 'Board query cd46c28e9a3d428a — dispatched',
        project: 'legaldoc',
        detail: 'Before we can charge for the scraped legal templates, we need to know which ones are legally safe to sell as-is (GREEN), which must be reworded first (AMBER), and which we must not sell at all (RED).',
        needs: 'The board returns a verdict list. This gates the whole paywall — nothing charges money until the audit says GO.',
      },
      {
        id: 'disclaimer',
        text: 'Disclaimer + terms wrapper drafted ("not legal advice", jurisdiction caveats)',
        who: 'Enterprise Risk',
        project: 'legaldoc',
        detail: 'Legal cover so a customer can’t treat a £9 template as professional legal advice. Wraps every download and the checkout.',
        needs: 'Blocked on you: decision ② (legal-risk posture) approves the wording. Board writes it; you say yes.',
      },
      {
        id: 'stripe-skeleton',
        text: 'Stripe checkout skeleton built behind a flag while the audit runs',
        who: 'worker agents',
        project: 'legaldoc',
        detail: 'The payment plumbing (Stripe checkout) built and hidden behind a feature flag, so the second the audit says GO we flip it on rather than starting from scratch.',
        needs: 'Checkout works in test mode. Goes live only after the audit = GO and pricing (decision ①) is set.',
      },
      {
        id: 'decisions',
        text: '★ CEO: decisions ①②③ — 15 minutes, unblocks the whole week',
        who: 'CEO',
        ceo: true,
        project: 'you',
        detail: 'Three yes/no calls only you can make: pricing, legal-risk posture, public narrative. See the cards at the top of this page.',
        needs: 'Blocked on you. 15 minutes. Every item below waits on these three answers.',
      },
    ],
  },
  {
    day: 'Fri 4 Jul',
    date: 'Day 2',
    items: [
      {
        id: 'verdict',
        text: 'Audit verdict → GO or PIVOT (pivot = B2B data-API to legal-tech companies)',
        who: 'Chairman consolidates',
        project: 'legaldoc',
        detail: 'The Chairman reads the audit and calls it: GO = sell templates to consumers via paywall; PIVOT = don’t sell to consumers, instead sell the structured data as a B2B API to legal-tech firms.',
        needs: 'A single clear call so the rest of the week builds one path, not both.',
      },
      {
        id: 'seo',
        text: 'SEO landing + category pages for long-tail "UK [contract] template" keywords',
        who: 'FORGE + UX/UI expert',
        project: 'legaldoc',
        detail: 'Free-traffic pages targeting searches like "UK tenancy agreement template" so buyers find us on Google without paid ads.',
        needs: 'Category pages live and indexable. This is the top of the funnel that feeds the paywall.',
      },
      {
        id: 'b2b-list',
        text: 'B2B target list started: 50 legal-tech / AI-legal companies',
        who: 'Opportunist',
        project: 'legaldoc',
        detail: 'A list of 50 legal-tech companies who might buy the template data as an API — the backup revenue route if the audit forces a PIVOT.',
        needs: 'Named companies + contacts, so cold outreach can start immediately if we pivot.',
      },
    ],
  },
  {
    day: 'Sat 5 Jul',
    date: 'Day 3',
    items: [
      {
        id: 'paywall',
        text: 'PAYWALL LIVE (if audit = GO) with tiers per decision ①',
        who: 'worker agents',
        project: 'legaldoc',
        detail: 'The moment money can actually be earned: the Stripe checkout flips on with the price tiers you set in decision ①.',
        needs: 'A real customer can pay and download. This is the first-pound milestone.',
      },
      {
        id: 'emails',
        text: '10 cold-email drafts for the B2B route, ready for the CEO’s signature',
        who: 'LinkedIn Poster + Opportunist',
        project: 'legaldoc',
        detail: 'Ten personalised outreach emails to the B2B target list, written and ready — so all you do is read and hit send.',
        needs: 'Blocked on you (Day 6): drafts sit ready; you send under your own name.',
      },
    ],
  },
  {
    day: 'Sun 6 Jul',
    date: 'Day 4',
    items: [
      {
        id: 'academy',
        text: 'Academy founding-member checkout LIVE at the decision-① price',
        who: 'FORGE + worker agents',
        project: 'academy',
        detail: 'A second revenue line: a checkout page where people pre-pay to be founding members of the Academy at the price you set in decision ①.',
        needs: 'Someone can pay a deposit today. Validates the Academy before we build the full course.',
      },
      {
        id: 'waitlist',
        text: 'Waitlist email sequence (3–5 emails) loaded and ready',
        who: 'LinkedIn Poster + Newsletter',
        project: 'academy',
        detail: 'An automated 3–5 email sequence that warms up people on the waitlist and nudges them toward the founding-member checkout.',
        needs: 'Sequence loaded in the email tool and ready to fire — no manual sending.',
      },
    ],
  },
  {
    day: 'Mon 7 Jul',
    date: 'Day 5',
    badge: { label: 'CEO ~1h', tone: 'ceo' },
    items: [
      {
        id: 'linkedin',
        text: 'Build-in-public posts start shipping (pipeline already generates daily — now they get posted)',
        who: 'LinkedIn Poster; CEO approves',
        project: 'content',
        detail: 'The content pipeline already writes daily posts; from today they actually get published to build an audience around the launch.',
        needs: 'Blocked on you: ~2 min/day to approve or tweak a post before it goes out.',
      },
      {
        id: 'scripts',
        text: '3 YouTube scripts delivered ("I built an AI board of directors", …)',
        who: 'Chairman + Codex',
        project: 'content',
        detail: 'Three ready-to-read video scripts pitching the story — the board-of-agents angle is the hook.',
        needs: 'Scripts done so the only thing left is you reading one to camera.',
      },
      {
        id: 'video',
        text: '★ CEO: record ONE ~10-minute video — agents do editing, captions, thumbnail',
        who: 'CEO',
        ceo: true,
        project: 'you',
        detail: 'You record one ~10-minute video from a finished script. Everything after — editing, captions, thumbnail — is done by agents.',
        needs: 'Blocked on you: ~1 hour, one take. This is the public face of the launch.',
      },
    ],
  },
  {
    day: 'Tue 8 Jul',
    date: 'Day 6',
    badge: { label: 'CEO ~30m', tone: 'ceo' },
    items: [
      {
        id: 'outreach',
        text: '★ CEO: send the cold outreach under their own name (drafts ready since Day 3)',
        who: 'CEO',
        ceo: true,
        project: 'you',
        detail: 'Send the 10 cold emails that have been sitting ready since Day 3 — from you, so they land as a real founder reaching out.',
        needs: 'Blocked on you: ~30 min to review and send. First B2B revenue path.',
      },
      {
        id: 'video-pub',
        text: 'Video edited & published',
        who: 'worker agents',
        project: 'content',
        detail: 'Agents cut, caption, thumbnail and publish the video you recorded on Day 5.',
        needs: 'Video live on the channel. No action from you.',
      },
      {
        id: 'marshal',
        text: 'Marshal narrative page + README + demo (packaging ONLY — no extraction)',
        who: 'Codex + UX/UI expert',
        project: 'marshal',
        detail: 'Package Marshal so it looks like a real product — landing page, README, demo — without pulling it out of the codebase yet. Keeps it warm as the next revenue engine.',
        needs: 'A page you could show an investor. Packaging only — no risky extraction work this week.',
      },
    ],
  },
  {
    day: 'Wed 9 Jul',
    date: 'Day 7',
    badge: { label: 'Deadline', tone: 'deadline' },
    items: [
      {
        id: 'scoreboard',
        text: 'Checkpoint: paywall live · Academy checkout live · outreach sent · video up',
        who: 'Chairman reports scoreboard',
        project: 'portfolio',
        detail: 'The Chairman reports the scoreboard: are the four "done" conditions actually true? Paywall live, Academy checkout live, outreach sent, video up.',
        needs: 'An honest yes/no on each. No spin.',
      },
      {
        id: 'gate30',
        text: '30-day gate set: £1,000–£3,000 by 1 August or pivot per board rules',
        who: 'board',
        project: 'portfolio',
        detail: 'The commitment device: if this play hasn’t earned £1,000–£3,000 by 1 August, the board pivots rather than pouring more time in.',
        needs: 'A hard number and a hard date, agreed now while it’s easy to be objective.',
      },
    ],
  },
];

const BADGE_STYLES: Record<string, string> = {
  gate: 'bg-red-500/10 text-red-400 border border-red-500/40',
  ceo: 'bg-amber-500/10 text-amber-400 border border-amber-500/40',
  deadline: 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/40',
};

// A prompt is "waiting on you" when it exists but hasn't been approved yet.
// under_review is the default status on creation; draft is a saved-not-submitted
// state. Anything approved/executing/completed/failed is no longer your call.
const AWAITING_STATUSES = new Set(['under_review', 'draft']);

function loadDone(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function useCountdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(0, DEADLINE - now);
  const s = Math.floor(ms / 1000);
  return {
    expired: ms <= 0,
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

function ProjectTag({ project }: { project?: keyof typeof PROJECTS }) {
  if (!project) return null;
  const p = PROJECTS[project];
  return (
    <span className={`inline-block text-[10px] font-medium uppercase tracking-wide rounded px-1.5 py-0.5 border ${p.tone}`}>
      {p.label}
    </span>
  );
}

// One live Claude Code permission prompt captured from an interactive tmux
// session. The operator picks an option here and the fleet agent sends the keystroke.
function TerminalApprovalCard({ approval }: { approval: any }) {
  const answer = useAnswerTerminalApproval();
  const sending = approval.status === 'answer_pending';
  let options: { n: string; label: string }[] = [];
  try {
    options = approval.options_json ? JSON.parse(approval.options_json) : [];
  } catch { /* ignore malformed */ }

  return (
    <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-3 py-2.5">
      <div className="flex items-start gap-2">
        <span className="text-sm flex-shrink-0 mt-0.5">{approval.project_icon || '⌨️'}</span>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] text-gray-100">{approval.question}</p>
          <p className="text-[11px] text-gray-500 mt-0.5 truncate">
            {approval.project_name || approval.slug || approval.session_name} · live terminal
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2 ml-6">
        {sending ? (
          <span className="text-[11px] text-amber-400">
            Sending “{approval.answer_label || approval.answer}” to the terminal…
          </span>
        ) : options.length > 0 ? (
          options.map((o) => (
            <button
              key={o.n}
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: approval.id, answer: o.n, answer_label: o.label })}
              className={`text-[11px] rounded px-2 py-1 border transition-colors disabled:opacity-50 ${
                /^yes/i.test(o.label)
                  ? 'bg-green-500/10 text-green-300 border-green-500/40 hover:bg-green-500/20'
                  : /^no/i.test(o.label)
                  ? 'bg-red-500/10 text-red-300 border-red-500/40 hover:bg-red-500/20'
                  : 'bg-gray-700/40 text-gray-200 border-gray-600/50 hover:bg-gray-700/70'
              }`}
            >
              {o.n}. {o.label}
            </button>
          ))
        ) : (
          <span className="text-[11px] text-gray-500">Open the terminal to answer.</span>
        )}
      </div>
    </div>
  );
}

// Live "waiting on your approval" queue. Two sources: (1) board/agent-generated
// prompts still awaiting your yes/no (link to Command Centre), and (2) live
// Claude Code permission prompts captured from interactive terminal sessions,
// answerable inline. Board/auto sessions auto-approve so only interactive
// sessions produce (2).
function WaitingOnYou() {
  const { data: prompts, isLoading } = useAllCommandPrompts();
  const { data: approvals } = useTerminalApprovals();
  const awaiting = (prompts || []).filter((p: any) => AWAITING_STATUSES.has(p.status));
  const liveApprovals = approvals || [];
  const total = awaiting.length + liveApprovals.length;

  return (
    <div className="bg-gray-900 border border-gray-800 border-l-2 border-l-amber-500 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-amber-400">⏳ Waiting on your approval</h2>
        <span className="text-[11px] text-gray-500">{total} pending</span>
      </div>

      {/* Live terminal permission prompts — most time-sensitive, shown first */}
      {liveApprovals.length > 0 && (
        <div className="space-y-2 mb-3">
          {liveApprovals.map((a: any) => (
            <TerminalApprovalCard key={a.id} approval={a} />
          ))}
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-gray-500">Checking the queue…</p>
      ) : awaiting.length === 0 && liveApprovals.length === 0 ? (
        <p className="text-[13px] text-gray-500">
          Nothing needs your approval right now. Board prompts awaiting your yes/no — and live Claude Code permission prompts from your interactive terminals — show up here.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {awaiting.map((p: any) => (
            <li key={p.id}>
              <Link
                to="/command-centre"
                className="flex items-start gap-2 rounded-lg px-2 py-1.5 -mx-2 hover:bg-gray-800/60 transition-colors group"
              >
                <span className="mt-0.5 text-sm flex-shrink-0">{p.project_icon || '📋'}</span>
                <span className="flex-1 min-w-0">
                  <span className="text-[13px] text-gray-200 group-hover:text-white">{p.title}</span>
                  <span className="block text-[11px] text-gray-500 truncate">
                    {p.project_name}
                    {p.agent_provider ? ` · ${p.agent_provider}` : ''}
                    {p.execution_mode === 'auto' ? ' · auto once approved' : ''}
                  </span>
                </span>
                <span className="text-[11px] text-amber-400/80 flex-shrink-0 mt-0.5 group-hover:text-amber-300">Review →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="text-[11px] text-gray-600 mt-3 pt-3 border-t border-gray-800">
        Board agents auto-approve, so their commands never stop here — live terminal prompts only appear for sessions you run interactively.
      </p>
    </div>
  );
}

export function RevenueClock() {
  const cd = useCountdown();
  const [done, setDone] = useState<Record<string, boolean>>(loadDone);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  function toggle(id: string) {
    setDone((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  function toggleExpand(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const allItems = DAYS.flatMap((d) => d.items);
  const doneCount = allItems.filter((i) => done[i.id]).length;

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Header + countdown */}
      <div className="text-center pt-4">
        <div className="text-[11px] uppercase tracking-[0.18em] text-red-400 mb-2">Revenue Clock · Week 1 · Board Execution Plan</div>
        <h1 className="text-3xl font-bold text-white">First Pound by Wednesday</h1>
        <div className="flex justify-center gap-3 mt-6">
          {[
            [cd.days, 'days'],
            [pad(cd.hours), 'hours'],
            [pad(cd.minutes), 'min'],
            [pad(cd.seconds), 'sec'],
          ].map(([v, l]) => (
            <div key={l as string} className="bg-gray-900 border border-gray-800 rounded-xl px-5 py-3 min-w-[84px]">
              <div className="text-3xl font-extrabold font-mono text-white">{v}</div>
              <div className="text-[10px] uppercase tracking-widest text-gray-500 mt-1">{l}</div>
            </div>
          ))}
        </div>
        <p className="text-amber-400 text-sm mt-3">
          {cd.expired ? 'DEADLINE PASSED — scoreboard review due' : 'Deadline: Wednesday 9 July 2026, 23:59 London'}
        </p>
        <p className="text-gray-500 text-sm mt-2 max-w-xl mx-auto">
          Done = paywall live, Academy checkout live, outreach sent, first video up.
          30-day gate: <span className="text-green-400 font-medium">£1,000–£3,000</span> by 1 August or pivot.
        </p>
        <p className="text-gray-400 text-xs mt-2">{doneCount}/{allItems.length} items checked off</p>
      </div>

      {/* CEO's blocking decisions */}
      <div>
        <h2 className="text-lg font-semibold text-white mb-3">CEO&rsquo;s blocking decisions — everything below waits on these</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {DECISIONS.map((d) => {
            const decided = done[d.id];
            return (
              <div
                key={d.n}
                className={`rounded-xl p-4 border transition-colors ${
                  decided ? 'bg-green-950/20 border-green-800/50' : 'bg-amber-950/30 border-amber-800/50'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className={`text-sm font-semibold ${decided ? 'text-green-400' : 'text-amber-400'}`}>{d.n} {d.title}</h3>
                  <button
                    onClick={() => toggle(d.id)}
                    className={`text-[11px] font-medium rounded px-2 py-0.5 border transition-colors ${
                      decided
                        ? 'bg-green-500/10 text-green-400 border-green-500/40 hover:bg-green-500/20'
                        : 'bg-amber-500/10 text-amber-300 border-amber-500/40 hover:bg-amber-500/20'
                    }`}
                  >
                    {decided ? '✓ Decided' : 'Mark decided'}
                  </button>
                </div>
                <p className="text-[13px] text-gray-200">{d.body}</p>
                <p className="text-xs text-gray-500 mt-2">{d.hint}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Timeline */}
      <div>
        <h2 className="text-lg font-semibold text-white mb-1">The week — day by day</h2>
        <p className="text-xs text-gray-500 mb-3">Tick the box to mark done · click a line to see what it means. ★ = only the CEO can do it.</p>
        <div className="divide-y divide-gray-800 border border-gray-800 rounded-xl bg-gray-900/40">
          {DAYS.map((d) => (
            <div key={d.day} className="flex gap-4 p-4">
              <div className="flex-shrink-0 w-24 text-right">
                <div className="text-sm font-bold text-white">{d.day}</div>
                <div className="text-xs text-gray-500">{d.date}</div>
                {d.badge && (
                  <span className={`inline-block mt-1.5 text-[10px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 ${BADGE_STYLES[d.badge.tone]}`}>
                    {d.badge.label}
                  </span>
                )}
              </div>
              <ul className="flex-1 space-y-1.5">
                {d.items.map((item) => {
                  const isOpen = expanded[item.id];
                  return (
                    <li key={item.id}>
                      <div className="flex items-start gap-2">
                        {/* Checkbox toggles done, independent of expand */}
                        <button
                          onClick={() => toggle(item.id)}
                          aria-label={done[item.id] ? 'Mark not done' : 'Mark done'}
                          className={`mt-0.5 flex-shrink-0 w-4 h-4 rounded border text-[10px] leading-[14px] text-center ${
                            done[item.id]
                              ? 'bg-green-500/20 border-green-500 text-green-400'
                              : 'border-gray-700 text-transparent hover:border-gray-500'
                          }`}
                        >
                          ✓
                        </button>
                        {/* Row body toggles the explanation */}
                        <button
                          onClick={() => toggleExpand(item.id)}
                          className="flex-1 text-left group min-w-0"
                        >
                          <span className="flex items-start gap-1.5 flex-wrap">
                            <span className={`text-sm ${done[item.id] ? 'text-gray-600 line-through' : item.ceo ? 'text-amber-300' : 'text-gray-200'}`}>
                              {item.text}
                            </span>
                            <ProjectTag project={item.project} />
                            <span className={`text-gray-600 text-xs mt-0.5 transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
                          </span>
                          <span className="block text-xs text-gray-600 mt-0.5">— {item.who}</span>
                        </button>
                      </div>
                      {isOpen && (item.detail || item.needs) && (
                        <div className="ml-6 mt-2 mb-1 border-l border-gray-800 pl-3 space-y-1.5">
                          {item.detail && (
                            <p className="text-[13px] text-gray-300">{item.detail}</p>
                          )}
                          {item.needs && (
                            <p className="text-xs text-gray-500">
                              <span className="text-gray-400 font-medium">What&rsquo;s needed: </span>
                              {item.needs}
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Who does what */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-gray-900 border border-gray-800 border-l-2 border-l-green-500 rounded-xl p-4">
          <h3 className="text-sm font-semibold text-white mb-2">The board does (everything else)</h3>
          <ul className="text-[13px] text-gray-300 space-y-1 list-disc ml-4">
            <li>Licensing audit, disclaimer/terms, Stripe build, SEO pages</li>
            <li>B2B target list + email drafts, waitlist sequence</li>
            <li>Academy checkout, YouTube scripts, video post-production</li>
            <li>Marshal packaging page, daily LinkedIn content</li>
            <li>Chairman: consolidation, GO/PIVOT calls, daily progress</li>
          </ul>
        </div>
        <div className="bg-gray-900 border border-gray-800 border-l-2 border-l-amber-500 rounded-xl p-4">
          <h3 className="text-sm font-semibold text-white mb-2">Only the CEO can (≈2 hours this week)</h3>
          <ul className="text-[13px] text-gray-300 space-y-1 list-disc ml-4">
            <li>★ Decisions ①②③ — <span className="text-amber-400 font-medium">15 min, today</span></li>
            <li>★ Record one ~10-min video (Mon)</li>
            <li>★ Send cold outreach under his name (Tue)</li>
            <li>★ Approve/paste LinkedIn posts (daily, 2 min)</li>
          </ul>
        </div>
      </div>

      {/* ER warning */}
      <div className="bg-gray-900 border border-gray-800 border-l-2 border-l-amber-500 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-amber-400 mb-1">⚠ Enterprise Risk&rsquo;s standing warning</h3>
        <p className="text-[13px] text-gray-400">
          One primary play, total focus, others explicitly frozen. This week is LegalDocScraper + Academy presale ONLY.
          CorpoClaw/vLinux stays a background design-doc thread; Marshal is packaging, not product; no new projects
          enter the portfolio this week.
        </p>
      </div>

      {/* Live: what's waiting on your approval — pinned at the bottom */}
      <WaitingOnYou />

      <p className="text-center text-xs text-gray-600 pb-4">
        Set 2 July 2026 by the Chairman · consensus d9d9224a9cc54a96 · gate audit cd46c28e9a3d428a
      </p>
    </div>
  );
}
