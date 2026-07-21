// Demo Mode (/investor/pack/:id/demo): fullscreen, presentation-safe deck
// viewer. Accent-neutral chrome, notifications already silent (Investor mode
// declares no categories), lint/gaps suppressed — one action to present.
// Arrow keys / space navigate; Esc exits back to the editor.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { DeckSlide } from '@shared/types';
import { usePitchPack } from '../../hooks/useInvestor';
import { DECK_OUTLINE } from '../../lib/pitchBenchmarks';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

export function DemoMode() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: pack } = usePitchPack(id ?? null);
  const [index, setIndex] = useState(0);

  const deck = useMemo<DeckSlide[]>(() => {
    let raw: DeckSlide[] = [];
    try { raw = typeof pack?.deck === 'string' ? JSON.parse(pack.deck) : pack?.deck ?? []; } catch {}
    // Present in outline order; empty slides are skipped — present only what exists.
    return DECK_OUTLINE
      .map((spec) => raw.find((s) => s.key === spec.key))
      .filter((s): s is DeckSlide => !!s && (s.body_md || '').trim().length > 0);
  }, [pack]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault(); setIndex((i) => Math.min(i + 1, Math.max(deck.length - 1, 0)));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault(); setIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Escape') {
        navigate(`/investor/pack/${id}`);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deck.length, id, navigate]);

  if (!pack) return null;
  const slide = deck[index];
  const spec = slide ? DECK_OUTLINE.find((o) => o.key === slide.key) : null;

  return (
    // Fullscreen overlay above ALL chrome (nav, mode header, coach, FAB).
    <div className="fixed inset-0 z-[80] bg-gray-950 flex flex-col">
      <div className="flex-1 flex items-center justify-center px-8 sm:px-20">
        {deck.length === 0 ? (
          <div className="text-center">
            <p className="text-gray-400 text-lg">Nothing to present yet.</p>
            <p className="text-gray-600 text-sm mt-2">Author deck slides first — Demo Mode shows only real content.</p>
          </div>
        ) : (
          <div className="max-w-3xl w-full">
            <p className="text-[12px] uppercase tracking-[0.25em] text-gray-600 mb-4">{spec?.title}</p>
            <div className="demo-slide text-gray-100">
              <MarkdownPreview content={slide.body_md} className="!text-lg" />
            </div>
          </div>
        )}
      </div>

      {/* Minimal, accent-neutral footer */}
      <div className="flex items-center justify-between px-6 py-4 text-gray-700">
        <span className="text-[11px]">{pack.project_name}</span>
        <div className="flex items-center gap-1.5">
          {deck.map((s, i) => (
            <button key={s.key} onClick={() => setIndex(i)}
              className={`w-1.5 h-1.5 rounded-full transition-colors ${i === index ? 'bg-gray-300' : 'bg-gray-800 hover:bg-gray-600'}`} />
          ))}
        </div>
        <span className="text-[11px]">
          {deck.length > 0 ? `${index + 1} / ${deck.length}` : ''}
          <button onClick={() => navigate(`/investor/pack/${id}`)} className="ml-4 hover:text-gray-400">esc</button>
        </span>
      </div>
    </div>
  );
}
