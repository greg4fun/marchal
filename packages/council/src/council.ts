// The Board of Directors — a persona-driven strategic council.
//
// Decoupled from the marshal platform (no D1/API/tmux): a small, self-contained
// orchestration that fans a question out to a board of advisor personas, then a
// Chairman synthesizes their views into one decisive recommendation. This is the
// open-source "wow demo" — runnable in one command, provider-agnostic.
import type { Provider } from './providers';

export interface Persona {
  role: string;
  brief: string;
}

/** Default board. Override with a custom roster for domain-specific councils. */
export const DEFAULT_BOARD: Persona[] = [
  { role: 'CEO Advisor', brief: 'overall strategy, focus, and the single most important next move' },
  { role: 'CFO', brief: 'cost, runway, pricing, and financial risk' },
  { role: 'CTO', brief: 'technical feasibility, architecture, and engineering risk' },
  { role: 'Head of Growth', brief: 'distribution, positioning, and go-to-market' },
  { role: 'Chief Risk Officer', brief: 'legal, security, reputational, and downside risk' },
];

const CHAIRMAN: Persona = {
  role: 'Chairman',
  brief: 'synthesize the board into one clear, decisive recommendation',
};

function systemFor(p: Persona): string {
  return [
    `You are the ${p.role} on a strategic advisory board.`,
    `Your focus is ${p.brief}.`,
    'Give specific, actionable analysis from your seat — not generic advice.',
    'Be concise: a few sharp paragraphs or tight bullets. Use markdown.',
    'Do NOT ask follow-up questions; give your complete view and stop.',
  ].join(' ');
}

export interface AdvisorResponse {
  persona: Persona;
  text: string;
}

export interface CouncilResult {
  question: string;
  advisors: AdvisorResponse[];
  chairman: string;
}

export interface RunCouncilOptions {
  provider: Provider;
  board?: Persona[];
  /** Called as each advisor finishes (for streaming UIs). */
  onAdvisor?: (r: AdvisorResponse) => void;
}

export async function runCouncil(question: string, opts: RunCouncilOptions): Promise<CouncilResult> {
  const board = opts.board ?? DEFAULT_BOARD;

  // Fan out to every advisor in parallel.
  const advisors = await Promise.all(
    board.map(async (persona): Promise<AdvisorResponse> => {
      const text = await opts.provider.complete({
        system: systemFor(persona),
        messages: [{ role: 'user', content: question }],
        maxTokens: 1024,
      });
      const r = { persona, text };
      opts.onAdvisor?.(r);
      return r;
    }),
  );

  // Chairman synthesizes the board's views.
  const digest = advisors.map((r) => `### ${r.persona.role}\n${r.text}`).join('\n\n');
  const chairman = await opts.provider.complete({
    system: systemFor(CHAIRMAN),
    messages: [
      {
        role: 'user',
        content:
          `The board was asked:\n\n"${question}"\n\n` +
          `Here are the board members' responses:\n\n${digest}\n\n` +
          'Synthesize one decisive recommendation. Structure it as: ' +
          '**The call** (1 sentence), **Why** (top 3 reasons), **Biggest risk**, **Do this next** (one concrete step).',
      },
    ],
    maxTokens: 1024,
  });

  return { question, advisors, chairman };
}
