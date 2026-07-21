import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { ProgressRing } from '../Focus/ProgressRing';
import {
  useTodayTasks,
  useFocusToday,
  useSaveFocusToday,
  useCompletedToday,
  useAllCommandPrompts,
  useTerminalApprovals,
  useAgentQuestions,
  useUpdateTask,
  useCompleteInboxItem,
  useCaptureInbox,
  useNudges,
} from '../../hooks/useProjects';
// Decision cards extracted into Developer mode's ApprovalQueue (docs/MODES.md
// Phase 2) — imported back so this daily brief renders the same components.
import {
  isAwaitingPrompt,
  TerminalApprovalCard,
  AgentQuestionCard,
  PromptApprovalRow,
  listItem,
} from '../Developer/ApprovalQueue';

const PRIORITY_STYLES: Record<string, string> = {
  critical: 'bg-red-500/10 text-red-400 border-red-500/40',
  high: 'bg-amber-500/10 text-amber-400 border-amber-500/40',
  medium: 'bg-gray-700/40 text-gray-400 border-gray-600/50',
  low: 'bg-gray-800/40 text-gray-500 border-gray-700/50',
  someday: 'bg-gray-800/40 text-gray-600 border-gray-800',
};

const PRIORITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, someday: 4 };

function PriorityChip({ priority }: { priority?: string }) {
  if (!priority || priority === 'medium') return null;
  return (
    <span className={`inline-block text-[10px] font-medium uppercase tracking-wide rounded-md px-1.5 py-0.5 border flex-shrink-0 ${PRIORITY_STYLES[priority] || PRIORITY_STYLES.medium}`}>
      {priority}
    </span>
  );
}

function ReasonChip({ reason }: { reason: string }) {
  const tone =
    reason === 'overdue' ? 'text-red-400 border-red-500/40 bg-red-500/10'
    : reason === 'due today' ? 'text-indigo-300 border-indigo-500/40 bg-indigo-500/10'
    : 'text-gray-400 border-gray-600/50 bg-gray-700/30';
  return (
    <span className={`inline-block text-[10px] rounded-md px-1.5 py-0.5 border flex-shrink-0 ${tone}`}>
      {reason}
    </span>
  );
}

