// ─── Deckle: interactive presentations ──────────────────────────────────────
// One unauthenticated POST publishes a JSON outline as a live deck: the audience
// follows on their phones, taps a bullet for an AI explanation, and asks anchored
// questions. Contract: ~/projects/visual_timekeeper/docs/DECKLE-API.md.
//
// Lives in packages/shared (not apps/api, which is vestigial — last touched at the
// initial commit) because BOTH callers need it and neither can import the other's
// code: the Hono router runs on Cloudflare Workers, scripts/board.ts runs on node.
// Both have a global fetch, so this file stays dependency-free — do not add imports
// that assume one runtime.

// Default public Deckle deployment. Deployments with their own Deckle host pass
// it via opts.hosts on the publish call (settings-driven), which takes precedence
// over this list. Order matters: hosts are tried in order and the first host that
// answers is memoised below.
export const DECKLE_HOSTS = ['https://agendalive.pages.dev'] as const;

// Deckle rejects payloads over 8 MB (DECKLE-API.md "Total payload cap 8 MB"). We
// check before sending so an oversized embed fails with a clear local error rather
// than an opaque truncated-body error from the edge.
export const DECKLE_MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

// Investor-deck house rule (DECKLE-API.md "Patterns that work well"): one idea per
// slide, <=4 bullets. Enforced by capBullets() at the mapping layer, never inside
// publishDeck — the publisher stays a faithful wrapper so a board deck or a caller
// with a good reason can send more.
export const MAX_BULLETS_PER_SLIDE = 4;

export type DeckleVisibility = 'public' | 'private';

export interface DeckleSlide {
  id: string;
  title: string;
  bullets: string[];
  /** The in-deck AI answers audience questions from title+bullets+notes ONLY. Put
   *  the metrics, cohort math, sources and objection handling here or the AI has
   *  nothing to ground on and will decline to answer. */
  notes: string;
  imageId?: string | null;
  embedUrl?: string | null;
  embedId?: string | null;
}

export interface DeckleOutline {
  title: string;
  slides: DeckleSlide[];
  /** key -> data: URI, referenced by DeckleSlide.imageId */
  images?: Record<string, string>;
  /** key -> self-contained HTML, referenced by DeckleSlide.embedId */
  embeds?: Record<string, string>;
}

/** What we persist per deck so a later run updates the same URL. */
export interface DeckleDeckRecord {
  slug: string;
  token: string;
  code: string | null;
  url: string;
  visibility: DeckleVisibility;
  publishedAt: string;
}

/** Audience question as returned by GET /api/room/:slug/questions.
 *  `s` = slide index, `b` = bullet index (-1 when the question is slide-level). */
export interface DeckleQuestion {
  id: string;
  s: number;
  b: number;
  text: string;
  votes: number;
  ts: number;
  answer: { text: string; by: string; ts: number } | null;
}

export interface PublishOptions {
  visibility?: DeckleVisibility;
  /** Pass the stored record to overwrite that deck in place — same slug, same URL,
   *  same access code. Omit to mint a new deck. */
  existing?: Pick<DeckleDeckRecord, 'slug' | 'token'> | null;
  /** Injected in tests; defaults to the runtime's global fetch. */
  fetchImpl?: typeof fetch;
  hosts?: readonly string[];
  timeoutMs?: number;
}

export class DeckleError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'DeckleError';
  }
}

// Memoised across calls within a worker/daemon instance so we pay the dead-DNS
// lookup once, not on every publish. Reset only by a process restart, which is the
// right granularity: if the CNAME lands mid-process the next restart picks it up.
let resolvedHost: string | null = null;

/**
 * POST to `path` on the first host that answers, memoising the winner.
 *
 * Only *transport* failures (DNS, connection refused) fall through to the next
 * host. An HTTP response — including 403 — means we reached Deckle and got a real
 * answer, so we surface it rather than retrying elsewhere and turning a bad token
 * into a misleading "all hosts unreachable".
 */
