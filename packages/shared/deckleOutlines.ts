// ─── marshal content -> Deckle outlines ──────────────────────────────────
// Pure mapping functions, deliberately free of DB and network so both callers can
// use them and both are testable without a fixture server: the Hono router maps
// pitch packs, scripts/board.ts maps meetings.
//
// The load-bearing rule for every mapper here (DECKLE-API.md): the in-deck AI
// answers audience questions from title+bullets+notes ONLY. Bullets are the slide;
// `notes` is the diligence layer. A slide whose notes are thin looks fine on screen
// and then fails the moment an investor taps "Explain this" — so the mappers push
// every metric, source and objection they can reach into notes.

import {
  capBullets, markdownToBullets, stripMarkdown,
  type DeckleOutline, type DeckleSlide,
} from './deckle';
import type { DeckSlideKey, PitchAudience } from './types';

/** Fallback headings when an author left a slide title blank. */
const SLIDE_TITLES: Record<DeckSlideKey, string> = {
  title_thesis: 'Thesis',
  problem: 'The problem',
  current_workaround: 'How it is done today',
  product: 'The product',
  agent_reliability: 'Agent reliability',
  market: 'Market',
  defensibility: 'Defensibility',
  traction: 'Traction',
  business_model: 'Business model',
  the_ask: 'The ask',
};

const AUDIENCE_FRAMING: Record<PitchAudience, string> = {
  vc: 'Audience: venture investors. The ask is a raise; they diligence market size, defensibility and traction quality.',
  internal: 'Audience: internal leadership. The ask is a mandate or pilot budget; they diligence opportunity cost and delivery risk.',
  enterprise: 'Audience: enterprise buyer. The ask is a design partnership; they diligence reliability, security and support.',
};

export interface PitchPackDeckSlide {
  key: DeckSlideKey;
  title?: string;
  body_md?: string;
  speaker_notes_md?: string;
}

export interface PitchPackForDeck {
  audience?: PitchAudience;
  deck?: PitchPackDeckSlide[];
  dd_answers?: Array<{ question_key: string; answer_md?: string; status?: string }>;
  unit_economics?: Record<string, any>;
  gtm_evidence?: Record<string, any>;
  traction?: { narrative_md?: string; metrics?: Array<{ label: string; value: string; as_of?: string }> };
  compliance?: Record<string, any>;
  moat_statement_md?: string | null;
  one_pager_md?: string | null;
}

export interface ProjectForDeck {
  name: string;
  goal?: string | null;
  problem?: string | null;
  solution?: string | null;
}

/** Read-time bound metrics (computePitchBindings). Never stored on the pack — they
 *  are the numbers that must not drift from operations, so they are stamped into
 *  notes at publish time with their source. */
export interface PitchBindings {
  [k: string]: { value: any; source?: string; as_of?: string | null } | undefined;
}

function fmtBinding(label: string, b?: { value: any; source?: string; as_of?: string | null }): string | null {
  if (!b || b.value === null || b.value === undefined) return null;
  const src = [b.source, b.as_of].filter(Boolean).join(', ');
  return `- ${label}: ${b.value}${src ? ` (${src})` : ''}`;
}

