// Inventor mode landing (/inventor): "What's worth building next?"
// Unprocessed captures + the top three scored ideas pinned, with promote as
// the primary action. Divergence in, convergence out.

import { Link } from 'react-router-dom';
import { useInbox } from '../../hooks/useProjects';
import { useIdeas } from './IdeaBoard';
import { PromoteIdeaButton } from './PromoteIdeaButton';
import { IdeaBoard } from './IdeaBoard';

export function InventorHome() {
  const { data: inboxItems = [], isLoading: inboxLoading } = useInbox();
  const { ideas } = useIdeas();
  const unprocessed = (inboxItems as any[]).filter((i) => !i.processed);
  const top3 = ideas.filter((p) => p.composite != null).slice(0, 3);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
        {/* Idea inbox */}
        <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px] bg-amber-500/15">📥</span>
              <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Idea inbox</h2>
            </div>
            <Link to="/inbox" className="text-[11px] text-gray-500 hover:text-gray-200 transition-colors">
              Process all →
            </Link>
          </div>
          {inboxLoading ? (
            <p className="text-xs text-gray-500 animate-pulse">Loading…</p>
          ) : unprocessed.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-2xl mb-2">🌱</p>
              <p className="text-[13px] text-gray-400">Inbox clear.</p>
              <p className="text-[11px] text-gray-600 mt-1">Press ⌘N the moment an idea strikes — it lands here.</p>
            </div>
          ) : (
            <ul className="space-y-1">
              {unprocessed.slice(0, 8).map((i: any) => (
                <li key={i.id} className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 -mx-1 hover:bg-gray-800/40 transition-colors">
                  <span className="mt-0.5 flex-shrink-0">{i.content_type === 'voice' ? '🎙' : '✏️'}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] text-gray-200 leading-snug">{(i.transcription || i.content || '').slice(0, 140)}</span>
                    <span className="block text-[11px] text-gray-600 mt-0.5">{(i.created_at || '').slice(0, 10)}</span>
                  </span>
                  <Link
                    to="/inbox"
                    className="text-[11px] text-gray-500 hover:text-white border border-gray-700 hover:border-gray-500 rounded-lg px-2 py-1 flex-shrink-0 transition-colors"
                  >
                    Process →
                  </Link>
                </li>
              ))}
              {unprocessed.length > 8 && (
                <li className="text-[11px] text-gray-600 pl-8 pt-1">+{unprocessed.length - 8} more in the inbox</li>
              )}
            </ul>
          )}
        </div>

        {/* Top scored ideas */}
        <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5 lg:sticky lg:top-28">
          <div className="flex items-center gap-2.5 mb-3">
            <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>🏆</span>
            <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Top scored</h2>
          </div>
          {top3.length === 0 ? (
            <p className="text-[12px] text-gray-600">No scored ideas yet — open one and run the AI analysis.</p>
          ) : (
            <ul className="space-y-2.5">
              {top3.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2.5">
                  <span className="text-[13px] font-bold w-5 text-center" style={{ color: 'var(--mode-accent-text)' }}>{i + 1}</span>
                  <Link to={`/project/${p.slug}`} className="flex-1 min-w-0">
                    <span className="block text-[13px] text-gray-200 truncate">{p.icon} {p.name}</span>
                    <span className="block text-[11px] text-gray-600">score {p.composite}</span>
                  </Link>
                  <PromoteIdeaButton project={p} compact />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Full idea board */}
      <IdeaBoard />
    </div>
  );
}
