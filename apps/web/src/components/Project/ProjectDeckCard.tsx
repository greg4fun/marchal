import { useState } from 'react';
import { useProjectDeckleDecks, usePublishPitchPackDeck, useRefreshDeckleQuestions, useDeckleDeckQuestions } from '../../hooks/useDeckle';
import { useProjectPitchPacks } from '../../hooks/useInvestor';
import type { DeckleDeck } from '../../lib/api';

function ExternalIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
    </svg>
  );
}

// The access code is read out to a room or pasted into a chat, so one-click copy
// matters more here than it looks — retyping an 8-char code live is where a demo stalls.
function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="text-xs px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
      title={`Copy ${label}`}
    >
      {copied ? 'copied' : 'copy'}
    </button>
  );
}

function DeckRow({ deck, projectId, packId }: { deck: DeckleDeck; projectId: string; packId?: string }) {
  const publish = usePublishPitchPackDeck(projectId);
  const refresh = useRefreshDeckleQuestions(projectId);
  const [showQuestions, setShowQuestions] = useState(false);
  const questions = useDeckleDeckQuestions(showQuestions ? deck.id : null);

  const audience = deck.kind === 'investor' ? deck.ref_id : null;

  return (
    <div className="rounded border border-gray-800 bg-gray-900/40 p-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <a
          href={deck.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-indigo-400 hover:text-indigo-300"
        >
          <ExternalIcon />
          {deck.title}
        </a>
        {audience && <span className="text-[10px] uppercase tracking-wide text-gray-500 border border-gray-700 rounded px-1">{audience}</span>}
        {deck.visibility === 'private' && (
          <span className="text-[10px] uppercase tracking-wide text-amber-500/80 border border-amber-900/60 rounded px-1">private</span>
        )}
        <CopyButton value={deck.url} label="deck link" />
      </div>

      <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs text-gray-500">
        {deck.code ? (
          <span className="inline-flex items-center gap-1.5">
            Access code <code className="text-gray-300 bg-gray-800 px-1.5 py-0.5 rounded font-mono">{deck.code}</code>
            <CopyButton value={deck.code} label="access code" />
          </span>
        ) : (
          <span>Public — no access code</span>
        )}
        <span className="text-gray-700">·</span>
        <span>published {new Date(deck.published_at).toLocaleString()}</span>
      </div>

      <div className="mt-2 flex items-center gap-2 flex-wrap">
        {packId && (
          <button
            onClick={() => publish.mutate({ packId })}
            disabled={publish.isPending}
            className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 disabled:opacity-50"
            // Regeneration overwrites in place: same URL, same code. Say so, because
            // "regenerate" otherwise reads like it will invalidate a link already sent out.
            title="Re-publish this deck from the current pitch pack — same URL and access code"
          >
            {publish.isPending ? 'Regenerating…' : 'Regenerate deck'}
          </button>
        )}
        <button
          onClick={() => refresh.mutate(deck.id)}
          disabled={refresh.isPending}
          className="text-xs px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 disabled:opacity-50"
          title="Pull the questions the audience asked in the deck into marshal"
        >
          {refresh.isPending ? 'Pulling…' : 'Pull questions'}
        </button>
        <button
          onClick={() => setShowQuestions((v) => !v)}
          className="text-xs px-2 py-1 rounded text-gray-400 hover:text-gray-200"
        >
          {showQuestions ? 'Hide' : 'Show'} questions
          {deck.question_count ? ` (${deck.question_count}${deck.unanswered_count ? `, ${deck.unanswered_count} open` : ''})` : ''}
        </button>
      </div>

      {publish.isError && <p className="mt-1.5 text-xs text-red-400">{(publish.error as Error).message}</p>}
      {refresh.isError && <p className="mt-1.5 text-xs text-red-400">{(refresh.error as Error).message}</p>}
      {refresh.isSuccess && !refresh.isPending && (
        <p className="mt-1.5 text-xs text-gray-500">
          Pulled {refresh.data.pulled} question{refresh.data.pulled === 1 ? '' : 's'} · {refresh.data.unanswered} unanswered
        </p>
      )}

      {showQuestions && (
        <div className="mt-2 border-t border-gray-800 pt-2 space-y-1.5">
          {questions.isLoading && <p className="text-xs text-gray-600">Loading…</p>}
          {questions.data?.length === 0 && (
            <p className="text-xs text-gray-600">No questions pulled yet. Hit "Pull questions" after a session.</p>
          )}
          {questions.data?.map((q) => (
            <div key={q.id} className="text-xs">
              <div className="flex items-start gap-2">
                <span className="text-gray-600 font-mono shrink-0">▲{q.votes}</span>
                <span className={q.answered ? 'text-gray-500' : 'text-gray-200'}>{q.text}</span>
                {!q.answered && <span className="text-[10px] text-amber-500/80 shrink-0">open</span>}
              </div>
              {q.answer_text && <p className="ml-7 mt-0.5 text-gray-500">↳ {q.answer_text}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Surfaces this project's live Deckle decks — link, access code and a Regenerate
// button — plus the audience questions pulled back from them. Mirrors
// ProjectEndpoints: a self-contained card of shareable URLs for this project.
//
// Investor decks are generated FROM a pitch pack, so with no pack there is nothing
// to publish and the card hides itself rather than offering a dead button.
export function ProjectDeckCard({ projectId }: { projectId: string }) {
  const decks = useProjectDeckleDecks(projectId);
  const packs = useProjectPitchPacks(projectId);
  const publish = usePublishPitchPackDeck(projectId);

  const packList = (packs.data ?? []).filter((p: any) => p.status !== 'archived');
  const deckList = decks.data ?? [];
  if (!packList.length && !deckList.length) return null;

  // Pack per audience, so a deck row can find the pack that regenerates it.
  const packFor = (audience: string | null) => packList.find((p: any) => p.audience === audience);
  const undecked = packList.filter((p: any) => !deckList.some((d) => d.kind === 'investor' && d.ref_id === p.audience));

  return (
    <div className="rounded-lg border border-gray-800 bg-gray-900/30 p-3">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-medium text-gray-400 uppercase tracking-wide">Interactive decks</h3>
        <span className="text-[10px] text-gray-600">Deckle · audience follows live, taps for AI answers</span>
      </div>

      <div className="space-y-2">
        {deckList.map((d) => (
          <DeckRow key={d.id} deck={d} projectId={projectId} packId={packFor(d.ref_id)?.id} />
        ))}

        {undecked.map((p: any) => (
          <div key={p.id} className="flex items-center justify-between gap-2 rounded border border-dashed border-gray-800 p-2.5">
            <span className="text-xs text-gray-500">
              No live deck for the <span className="text-gray-300">{p.audience}</span> pitch pack yet.
            </span>
            <button
              onClick={() => publish.mutate({ packId: p.id })}
              disabled={publish.isPending}
              className="text-xs px-2 py-1 rounded bg-indigo-600/80 hover:bg-indigo-600 text-white disabled:opacity-50"
            >
              {publish.isPending ? 'Publishing…' : 'Publish deck'}
            </button>
          </div>
        ))}
      </div>

      {publish.isError && <p className="mt-2 text-xs text-red-400">{(publish.error as Error).message}</p>}
    </div>
  );
}