/** Diligence material to append to a given slide's notes, keyed by slide. */
function diligenceFor(
  key: DeckSlideKey,
  pack: PitchPackForDeck,
  project: ProjectForDeck,
  bindings: PitchBindings,
): string[] {
  const out: string[] = [];
  const dd = (k: string) => pack.dd_answers?.find((a) => a.question_key === k)?.answer_md?.trim();
  const ue = pack.unit_economics ?? {};
  const gtm = pack.gtm_evidence ?? {};

  switch (key) {
    case 'title_thesis':
      if (project.goal) out.push(`Goal: ${project.goal}`);
      if (pack.moat_statement_md) out.push(`Moat: ${stripMarkdown(pack.moat_statement_md)}`);
      break;
    case 'problem':
      if (project.problem) out.push(`Problem (project spec): ${project.problem}`);
      break;
    case 'current_workaround':
      if (gtm.buying_committee_md) out.push(`Buying committee: ${stripMarkdown(gtm.buying_committee_md)}`);
      break;
    case 'product':
      if (project.solution) out.push(`Solution (project spec): ${project.solution}`);
      break;
    case 'agent_reliability': {
      const a = dd('reliability');
      if (a) out.push(`Reliability diligence: ${stripMarkdown(a)}`);
      const b = fmtBinding('Eval pass rate', bindings.eval_pass_rate);
      if (b) out.push(`Bound metrics (live, from eval runs):\n${b}`);
      const mi = dd('model_independence');
      if (mi) out.push(`Model independence: ${stripMarkdown(mi)}`);
      break;
    }
    case 'market': {
      if (gtm.positioning_md) out.push(`Positioning: ${stripMarkdown(gtm.positioning_md)}`);
      const ch = fmtBinding('Channel signals', bindings.channel_signals);
      if (ch) out.push(`Channel evidence:\n${ch}`);
      const ls = dd('labor_substitution');
      if (ls) out.push(`Labor substitution: ${stripMarkdown(ls)}`);
      break;
    }
    case 'defensibility': {
      const a = dd('data_defensibility');
      if (a) out.push(`Data defensibility: ${stripMarkdown(a)}`);
      if (pack.moat_statement_md) out.push(`Moat statement: ${stripMarkdown(pack.moat_statement_md)}`);
      break;
    }
    case 'traction': {
      if (pack.traction?.narrative_md) out.push(`Narrative: ${stripMarkdown(pack.traction.narrative_md)}`);
      const metrics = (pack.traction?.metrics ?? [])
        .filter((m) => m?.label)
        .map((m) => `- ${m.label}: ${m.value}${m.as_of ? ` (as of ${m.as_of})` : ''}`);
      if (metrics.length) out.push(`Metrics:\n${metrics.join('\n')}`);
      const partner = fmtBinding('Design-partner ROI', bindings.partner_roi);
      if (partner) out.push(`Bound metrics (live):\n${partner}`);
      if (gtm.pilot_to_paid_md) out.push(`Pilot -> paid conversion: ${stripMarkdown(gtm.pilot_to_paid_md)}`);
      break;
    }
    case 'business_model': {
      const econ: string[] = [];
      if (ue.pricing_model) econ.push(`- Pricing model: ${ue.pricing_model}`);
      if (ue.gross_margin_pct != null) econ.push(`- Gross margin: ${ue.gross_margin_pct}%`);
      if (ue.target_margin_pct != null) econ.push(`- Target margin: ${ue.target_margin_pct}%`);
      const cost = fmtBinding('Cost per Mtok', bindings.cost_per_mtok);
      if (cost) econ.push(cost);
      const spend = fmtBinding('30d AI spend', bindings.cost_30d);
      if (spend) econ.push(spend);
      if (econ.length) out.push(`Unit economics:\n${econ.join('\n')}`);
      if (ue.margin_path_md) out.push(`Margin path: ${stripMarkdown(ue.margin_path_md)}`);
      if (ue.pricing_notes_md) out.push(`Pricing notes: ${stripMarkdown(ue.pricing_notes_md)}`);
      const levers = (ue.cogs_levers ?? [])
        .filter((l: any) => l?.key)
        .map((l: any) => `- ${l.key}: ${l.done ? 'done' : 'open'}${l.note ? ` — ${l.note}` : ''}`);
      if (levers.length) out.push(`COGS levers:\n${levers.join('\n')}`);
      break;
    }
    case 'the_ask': {
      const c = pack.compliance ?? {};
      const comp: string[] = [];
      if (c.eu_ai_act_tier) comp.push(`- EU AI Act tier: ${c.eu_ai_act_tier}`);
      if (c.gdpr_status) comp.push(`- GDPR: ${c.gdpr_status}`);
      if (c.tdm_audit_status) comp.push(`- TDM audit: ${c.tdm_audit_status}`);
      if (comp.length) out.push(`Compliance posture (common objection):\n${comp.join('\n')}`);
      if (c.notes_md) out.push(`Compliance notes: ${stripMarkdown(c.notes_md)}`);
      break;
    }
  }
  return out;
}

/**
 * Map an authored pitch pack to a Deckle outline: one idea per slide, <=4 bullets,
 * diligence in notes.
 *
 * Slides with neither bullets nor diligence are dropped. A 10-slide skeleton is the
 * default state of every pack (initialDeck() seeds ten empty slides), so publishing
 * it verbatim would hand an investor a deck of blank slides.
 */