async function deckleFetch(
  path: string,
  init: RequestInit,
  opts: { fetchImpl?: typeof fetch; hosts?: readonly string[]; timeoutMs?: number } = {},
): Promise<any> {
  const doFetch = opts.fetchImpl ?? fetch;
  // The memo REORDERS the candidate list, never truncates it — if it truncated, a
  // memoised host that later went down would strand every caller on "unreachable"
  // with the healthy host sitting untried.
  const hosts = opts.hosts
    ?? (resolvedHost ? [resolvedHost, ...DECKLE_HOSTS.filter((h) => h !== resolvedHost)] : DECKLE_HOSTS);
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const transportErrors: string[] = [];

  for (const host of hosts) {
    let res: Response;
    try {
      res = await doFetch(`${host}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e: any) {
      transportErrors.push(`${host}: ${e?.message || e}`);
      if (resolvedHost === host) resolvedHost = null; // memoised host went away — re-probe next call
      continue;
    }

    const body = await res.json().catch(() => null) as any;
    if (!res.ok || body?.error) {
      throw new DeckleError(body?.error || `Deckle returned HTTP ${res.status}`, res.status);
    }
    resolvedHost = host;
    return body;
  }

  throw new DeckleError(`No Deckle host reachable — ${transportErrors.join('; ')}`);
}

/**
 * Publish an outline as a live Deckle deck, or update an existing one in place.
 *
 * With `existing`, the returned slug/url/code are unchanged — that is the whole
 * point of persisting the record: regeneration must not mint a new URL and
 * invalidate a link already sent to investors.
 */
export async function publishDeck(
  outline: DeckleOutline,
  options: PublishOptions = {},
): Promise<DeckleDeckRecord> {
  const visibility: DeckleVisibility = options.visibility ?? 'private';

  if (!outline.slides?.length) throw new DeckleError('Cannot publish a deck with no slides');

  const payload: Record<string, unknown> = {
    title: outline.title,
    visibility,
    doc: {
      slides: outline.slides.map((s) => ({
        id: s.id,
        title: s.title,
        bullets: s.bullets ?? [],
        notes: s.notes ?? '',
        ...(s.imageId ? { imageId: s.imageId } : {}),
        ...(s.embedUrl ? { embedUrl: s.embedUrl } : {}),
        ...(s.embedId ? { embedId: s.embedId } : {}),
      })),
      images: outline.images ?? {},
      embeds: outline.embeds ?? {},
    },
  };
  // slug+token together are the update credential; sending one without the other
  // makes Deckle mint a new deck, silently orphaning the old URL.
  if (options.existing?.slug && options.existing?.token) {
    payload.slug = options.existing.slug;
    payload.token = options.existing.token;
  }

  const body = JSON.stringify(payload);
  const size = new TextEncoder().encode(body).length;
  if (size > DECKLE_MAX_PAYLOAD_BYTES) {
    throw new DeckleError(
      `Deck payload is ${(size / 1024 / 1024).toFixed(1)} MB, over Deckle's 8 MB cap — shrink or drop an embed/image`,
    );
  }

  const res = await deckleFetch('/api/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  }, options);

  if (!res?.slug || !res?.token || !res?.url) {
    throw new DeckleError('Deckle publish response missing slug/token/url');
  }

  return {
    slug: res.slug,
    token: res.token,
    url: res.url,
    code: res.code ?? null,
    visibility: (res.visibility as DeckleVisibility) ?? visibility,
    publishedAt: new Date().toISOString(),
  };
}

/** Audience questions for a deck. `code` is required for private decks (403 without). */
export async function fetchDeckQuestions(
  slug: string,
  code: string | null | undefined,
  opts: { fetchImpl?: typeof fetch; hosts?: readonly string[]; timeoutMs?: number } = {},
): Promise<DeckleQuestion[]> {
  const qs = code ? `?code=${encodeURIComponent(code)}` : '';
  const body = await deckleFetch(`/api/room/${encodeURIComponent(slug)}/questions${qs}`, { method: 'GET' }, opts);
  return Array.isArray(body?.questions) ? body.questions : [];
}

/** A question is unanswered until someone (or the in-deck AI) attaches an answer. */
export function unansweredQuestions(questions: DeckleQuestion[]): DeckleQuestion[] {
  return questions.filter((q) => !q.answer);
}

/** Enforce the one-idea-per-slide rule. Overflow is folded into notes rather than
 *  dropped — the in-deck AI answers from notes, so a bullet that moves there is
 *  still reachable by anyone who asks, instead of vanishing from the deck. */
export function capBullets(
  bullets: string[],
  max = MAX_BULLETS_PER_SLIDE,
): { bullets: string[]; overflow: string[] } {
  const clean = bullets.map((b) => b.trim()).filter(Boolean);
  return { bullets: clean.slice(0, max), overflow: clean.slice(max) };
}

/** Split markdown prose into bullets: real list items if present, else sentences. */
export function markdownToBullets(md: string | null | undefined): string[] {
  if (!md) return [];
  const lines = md.split('\n').map((l) => l.trim()).filter(Boolean);
  const listItems = lines
    .filter((l) => /^[-*+]\s+/.test(l) || /^\d+[.)]\s+/.test(l))
    .map((l) => l.replace(/^[-*+]\s+/, '').replace(/^\d+[.)]\s+/, '').trim())
    .filter(Boolean);
  if (listItems.length) return listItems;
  return lines
    .filter((l) => !l.startsWith('#'))
    .join(' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Strip markdown emphasis/links so bullets read as plain text on a slide. */
export function stripMarkdown(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
}
