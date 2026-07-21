// Static benchmark / calibration config for Investor mode (docs/MODES.md D11).
// EDITABLE REFERENCE DATA — every value carries its source. These numbers are
// from the AI Founder Fundraising Playbook (2026); the full source doc is a
// pending ingest task (see CEO gap list). Components render values read-only
// with the source attached; nothing here is per-project data.

import { DECK_SLIDE_KEYS, DD_QUESTION_KEYS, type DeckSlideKey, type DDQuestionKey } from '@shared/types';

const SOURCE = 'AI Founder Fundraising Playbook (2026)';

export const GROSS_MARGIN_BENCHMARKS = [
  { segment: 'AI-startup average', medianPct: 52, source: SOURCE },
  { segment: 'Balanced model+product plays', medianPct: 53, source: SOURCE },
  { segment: 'Pure application layer', medianPct: 45, source: SOURCE },
  { segment: 'Classic SaaS', rangePct: [80, 90] as [number, number], source: SOURCE },
];

export const MARGIN_HELP =
  'Inference can climb from ~20% to ~23% of total spend as usage grows — scale does not dilute AI COGS the way it did SaaS hosting.';

export const ROUND_BENCHMARKS = {
  seed: { medianRaiseUsd: 4_000_000, source: SOURCE },
  seriesA: { medianValuationUsd: 48_000_000, medianDilutionPct: 17.9, source: SOURCE },
  selectivityNote: 'Early-stage (<$15M) rounds take only ~4% of AI capital — selectivity is the message.',
};

export const COGS_LEVERS: { key: string; label: string; help: string }[] = [
  { key: 'model_routing', label: 'Dynamic model routing', help: 'Cheap models for routine tasks, frontier for hard reasoning — up to ~5× inference savings.' },
  { key: 'prompt_caching', label: 'Prompt/context caching', help: '~90% input discount at major providers. Anthropic: explicit breakpoints, 1.25× write / 0.10× read. OpenAI: automatic. Gemini: discounted reads + hourly cache-storage fee.' },
  { key: 'batch_tiers', label: 'Batch tiers for non-urgent work', help: '~50% discount on async workloads.' },
  { key: 'prompt_compression', label: 'Prompt compression / context pruning', help: 'Shorter contexts compound with caching.' },
  { key: 'output_limits', label: 'Output budgets per task class', help: 'Cap generation length where the task allows it.' },
];

export const PRICING_MODELS = [
  { key: 'consumption', label: 'Consumption' },
  { key: 'digital_salary', label: 'Agent "digital salary"' },
  { key: 'per_interaction', label: 'Per-interaction' },
  { key: 'outcome', label: 'Outcome-based' },
  { key: 'hybrid', label: 'Hybrid' },
];

export const PRICING_HELP =
  'Seat-only pricing correlates with ~2.3× higher churn. Outcome pricing works only with (a) a tightly scoped task, (b) an objective success signal, (c) logs as the billing source of truth (the Intercom Fin per-resolved-ticket model).';

export const DD_QUESTIONS: Record<DDQuestionKey, { question: string; guidance: string; antiAnswer?: string }> = {
  model_independence: {
    question: 'Model independence / displacement — what happens if a frontier lab releases this capability natively, or raises API prices 3×?',
    guidance: 'Why does the product get STRONGER as frontier models improve? Evidence: fine-tuned open-weight models, a routing layer, or a proprietary data layer — not a thin wrapper on one closed API.',
  },
  labor_substitution: {
    question: 'Labor substitution — exactly which labor line item, outsourced service, or headcount does this replace, and who owns that budget?',
    guidance: 'Line-of-business sponsor vs procurement. Include documented ROI (hours saved, error reduction). Traditional SaaS competed for IT budgets (~1% of GDP); vertical AI competes for the labor line (~13% of US GDP) — investors fund the latter framing.',
  },
  data_defensibility: {
    question: 'Data defensibility — what data could an equally funded competitor not buy or replicate within 18 months?',
    guidance: 'How does the system turn messy, unstructured knowledge (~80% of corporate data) into a structured, compounding advantage?',
    antiAnswer: '"Our code is proprietary" is an explicit anti-answer.',
  },
  reliability: {
    question: 'Reliability — golden dataset? Task success metrics (Pass@1)? Human review rate? Escalation flow on failure? Regression evals in CI?',
    guidance: 'The live numbers bind read-only from AI Operator mode; the authored part is the escalation story.',
  },
};