export function pitchPackToOutline(
  pack: PitchPackForDeck,
  project: ProjectForDeck,
  bindings: PitchBindings = {},
): DeckleOutline {
  const audience: PitchAudience = pack.audience ?? 'vc';
  const slides: DeckleSlide[] = [];

  for (const s of pack.deck ?? []) {
    if (!s?.key) continue;
    const { bullets, overflow } = capBullets(markdownToBullets(s.body_md).map(stripMarkdown));

    const noteParts: string[] = [];
    if (s.speaker_notes_md?.trim()) noteParts.push(stripMarkdown(s.speaker_notes_md));
    // Overflow is context the author wrote but the slide can't hold — it belongs in
    // notes, where the AI can still surface it on request.
    if (overflow.length) noteParts.push(`Also worth knowing:\n${overflow.map((b) => `- ${b}`).join('\n')}`);
    noteParts.push(...diligenceFor(s.key, pack, project, bindings));

    if (!bullets.length && !noteParts.length) continue;

    slides.push({
      id: s.key,
      title: s.title?.trim() || SLIDE_TITLES[s.key] || s.key,
      bullets,
      notes: noteParts.join('\n\n'),
    });
  }

  // Framing + objection handling ride on the first slide's notes: the AI grounds on
  // the whole doc, so this is where "who is asking and what will they push on" lands.
  if (slides.length) {
    const framing = [AUDIENCE_FRAMING[audience]];
    if (pack.one_pager_md?.trim()) {
      framing.push(`One-pager (full context for questions):\n${stripMarkdown(pack.one_pager_md).slice(0, 4000)}`);
    }
    const unanswered = (pack.dd_answers ?? []).filter((a) => a.status !== 'pitch_ready').map((a) => a.question_key);
    if (unanswered.length) {
      framing.push(
        `Known-weak diligence areas (do NOT overclaim; say what is being done instead): ${unanswered.join(', ')}`,
      );
    }
    slides[0].notes = [slides[0].notes, ...framing].filter(Boolean).join('\n\n');
  }

  return { title: `${project.name} — ${audience === 'vc' ? 'Investor pitch' : audience === 'enterprise' ? 'Design partnership' : 'Internal pitch'}`, slides, images: {}, embeds: {} };
}

export interface MeetingForDeck {
  id: string;
  title: string;
  agenda_md?: string | null;
  report_md?: string | null;
  actionables?: Array<{ title: string; body_md?: string; rationale?: string | null; status?: string }>;
}

/**
 * Map a board meeting to a Deckle deck the CEO presents from (and the board reads
 * along with on their phones).
 *
 * Sectioned on the agenda's markdown headings, because that is the only structure
 * board.ts's agenda has — it is free-form markdown, not JSON. Falls back to a
 * single-slide deck if there are no headings.
 */
export function boardMeetingToOutline(meeting: MeetingForDeck): DeckleOutline {
  const slides: DeckleSlide[] = [];
  const sections = splitMarkdownSections(meeting.agenda_md ?? '');

  slides.push({
    id: 'agenda',
    title: meeting.title,
    bullets: capBullets(sections.map((s) => s.heading)).bullets,
    notes: `Board meeting agenda. Full agenda:\n\n${stripMarkdown(meeting.agenda_md ?? '').slice(0, 6000)}`,
  });

  for (const [i, sec] of sections.entries()) {
    const { bullets, overflow } = capBullets(markdownToBullets(sec.body).map(stripMarkdown));
    if (!bullets.length && !sec.body.trim()) continue;
    slides.push({
      id: `agenda-${i}`,
      title: sec.heading,
      bullets,
      notes: [
        overflow.length ? `Also:\n${overflow.map((b) => `- ${b}`).join('\n')}` : '',
        `Source (agenda section):\n${stripMarkdown(sec.body).slice(0, 4000)}`,
      ].filter(Boolean).join('\n\n'),
    });
  }

  if (meeting.report_md?.trim()) {
    const report = stripMarkdown(meeting.report_md);
    slides.push({
      id: 'verdict',
      title: "Chairman's verdict",
      bullets: capBullets(markdownToBullets(meeting.report_md).map(stripMarkdown)).bullets,
      notes: `Full board report and minutes:\n\n${report.slice(0, 6000)}`,
    });
  }

  const actionables = (meeting.actionables ?? []).filter((a) => a?.title);
  if (actionables.length) {
    slides.push({
      id: 'decisions',
      title: 'Decisions for the CEO',
      bullets: capBullets(actionables.map((a) => a.title)).bullets,
      notes: `Each actionable, with the board's rationale — the CEO approves, edits or dismisses:\n\n${
        actionables
          .map((a, i) => `${i + 1}. ${a.title}\n   Rationale: ${a.rationale || 'not given'}\n   Proposed: ${stripMarkdown(a.body_md || '').slice(0, 600)}`)
          .join('\n\n')
      }`,
    });
  }

  return { title: meeting.title, slides, images: {}, embeds: {} };
}

/** Split markdown into `## heading` sections. Content before the first heading is ignored. */
export function splitMarkdownSections(md: string): Array<{ heading: string; body: string }> {
  if (!md?.trim()) return [];
  const lines = md.split('\n');
  const out: Array<{ heading: string; body: string }> = [];
  let cur: { heading: string; body: string[] } | null = null;
  for (const line of lines) {
    const m = /^#{1,4}\s+(.+)$/.exec(line.trim());
    if (m) {
      if (cur) out.push({ heading: cur.heading, body: cur.body.join('\n').trim() });
      cur = { heading: stripMarkdown(m[1]).trim(), body: [] };
    } else if (cur) {
      cur.body.push(line);
    }
  }
  if (cur) out.push({ heading: cur.heading, body: cur.body.join('\n').trim() });
  return out;
}
