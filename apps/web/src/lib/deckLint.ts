// Deck lint (spec §6.6) — pure client-side text rules, flagged inline, never
// blocking. A slide counts as "complete" for the completeness score only when
// non-empty AND lint-clean (kept explainable — no separate penalty).

import type { DeckSlide } from '@shared/types';
import { DECK_OUTLINE } from './pitchBenchmarks';

export interface LintFinding {
  slideKey: string;
  rule: string;
  severity: 'warn' | 'error';
  message: string;
  match: string;
}

interface LintRule {
  key: string;
  severity: 'warn' | 'error';
  message: string;
  // scoped: only runs on slides whose outline lists it; global rules run everywhere
  global?: boolean;
  test: (text: string) => RegExpMatchArray | null;
}

const RULES: LintRule[] = [
  {
    key: 'top-down-tam', severity: 'error', global: true,
    message: 'Top-down TAM claim — size the market bottom-up from labor budgets instead.',
    test: (t) => t.match(/top.?down|(if we (capture|get)|just)\s*\d+(\.\d+)?%\s*of\s+(the\s+)?\$?\d+\s*(b|t|bn|tn|billion|trillion)/i),
  },
  {
    key: 'no-competitors', severity: 'error', global: true,
    message: '"No competitors" — investors read this as "no market" or "no research".',
    test: (t) => t.match(/\bno\s+(real\s+|direct\s+)?competit(ors|ion)\b/i),
  },
  {
    key: 'hundred-percent', severity: 'error', global: true,
    message: '100% accuracy / full replacement claims do not survive diligence — cite eval numbers instead.',
    test: (t) => t.match(/100%\s*(accura(cy|te)|precision|success|reliab)|fully\s+replaces?\s+(all\s+)?humans?/i),
  },
  {
    key: 'seat-only-pricing', severity: 'warn',
    message: 'Seat-only pricing with no usage/outcome component — correlates with ~2.3× higher churn.',
    test: (t) => (/per[-\s]?seat|seat[-\s]?based/i.test(t) && !/usage|consumption|outcome|credit|volume/i.test(t))
      ? (t.match(/per[-\s]?seat|seat[-\s]?based/i)) : null,
  },
  {
    key: 'ai-powered-thesis', severity: 'warn',
    message: '"AI-powered" as a thesis — lead with the labor outcome, not the technology.',
    test: (t) => t.match(/\bAI[-\s]?powered\b/i),
  },
  {
    key: 'proprietary-code-moat', severity: 'error', global: true,
    message: '"Our code is proprietary" is an explicit anti-moat — data, workflow embedding, and switching costs are moats.',
    test: (t) => t.match(/(code(base)?\s+is\s+proprietary|proprietary\s+code(base)?\s*(=|is)?\s*(the\s+)?moat)/i),
  },
];

const ruleByKey = new Map(RULES.map((r) => [r.key, r]));

export function lintDeck(slides: DeckSlide[]): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const slide of slides) {
    const text = `${slide.title || ''}\n${slide.body_md || ''}`;
    if (!text.trim()) continue;
    const scoped = DECK_OUTLINE.find((o) => o.key === slide.key)?.lintRules ?? [];
    const applicable = RULES.filter((r) => r.global || scoped.includes(r.key));
    // Scoped rules always run on their slide even if also global.
    for (const key of scoped) {
      const r = ruleByKey.get(key);
      if (r && !applicable.includes(r)) applicable.push(r);
    }
    for (const rule of applicable) {
      const m = rule.test(text);
      if (m) {
        findings.push({ slideKey: slide.key, rule: rule.key, severity: rule.severity, message: rule.message, match: m[0] });
      }
    }
  }
  return findings;
}

export function slideComplete(slide: DeckSlide, findings: LintFinding[]): boolean {
  return (slide.body_md || '').trim().length > 0 && !findings.some((f) => f.slideKey === slide.key);
}
