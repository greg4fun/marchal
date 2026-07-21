// The Developer mode approval queue — every decision waiting on a human, in
// urgency order: live terminal approvals → agent questions → prompt reviews.
// The three cards were EXTRACTED from TodayPage (recompose, don't rewrite —
// docs/MODES.md); TodayPage imports them back so the CEO daily brief keeps
// rendering the same components.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  useAllCommandPrompts,
  useUpdateCommandPrompt,
  useTerminalApprovals,
  useAnswerTerminalApproval,
  useAgentQuestions,
  useAnswerAgentQuestion,
} from '../../hooks/useProjects';
import { AWAITING_PROMPT_STATUSES, isAwaitingPrompt } from '../../modes/useModeNotifications';

// A prompt is "waiting on you" when it exists but hasn't been approved yet.
// Single-sourced with the notification badge counts.
export const AWAITING_STATUSES = AWAITING_PROMPT_STATUSES;
export { isAwaitingPrompt };

export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, x: 24, transition: { duration: 0.18 } },
};

// Live Claude Code permission prompt from an interactive tmux session —
// answering here sends the keystroke via the fleet agent.
export function TerminalApprovalCard({ approval }: { approval: any }) {
  const answer = useAnswerTerminalApproval();
  const sending = approval.status === 'answer_pending';
  let options: { n: string; label: string }[] = [];
  try {
    options = approval.options_json ? JSON.parse(approval.options_json) : [];
  } catch { /* ignore malformed */ }

  return (
    <motion.div {...listItem} layout className="rounded-xl border border-red-500/25 bg-gradient-to-br from-red-950/40 to-gray-900/60 px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span className="relative flex-shrink-0 mt-1">
          <span className="block w-2 h-2 rounded-full bg-red-400" />
          <span className="absolute inset-0 w-2 h-2 rounded-full bg-red-400 animate-ping opacity-60" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] text-gray-100 leading-snug">{approval.question}</p>
          <p className="text-[11px] text-gray-500 mt-1 truncate">
            {approval.project_icon || '⌨️'} {approval.project_name || approval.slug || approval.session_name} · live terminal
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2.5 ml-[18px]">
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
              className={`text-[11px] font-medium rounded-lg px-2.5 py-1.5 border transition-all active:scale-95 disabled:opacity-50 ${
                /^yes/i.test(o.label)
                  ? 'bg-green-500/10 text-green-300 border-green-500/40 hover:bg-green-500/25'
                  : /^no/i.test(o.label)
                  ? 'bg-red-500/10 text-red-300 border-red-500/40 hover:bg-red-500/25'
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
    </motion.div>
  );
}

// A board agent asked you a direct question — answer inline.
export function AgentQuestionCard({ question }: { question: any }) {
  const answer = useAnswerAgentQuestion();
  const [text, setText] = useState('');

  return (
    <motion.div {...listItem} layout className="rounded-xl border border-indigo-500/25 bg-gradient-to-br from-indigo-950/40 to-gray-900/60 px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span className="text-sm flex-shrink-0 mt-0.5">🙋</span>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] text-gray-100 leading-snug">{question.question_text}</p>
          <p className="text-[11px] text-gray-500 mt-1">
            {question.from_agent_name || 'board agent'} · question for you
          </p>
        </div>
      </div>
      <form
        className="flex gap-1.5 mt-2.5 ml-7"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || answer.isPending) return;
          answer.mutate({ id: question.id, answer_text: text.trim() });
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type your answer…"
          className="flex-1 min-w-0 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-indigo-500/70 focus:ring-1 focus:ring-indigo-500/30 transition-shadow"
        />
        <button
          type="submit"
          disabled={!text.trim() || answer.isPending}
          className="text-[11px] font-medium rounded-lg px-3 py-1.5 border bg-indigo-500/10 text-indigo-300 border-indigo-500/40 hover:bg-indigo-500/25 active:scale-95 transition-all disabled:opacity-50"
        >
          {answer.isPending ? 'Sending…' : 'Answer'}
        </button>
      </form>
    </motion.div>
  );
}

// Board/agent-generated prompt awaiting your yes/no — approve inline or open
// the Command Centre for a full review.
export function PromptApprovalRow({ prompt }: { prompt: any }) {
  const update = useUpdateCommandPrompt();
  const [error, setError] = useState<string | null>(null);

  return (
    <motion.li {...listItem} layout className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 -mx-1 hover:bg-gray-800/40 transition-colors">
      <span className="mt-0.5 text-sm flex-shrink-0">{prompt.project_icon || '📋'}</span>
      <span className="flex-1 min-w-0">
        <span className="text-[13px] text-gray-200 leading-snug">{prompt.title}</span>
        <span className="block text-[11px] text-gray-500 truncate mt-0.5">
          {prompt.project_name}
          {prompt.agent_provider ? ` · ${prompt.agent_provider}` : ''}
          {prompt.execution_mode === 'auto' ? ' · runs automatically once approved' : ''}
        </span>
        {error && <span className="block text-[11px] text-red-400 mt-0.5">{error}</span>}
      </span>
      <span className="flex items-center gap-1.5 flex-shrink-0 mt-0.5">
        <button
          disabled={update.isPending}
          onClick={() =>
            update.mutate(
              { id: prompt.id, status: 'approved' },
              { onError: (e: any) => setError(e?.message || 'Approve failed — review in Command Centre') },
            )
          }
          className="text-[11px] font-medium rounded-lg px-2.5 py-1.5 border bg-green-500/10 text-green-300 border-green-500/40 hover:bg-green-500/25 active:scale-95 transition-all disabled:opacity-50"
        >
          ✓ Approve
        </button>
        <button
          disabled={update.isPending}
          onClick={() =>
            update.mutate(
              { id: prompt.id, parked: true },
              { onError: (e: any) => setError(e?.message || 'Park failed') },
            )
          }
          title="Park for later — removes it from today's queue; find it again in the Command Centre"
          className="text-[11px] font-medium rounded-lg px-2.5 py-1.5 border bg-gray-700/30 text-gray-400 border-gray-600/50 hover:bg-gray-700/60 hover:text-gray-200 active:scale-95 transition-all disabled:opacity-50"
        >
          💤 Park
        </button>
        <Link
          to={`/command-centre?prompt=${prompt.id}`}
          className="text-[11px] text-gray-500 hover:text-gray-200 px-1.5 py-1.5 transition-colors"
        >
          Review →
        </Link>
      </span>
    </motion.li>
  );
}

// The full queue, urgency-ordered. Landing centrepiece of Developer mode.
export function ApprovalQueue() {
  const { data: prompts, isLoading: promptsLoading } = useAllCommandPrompts();
  const { data: approvals } = useTerminalApprovals();
  const { data: questions } = useAgentQuestions({ status: 'pending' });

  const awaiting = (prompts || []).filter(isAwaitingPrompt);
  const liveApprovals = approvals || [];
  const pendingQuestions = questions || [];
  const total = awaiting.length + liveApprovals.length + pendingQuestions.length;

  return (
    <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px] bg-amber-500/15">⚡</span>
          <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Decide now</h2>
        </div>
        <span className={`text-[11px] font-medium rounded-full px-2.5 py-0.5 border ${
          total > 0
            ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
            : 'text-gray-500 bg-gray-800/60 border-gray-700/50'
        }`}>
          {total} pending
        </span>
      </div>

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
      ) : total === 0 ? (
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
  );
}