// Section header: icon in a tinted squircle + title + right-side extra.
function SectionHeader({ icon, tint, title, extra }: {
  icon: string; tint: string; title: string; extra?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-2.5">
        <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-[15px] ${tint}`}>
          {icon}
        </span>
        <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">{title}</h2>
      </div>
      {extra}
    </div>
  );
}

// Animated complete-circle. Fills green while the mutation is in flight so the
// tick feels instant even before the row animates out.
function CheckCircle({ onComplete, busy, done }: { onComplete: () => void; busy: boolean; done?: boolean }) {
  const filled = busy || done;
  return (
    <button
      onClick={onComplete}
      disabled={busy}
      title="Mark done"
      className={`relative mt-0.5 w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all duration-200 ${
        filled
          ? 'border-green-400 bg-green-500/20 scale-105'
          : 'border-gray-600 hover:border-green-400 hover:bg-green-500/10'
      }`}
    >
      <svg
        viewBox="0 0 12 12"
        className={`w-2.5 h-2.5 transition-opacity duration-150 ${filled ? 'opacity-100 text-green-400' : 'opacity-0'}`}
        fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      >
        <path d="M2 6.5 4.5 9 10 3" />
      </svg>
    </button>
  );
}

// ─── Task rows ────────────────────────────────────────────────────

function TaskRow({ task, reason, onFocus, inFocus }: {
  task: any;
  reason?: string;
  onFocus?: () => void;
  inFocus?: boolean;
}) {
  const updateTask = useUpdateTask();
  const completeInbox = useCompleteInboxItem();
  const isInbox = task.source === 'inbox';
  const [completing, setCompleting] = useState(false);
  const busy = completing || updateTask.isPending || completeInbox.isPending;

  const complete = () => {
    if (busy) return;
    setCompleting(true);
    if (isInbox) completeInbox.mutate(task.id, { onError: () => setCompleting(false) });
    else updateTask.mutate({ id: task.id, status: 'done' }, { onError: () => setCompleting(false) });
  };

  return (
    <motion.li {...listItem} layout className="flex items-start gap-3 rounded-xl px-2.5 py-2 -mx-1 hover:bg-gray-800/40 transition-colors group">
      <CheckCircle onComplete={complete} busy={busy} />
      <span className="flex-1 min-w-0">
        <span className={`text-[13px] leading-snug transition-colors ${completing ? 'text-gray-500 line-through' : 'text-gray-200 group-hover:text-white'}`}>
          {task.title}
        </span>
        <span className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[11px] text-gray-500 truncate">
            {task.project_icon || ''} {task.project_name || (isInbox ? 'Inbox' : '')}
          </span>
          <PriorityChip priority={task.priority} />
          {reason && <ReasonChip reason={reason} />}
        </span>
      </span>
      {onFocus && !inFocus && !isInbox && (
        <button
          onClick={onFocus}
          title="Add to today's focus"
          className="text-[11px] text-gray-500 hover:text-indigo-300 border border-gray-700 hover:border-indigo-500/50 rounded-lg px-2 py-1 flex-shrink-0 sm:opacity-0 sm:group-hover:opacity-100 transition-all active:scale-95"
        >
          + Focus
        </button>
      )}
    </motion.li>
  );
}

// ─── Page ─────────────────────────────────────────────────────────

export function TodayPage() {
  const qc = useQueryClient();
  const { data: todayData, isLoading: tasksLoading } = useTodayTasks();
  const { data: focus } = useFocusToday();
  const { data: completed } = useCompletedToday();
  const { data: prompts, isLoading: promptsLoading } = useAllCommandPrompts();
  const { data: approvals } = useTerminalApprovals();
  const { data: questions } = useAgentQuestions({ status: 'pending' });
  const { data: nudges } = useNudges();
  const saveFocus = useSaveFocusToday();
  const capture = useCaptureInbox();
  const [quickText, setQuickText] = useState('');
  const [justAdded, setJustAdded] = useState(false);

  const awaiting = (prompts || []).filter(isAwaitingPrompt);
  const liveApprovals = approvals || [];
  const pendingQuestions = questions || [];
  const decisionCount = awaiting.length + liveApprovals.length + pendingQuestions.length;

  const focusTasks = ((focus?.tasks || []) as any[]).filter((t) => t.status !== 'done');
  const focusIds = useMemo(() => new Set(focusTasks.map((t) => t.id)), [focusTasks]);
  const doneToday = (completed?.tasks || []) as any[];
  const doneCount = doneToday.length;

  // Chairman's pick: overdue first, then due-today, then next actions —
  // priority breaks ties. Excludes what's already in today's focus.
  const suggestions = useMemo(() => {
    if (!todayData) return [];
    const seen = new Set<string>(focusIds);
    const out: { task: any; reason: string; score: number }[] = [];
    const push = (t: any, reason: string, score: number) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      out.push({ task: t, reason, score });
    };
    (todayData.overdue || []).forEach((t: any) => push(t, 'overdue', 0));
    (todayData.today || []).forEach((t: any) =>
      push(t, t.due_date ? 'due today' : 'next action', t.due_date ? 1 : 2));
    out.sort((a, b) =>
      a.score - b.score ||
      (PRIORITY_ORDER[a.task.priority] ?? 2) - (PRIORITY_ORDER[b.task.priority] ?? 2));
    return out.slice(0, 8);
  }, [todayData, focusIds]);

  const addToFocus = (taskId: string) => {
    saveFocus.mutate([...Array.from(focusIds), taskId]);
  };

  const quickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const content = quickText.trim();
    if (!content || capture.isPending) return;
    const today = new Date().toISOString().slice(0, 10);
    capture.mutate(
      { content, due_date: today },
      {
        onSuccess: () => {
          setQuickText('');
          setJustAdded(true);
          setTimeout(() => setJustAdded(false), 2000);
          qc.invalidateQueries({ queryKey: ['today-tasks'] });
        },
      },
    );
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const greetIcon = hour < 12 ? '☀️' : hour < 18 ? '🌤' : '🌙';
  const dateLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long',
  });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">

      {/* ── Hero ── */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl border border-gray-800 bg-gradient-to-br from-indigo-950/50 via-gray-900 to-gray-950 px-5 sm:px-7 py-5 sm:py-6"
      >
        {/* soft glow */}
        <div className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-indigo-600/10 blur-3xl" />
        <div className="relative flex items-center justify-between gap-4">
          <div>
            <p className="text-[12px] text-indigo-300/80 font-medium tracking-wide uppercase">{dateLabel}</p>
            <h1 className="text-2xl sm:text-[28px] font-bold text-white tracking-tight mt-1">
              {greeting} {greetIcon}
            </h1>
            <div className="mt-2.5">
              {decisionCount > 0 ? (
                <span className="inline-flex items-center gap-2 text-[12px] font-medium text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-full px-3 py-1">
                  <span className="relative flex w-1.5 h-1.5">
                    <span className="absolute inline-flex w-full h-full rounded-full bg-amber-400 animate-ping opacity-75" />
                    <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-amber-400" />
                  </span>
                  {decisionCount} decision{decisionCount === 1 ? '' : 's'} waiting on you
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-green-400 bg-green-500/10 border border-green-500/30 rounded-full px-3 py-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                  Board unblocked — everything is moving
                </span>
              )}
            </div>
          </div>
          <div className="flex-shrink-0">
            <ProgressRing done={doneCount} total={focusTasks.length + doneCount} size={76} stroke={7} label="today" />
          </div>
        </div>
      </motion.div>

      {/* ── Quick add ── */}
      <form onSubmit={quickAdd} className="relative group">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-600 group-focus-within:text-indigo-400 transition-colors text-lg leading-none">＋</span>
        <input
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          placeholder="Add something for today…"
          className="w-full bg-gray-900/80 border border-gray-800 rounded-2xl pl-11 pr-24 py-3 text-[13.5px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/20 transition-shadow"
        />
        <span className="absolute right-3.5 top-1/2 -translate-y-1/2">
          <AnimatePresence mode="wait">
            {justAdded ? (
              <motion.span
                key="added"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="text-[11px] font-medium text-green-400"
              >
                Captured ✓
              </motion.span>
            ) : (
              <motion.kbd
                key="hint"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="hidden sm:inline-block text-[10px] text-gray-600 border border-gray-800 rounded-md px-1.5 py-0.5"
              >
                ↵ Enter
              </motion.kbd>
            )}
          </AnimatePresence>
        </span>
      </form>

      {/* ── Two-column layout ── */}
      <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">

        {/* Main column */}
        <div className="space-y-5 min-w-0">

          {/* Decide now */}
          <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
            <SectionHeader
              icon="⚡"
              tint="bg-amber-500/15"
              title="Decide now"
              extra={
                <span className={`text-[11px] font-medium rounded-full px-2.5 py-0.5 border ${
                  decisionCount > 0
                    ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                    : 'text-gray-500 bg-gray-800/60 border-gray-700/50'
                }`}>
                  {decisionCount} pending
                </span>
              }
            />

            <AnimatePresence initial={false}>
              {liveApprovals.length > 0 && (
                <div className="space-y-2 mb-3">
                  {liveApprovals.map((a: any) => <TerminalApprovalCard key={a.id} approval={a} />)}
                </div>
              )}

              {pendingQuestions.length > 0 && (
                <div className="space-y-2 mb-3">
                  {pendingQuestions.map((q: any) => <AgentQuestionCard key={q.id} question={q} />)}
                </div>
              )}
            </AnimatePresence>

            {promptsLoading ? (
              <p className="text-xs text-gray-500 animate-pulse">Checking the queue…</p>
            ) : decisionCount === 0 ? (
              <div className="text-center py-6">
                <p className="text-2xl mb-2">🟢</p>
                <p className="text-[13px] text-gray-400">Nothing needs your decision.</p>
                <p className="text-[11px] text-gray-600 mt-1">
                  Approvals, terminal prompts and board questions land here the moment they appear.
                </p>
              </div>
            ) : awaiting.length > 0 ? (
              <ul className="space-y-0.5">
                <AnimatePresence initial={false}>
                  {awaiting.map((p: any) => <PromptApprovalRow key={p.id} prompt={p} />)}
                </AnimatePresence>
              </ul>
            ) : null}
          </div>

          {/* Today's focus */}
          <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
            <SectionHeader
              icon="🎯"
              tint="bg-indigo-500/15"
              title="Today's focus"
              extra={
                <Link to="/focus" className="text-[11px] text-gray-500 hover:text-indigo-300 transition-colors">
                  Focus board →
                </Link>
              }
            />
            {focusTasks.length > 0 ? (
              <ul className="space-y-0.5">
                <AnimatePresence initial={false}>
                  {focusTasks.map((t: any) => <TaskRow key={t.id} task={t} inFocus />)}
                </AnimatePresence>
              </ul>
            ) : (
              <div className="text-center py-5">
                <p className="text-[13px] text-gray-400">No focus set for today.</p>
                <p className="text-[11px] text-gray-600 mt-1">Promote tasks from the suggestions below — keep it to 3–5.</p>
              </div>
            )}
          </div>

          {/* Suggested */}
          <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
            <SectionHeader
              icon="📌"
              tint="bg-gray-700/40"
              title="Suggested"
              extra={<span className="text-[11px] text-gray-600">overdue · due today · next actions</span>}
            />
            {tasksLoading ? (
              <p className="text-xs text-gray-500 animate-pulse">Loading…</p>
            ) : suggestions.length === 0 ? (
              <p className="text-[13px] text-gray-500 text-center py-4">Nothing overdue or due today. Clear runway.</p>
            ) : (
              <ul className="space-y-0.5">
                <AnimatePresence initial={false}>
                  {suggestions.map(({ task, reason }) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      reason={reason}
                      onFocus={() => addToFocus(task.id)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>
        </div>

        {/* Side column */}
        <div className="space-y-5 lg:sticky lg:top-20">

          {/* Done today */}
          <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
            <SectionHeader
              icon="✅"
              tint="bg-green-500/15"
              title="Done today"
              extra={<span className="text-[11px] text-gray-500">{doneCount}</span>}
            />
            {doneCount === 0 ? (
              <p className="text-[12px] text-gray-600">First tick of the day pending…</p>
            ) : (
              <ul className="space-y-1.5">
                {doneToday.slice(0, 6).map((t: any) => (
                  <li key={t.id} className="flex items-start gap-2">
                    <span className="text-green-500/70 text-[11px] mt-0.5 flex-shrink-0">✓</span>
                    <span className="text-[12px] text-gray-500 line-through decoration-gray-700 leading-snug truncate">
                      {t.title}
                    </span>
                  </li>
                ))}
                {doneCount > 6 && (
                  <li className="text-[11px] text-gray-600 pl-5">+{doneCount - 6} more</li>
                )}
              </ul>
            )}
          </div>

          {/* Going stale */}
          {(nudges || []).length > 0 && (
            <div className="bg-gradient-to-br from-amber-950/30 to-gray-900/70 border border-amber-500/15 rounded-2xl p-4 sm:p-5">
              <SectionHeader icon="💤" tint="bg-amber-500/10" title="Going stale" />
              <ul className="space-y-2.5">
                {(nudges || []).slice(0, 3).map((n: any) => (
                  <li key={n.project_id}>
                    <Link to={`/project/${n.project_slug}`} className="block group">
                      <span className="text-[13px] text-gray-300 group-hover:text-white transition-colors">
                        {n.project_icon} {n.project_name}
                      </span>
                      <span className="block text-[11px] text-gray-600 mt-0.5">
                        {n.days_inactive}d inactive · {n.pending_tasks} open task{n.pending_tasks === 1 ? '' : 's'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Shortcuts */}
          <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
            <SectionHeader icon="🧭" tint="bg-gray-700/40" title="Jump to" />
            <div className="grid grid-cols-2 gap-2">
              {[
                { to: '/revenue', label: '⏱ Revenue' },
                { to: '/board', label: '🏛 Board' },
                { to: '/command-centre', label: '📋 Prompts' },
                { to: '/terminals', label: '🖥 Terminals' },
              ].map((s) => (
                <Link
                  key={s.to}
                  to={s.to}
                  className="text-[12px] text-gray-400 hover:text-white bg-gray-800/50 hover:bg-gray-800 border border-gray-800 hover:border-gray-700 rounded-xl px-3 py-2 text-center transition-all active:scale-95"
                >
                  {s.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