export interface DeckSlideSpec {
  key: DeckSlideKey;
  title: string;
  guidance: string;
  lintRules: string[]; // keys into LINT_RULES scoped to this slide
}

export const DECK_OUTLINE: DeckSlideSpec[] = [
  { key: 'title_thesis', title: 'Title / thesis', guidance: 'What it does, one line.', lintRules: ['ai-powered-thesis'] },
  { key: 'problem', title: 'Problem', guidance: 'Quantified labor bottleneck + cost of inaction.', lintRules: ['ai-powered-thesis'] },
  { key: 'current_workaround', title: 'Current workaround', guidance: 'Manual labor, outsourcing, legacy SaaS.', lintRules: [] },
  { key: 'product', title: 'Product', guidance: 'Task completion and agent workflows — not UI screenshots.', lintRules: ['hundred-percent'] },
  { key: 'agent_reliability', title: 'Agent reliability', guidance: 'Evals, Pass@1, human review, escalation.', lintRules: ['hundred-percent'] },
  { key: 'market', title: 'Market', guidance: 'Bottom-up from labor budgets.', lintRules: ['top-down-tam'] },
  { key: 'defensibility', title: 'Defensibility', guidance: 'Data flywheel, workflow embedding, switching costs.', lintRules: ['no-competitors', 'proprietary-code-moat'] },
  { key: 'traction', title: 'Traction', guidance: 'Paid pilots, expansion, usage, documented ROI.', lintRules: [] },
  { key: 'business_model', title: 'Business model', guidance: 'Value metric, margins, expansion path.', lintRules: ['seat-only-pricing'] },
  { key: 'the_ask', title: 'The Ask', guidance: 'Audience-tuned: raise tied to explicit milestones (VC); mandate, pilot scope, team + resourcing (internal); partnership terms + success criteria (enterprise).', lintRules: [] },
];

export const ASK_GUIDANCE: Record<string, string> = {
  vc: 'Raise amount tied to explicit milestones — e.g. "£X to reach £Y ARR and Series A readiness".',
  internal: 'Mandate, pilot scope, team and resourcing.',
  enterprise: 'Partnership terms and success criteria.',
};

// Deck/dd key arrays re-exported so UI code has one import site.
export { DECK_SLIDE_KEYS, DD_QUESTION_KEYS };

export const TRACTION_CALIBRATION = [
  { label: 'Median AI seed round', value: '≈ $4M', source: SOURCE },
  { label: 'Series A median valuation', value: '≈ $48M at ≈ 17.9% dilution', source: SOURCE },
  { label: 'Early-stage share of AI capital', value: '≈ 4% of rounds are <$15M — selectivity is the message', source: SOURCE },
];

export const EU_AI_ACT_TIMELINE = [
  { date: 'Feb 2025', item: 'Prohibited-practice bans in force' },
  { date: 'Aug 2026', item: 'Transparency obligations (incl. AI-content watermarking)' },
  { date: 'Dec 2027', item: 'Full high-risk obligations' },
  { date: '—', item: 'Fines up to €35M or 7% of global turnover' },
];

export const GTM_HELP = {
  buyingCommittee: 'Layers per target account: line-of-business sponsor / IT-ML reviewer / security & tenancy / legal & IP / AI governance — with a doc-pack per layer (ROI calculator, SOC2/VPC posture, copyright indemnification, bias & GDPR notes).',
  pilotToPaid: '~95% of enterprise GenAI pilots fail on workflow integration, security blockers, and incentives — not model quality. Write the business case that converts the proof-of-concept.',
  positioning: 'Where relevant: the multiplayer/multi-stakeholder angle (shared workflows across external parties = network effects and switching costs) and the "copy your best human" automation framing.',
};
