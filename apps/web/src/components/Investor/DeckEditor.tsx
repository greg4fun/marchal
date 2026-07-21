// The fixed ten-slide deck with inline lint findings (spec §6.6). Structure is
// non-negotiable; content is authored per slide. Lint flags, never blocks.

import { useMemo } from 'react';
import type { DeckSlide } from '@shared/types';
import { DECK_OUTLINE, ASK_GUIDANCE } from '../../lib/pitchBenchmarks';
import { lintDeck, slideComplete } from '../../lib/deckLint';

export function DeckEditor({ deck, audience, onChange }: {
  deck: DeckSlide[];
  audience: string;
  onChange: (deck: DeckSlide[]) => void;
}) {
  const findings = useMemo(() => lintDeck(deck), [deck]);

  const slideFor = (key: string): DeckSlide =>
    deck.find((s) => s.key === key) ?? { key: key as any, title: '', body_md: '' };

  const setBody = (key: string, body_md: string) => {
    const has = deck.some((s) => s.key === key);
    onChange(has ? deck.map((s) => (s.key === key ? { ...s, body_md } : s)) : [...deck, { key: key as any, title: '', body_md }]);
  };

  return (
    <div className="space-y-3">
      {DECK_OUTLINE.map((spec, i) => {
        const slide = slideFor(spec.key);
        const slideFindings = findings.filter((f) => f.slideKey === spec.key);
        const complete = slideComplete(slide, findings);
        return (
          <div key={spec.key} className={`rounded-xl border p-3.5 ${complete ? 'border-green-500/25 bg-green-500/[0.03]' : 'border-gray-800 bg-gray-950/40'}`}>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-bold w-5 text-center" style={{ color: 'var(--mode-accent-text)' }}>{i + 1}</span>
              <span className="text-[13px] font-semibold text-gray-200 flex-1">{spec.title}</span>
              {complete && <span className="text-[10px] text-green-400">✓ complete</span>}
            </div>
            <p className="text-[11px] text-gray-600 mb-2 ml-7">
              {spec.key === 'the_ask' ? ASK_GUIDANCE[audience] ?? spec.guidance : spec.guidance}
            </p>
            <textarea
              value={slide.body_md || ''}
              onChange={(e) => setBody(spec.key, e.target.value)}
              rows={3}
              placeholder="Author this slide…"
              className="w-full ml-0 bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-lg px-3 py-2 text-[12px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
            />
            {slideFindings.map((f) => (
              <div key={f.rule} className={`flex items-start gap-1.5 mt-1.5 text-[11px] ${f.severity === 'error' ? 'text-red-400' : 'text-amber-400'}`}>
                <span className="flex-shrink-0 mt-px">{f.severity === 'error' ? '✗' : '⚠'}</span>
                <span>{f.message} <span className="text-gray-600">(matched: “{f.match.slice(0, 40)}”)</span></span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
