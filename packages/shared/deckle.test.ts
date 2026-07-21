#!/usr/bin/env npx tsx
/**
 * Tests for the Deckle service + outline mappers.
 *
 * No network: every test injects a fake fetch. The real contract these fakes stand
 * in for was verified live against agendalive.pages.dev on 2026-07-16 —
 * publish -> {ok,slug,token,url,visibility,code}; re-publish with slug+token returns
 * the SAME slug/url/code; a wrong token returns HTTP 403 {"error":...}; questions
 * without a code on a private deck returns HTTP 403.
 *
 * Run: npx tsx packages/shared/deckle.test.ts
 */
import assert from 'node:assert/strict';
import {
  publishDeck, fetchDeckQuestions, unansweredQuestions, capBullets,
  markdownToBullets, stripMarkdown, DeckleError, DECKLE_HOSTS,
  type DeckleOutline, type DeckleQuestion,
} from './deckle.ts';
import { pitchPackToOutline, boardMeetingToOutline, splitMarkdownSections } from './deckleOutlines.ts';

let failures = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`  ok  ${name}`); }
  catch (e: any) { failures++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

/** Records calls and replays scripted responses keyed by host substring. */
function fakeFetch(handler: (url: string, init: any) => { status?: number; body: any } | Error) {
  const calls: Array<{ url: string; init: any; body: any }> = [];
  const fn = (async (url: string, init: any) => {
    const parsedBody = init?.body ? JSON.parse(init.body) : null;
    calls.push({ url, init, body: parsedBody });
    const r = handler(url, init);
    if (r instanceof Error) throw r;                       // transport failure
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body } as any;
  }) as unknown as typeof fetch;
  return Object.assign(fn, { calls });
}

// Wrapped in main(): the repo has no "type":"module", so tsx emits CJS and
// top-level await will not compile.
async function main() {
  const okPublish = { ok: true, slug: 'k2v9paz', token: 'tok24chars', url: 'https://x/d/k2v9paz', visibility: 'private', code: 'mh3k9wq2' };
  const outline = (): DeckleOutline => ({ title: 'T', slides: [{ id: 's1', title: 'A', bullets: ['b'], notes: 'n' }] });
  const HOSTS = ['https://h1.test', 'https://h2.test'];

  // ── publishDeck: request shape ──────────────────────────────────────────────
  await test('publishDeck defaults to private visibility', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS });
    assert.equal(f.calls[0].body.visibility, 'private');
  });

  await test('publishDeck forwards an explicit visibility verbatim, both ways', async () => {
    for (const v of ['public', 'private'] as const) {
      const f = fakeFetch(() => ({ body: { ...okPublish, visibility: v } }));
      const rec = await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS, visibility: v });
      assert.equal(f.calls[0].body.visibility, v);
      assert.equal(rec.visibility, v);
    }
  });

  // publishDeck must NOT infer visibility from `existing` — resolving it is the
  // caller's job. When this leaked in, an explicit 'private' silently fell back to
  // the deck's current 'public' and a deck could never be locked down again.
  await test('publishDeck does not infer visibility from the existing record', async () => {
    const f = fakeFetch(() => ({ body: { ...okPublish, visibility: 'private' } }));
    await publishDeck(outline(), {
      fetchImpl: f, hosts: HOSTS, visibility: 'private',
      existing: { slug: 'k2v9paz', token: 'tok24chars' },
    });
    assert.equal(f.calls[0].body.visibility, 'private');
  });

  await test('publishDeck posts the doc:{slides,images,embeds} shape to /api/publish', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS });
    const { url, body, init } = f.calls[0];
    assert.equal(url, 'https://h1.test/api/publish');
    assert.equal(init.method, 'POST');
    assert.deepEqual(body.doc.slides, [{ id: 's1', title: 'A', bullets: ['b'], notes: 'n' }]);
    assert.deepEqual(body.doc.images, {});
    assert.deepEqual(body.doc.embeds, {});
  });

  await test('publishDeck omits slug/token when minting a new deck', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS });
    assert.equal('slug' in f.calls[0].body, false);
    assert.equal('token' in f.calls[0].body, false);
  });

  // The acceptance criterion: regenerating must reuse the URL, not mint a new one.
  await test('publishDeck sends slug+token when updating, and returns the SAME url', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    const rec = await publishDeck(outline(), {
      fetchImpl: f, hosts: HOSTS, existing: { slug: 'k2v9paz', token: 'tok24chars' },
    });
    assert.equal(f.calls[0].body.slug, 'k2v9paz');
    assert.equal(f.calls[0].body.token, 'tok24chars');
    assert.equal(rec.url, okPublish.url);
    assert.equal(rec.code, 'mh3k9wq2');
  });

  await test('publishDeck ignores a half-populated existing record (slug without token)', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS, existing: { slug: 'k2v9paz', token: '' } as any });
    assert.equal('slug' in f.calls[0].body, false, 'slug without token would orphan the old deck');
  });

  await test('publishDeck only forwards imageId/embedUrl/embedId when set', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await publishDeck({ title: 'T', slides: [
      { id: 's1', title: 'A', bullets: [], notes: '', embedUrl: 'https://pages.example.com/x' },
    ] }, { fetchImpl: f, hosts: HOSTS });
    const slide = f.calls[0].body.doc.slides[0];
    assert.equal(slide.embedUrl, 'https://pages.example.com/x');
    assert.equal('imageId' in slide, false);
    assert.equal('embedId' in slide, false);
  });

  // ── publishDeck: failure handling ───────────────────────────────────────────
  await test('publishDeck falls back to the next host on a transport error', async () => {
    const f = fakeFetch((url) => (url.startsWith('https://h1.test') ? new Error('getaddrinfo ENOTFOUND') : { body: okPublish }));
    const rec = await publishDeck(outline(), { fetchImpl: f, hosts: HOSTS });
    assert.equal(rec.slug, 'k2v9paz');
    assert.equal(f.calls.length, 2);
    assert.ok(f.calls[1].url.startsWith('https://h2.test'));
  });

  await test('publishDeck does NOT fall back on an HTTP error — a 403 is a real answer', async () => {
    const f = fakeFetch(() => ({ status: 403, body: { error: 'This link was created by a different browser — create a new link.' } }));
    await assert.rejects(
      () => publishDeck(outline(), { fetchImpl: f, hosts: HOSTS, existing: { slug: 's', token: 'bad' } }),
      (e: any) => e instanceof DeckleError && e.status === 403 && /different browser/.test(e.message),
    );
    assert.equal(f.calls.length, 1, 'a bad token must not be retried against the fallback host');
  });

  await test('publishDeck surfaces an {error} body even on HTTP 200', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { error: 'nope' } }));
    await assert.rejects(() => publishDeck(outline(), { fetchImpl: f, hosts: HOSTS }), /nope/);
  });

  await test('publishDeck throws when every host is unreachable, naming them', async () => {
    const f = fakeFetch(() => new Error('ENOTFOUND'));
    await assert.rejects(
      () => publishDeck(outline(), { fetchImpl: f, hosts: HOSTS }),
      (e: any) => e instanceof DeckleError && /h1.test/.test(e.message) && /h2.test/.test(e.message),
    );
  });

  await test('publishDeck rejects an empty deck before hitting the network', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    await assert.rejects(() => publishDeck({ title: 'T', slides: [] }, { fetchImpl: f, hosts: HOSTS }), /no slides/);
    assert.equal(f.calls.length, 0);
  });

  await test('publishDeck rejects a payload over the 8 MB cap before hitting the network', async () => {
    const f = fakeFetch(() => ({ body: okPublish }));
    const huge = { title: 'T', slides: [{ id: 's1', title: 'A', bullets: [], notes: '', embedId: 'e1' }], embeds: { e1: 'x'.repeat(9 * 1024 * 1024) } };
    await assert.rejects(() => publishDeck(huge, { fetchImpl: f, hosts: HOSTS }), /8 MB cap/);
    assert.equal(f.calls.length, 0);
  });

  await test('publishDeck rejects a response missing slug/token/url', async () => {
    const f = fakeFetch(() => ({ body: { ok: true } }));
    await assert.rejects(() => publishDeck(outline(), { fetchImpl: f, hosts: HOSTS }), /missing slug\/token\/url/);
  });

  await test('DECKLE_HOSTS defaults to the public deployment', () => {
    assert.equal(DECKLE_HOSTS[0], 'https://agendalive.pages.dev');
  });

  // ── questions ───────────────────────────────────────────────────────────────
  await test('fetchDeckQuestions passes the access code for a private deck', async () => {
    const f = fakeFetch(() => ({ body: { questions: [] } }));
    await fetchDeckQuestions('k2v9paz', 'mh3k9wq2', { fetchImpl: f, hosts: HOSTS });
    assert.equal(f.calls[0].url, 'https://h1.test/api/room/k2v9paz/questions?code=mh3k9wq2');
  });

  await test('fetchDeckQuestions omits ?code= when there is none', async () => {
    const f = fakeFetch(() => ({ body: { questions: [] } }));
    await fetchDeckQuestions('k2v9paz', null, { fetchImpl: f, hosts: HOSTS });
    assert.equal(f.calls[0].url, 'https://h1.test/api/room/k2v9paz/questions');
  });

  await test('fetchDeckQuestions surfaces the 403 for a private deck with no code', async () => {
    const f = fakeFetch(() => ({ status: 403, body: { error: 'This deck needs its access code.' } }));
    await assert.rejects(
      () => fetchDeckQuestions('k2v9paz', null, { fetchImpl: f, hosts: HOSTS }),
      (e: any) => e.status === 403 && /access code/.test(e.message),
    );
  });

  await test('fetchDeckQuestions tolerates a malformed body', async () => {
    const f = fakeFetch(() => ({ body: {} }));
    assert.deepEqual(await fetchDeckQuestions('s', 'c', { fetchImpl: f, hosts: HOSTS }), []);
  });

  await test('unansweredQuestions keeps only questions with a null answer', () => {
    const qs: DeckleQuestion[] = [
      { id: 'a', s: 0, b: -1, text: 'unanswered', votes: 3, ts: 1, answer: null },
      { id: 'b', s: 1, b: 2, text: 'answered', votes: 1, ts: 2, answer: { text: 'yes', by: 'ai', ts: 3 } },
    ];
    assert.deepEqual(unansweredQuestions(qs).map((q) => q.id), ['a']);
  });

  // ── bullet/markdown helpers ─────────────────────────────────────────────────
  await test('capBullets enforces <=4 and returns the rest as overflow (never drops it)', () => {
    const r = capBullets(['1', '2', '3', '4', '5', '6']);
    assert.deepEqual(r.bullets, ['1', '2', '3', '4']);
    assert.deepEqual(r.overflow, ['5', '6']);
  });

  await test('capBullets drops blank bullets', () => {
    assert.deepEqual(capBullets(['a', '   ', '', 'b']).bullets, ['a', 'b']);
  });

  await test('markdownToBullets prefers real list items', () => {
    assert.deepEqual(markdownToBullets('# H\n- one\n- two\n* three\n1. four'), ['one', 'two', 'three', 'four']);
  });

  await test('markdownToBullets falls back to sentence split for prose', () => {
    assert.deepEqual(markdownToBullets('First thing. Second thing! Third?'), ['First thing.', 'Second thing!', 'Third?']);
  });

  await test('markdownToBullets handles empty/null', () => {
    assert.deepEqual(markdownToBullets(''), []);
    assert.deepEqual(markdownToBullets(null), []);
  });

  await test('stripMarkdown removes emphasis and link syntax', () => {
    assert.equal(stripMarkdown('**bold** and [link](http://x) and `code`'), 'bold and link and code');
  });

  // ── pitchPackToOutline ──────────────────────────────────────────────────────
  const project = { name: 'Acme', goal: 'G', problem: 'P', solution: 'S' };

  await test('pitchPackToOutline drops the empty 10-slide skeleton', () => {
    const pack = { deck: [
      { key: 'problem' as const, title: '', body_md: '', speaker_notes_md: '' },
      { key: 'market' as const, title: '', body_md: '', speaker_notes_md: '' },
    ] };
    // 'problem' still yields notes (project.problem), 'market' has nothing at all.
    const o = pitchPackToOutline(pack, { name: 'Acme' });
    assert.equal(o.slides.length, 0, 'a pack with no authored content and no spec fields yields no slides');
  });

  await test('pitchPackToOutline caps bullets at 4 and moves the rest into notes', () => {
    const pack = { deck: [{ key: 'problem' as const, body_md: '- a\n- b\n- c\n- d\n- e' }] };
    const o = pitchPackToOutline(pack, { name: 'Acme' });
    assert.deepEqual(o.slides[0].bullets, ['a', 'b', 'c', 'd']);
    assert.match(o.slides[0].notes, /Also worth knowing/);
    assert.match(o.slides[0].notes, /- e/);
  });

  await test('pitchPackToOutline writes the diligence layer into notes, not bullets', () => {
    const pack = {
      deck: [{ key: 'traction' as const, body_md: '- Growing' }],
      traction: { narrative_md: 'Up and to the right', metrics: [{ label: 'ARR', value: '£120k', as_of: '2026-07' }] },
      gtm_evidence: { pilot_to_paid_md: '3 of 4 pilots converted' },
    };
    const o = pitchPackToOutline(pack, project, { partner_roi: { value: '4.1x', source: 'design_partners', as_of: '2026-07-01' } });
    const s = o.slides[0];
    assert.deepEqual(s.bullets, ['Growing']);
    assert.match(s.notes, /ARR: £120k \(as of 2026-07\)/);
    assert.match(s.notes, /Design-partner ROI: 4.1x \(design_partners, 2026-07-01\)/);
    assert.match(s.notes, /3 of 4 pilots converted/);
  });

  await test('pitchPackToOutline stamps unit economics + bound cost onto business_model notes', () => {
    const pack = {
      deck: [{ key: 'business_model' as const, body_md: '- Seats' }],
      unit_economics: { pricing_model: 'per-seat', gross_margin_pct: 71, cogs_levers: [{ key: 'caching', done: true, note: 'prompt cache' }] },
    };
    const o = pitchPackToOutline(pack, project, { cost_per_mtok: { value: '$3.10', source: 'ai_usage_log' } });
    assert.match(o.slides[0].notes, /Gross margin: 71%/);
    assert.match(o.slides[0].notes, /Cost per Mtok: \$3.10 \(ai_usage_log\)/);
    assert.match(o.slides[0].notes, /caching: done — prompt cache/);
  });

  await test('pitchPackToOutline puts audience framing + weak-diligence warning on slide 1', () => {
    const pack = {
      audience: 'enterprise' as const,
      deck: [{ key: 'title_thesis' as const, body_md: '- Thesis' }],
      dd_answers: [
        { question_key: 'reliability', answer_md: 'x', status: 'pitch_ready' },
        { question_key: 'data_defensibility', answer_md: '', status: 'empty' },
      ],
    };
    const o = pitchPackToOutline(pack, project);
    assert.match(o.slides[0].notes, /design partnership/);
    assert.match(o.slides[0].notes, /Known-weak diligence areas.*data_defensibility/);
    assert.equal(/reliability/.test(o.slides[0].notes.split('Known-weak')[1] ?? ''), false, 'pitch_ready areas are not flagged weak');
  });

  await test('pitchPackToOutline falls back to a default title per slide key', () => {
    const o = pitchPackToOutline({ deck: [{ key: 'the_ask' as const, body_md: '- £2m' }] }, project);
    assert.equal(o.slides[0].title, 'The ask');
  });

  await test('pitchPackToOutline titles the deck by audience', () => {
    assert.match(pitchPackToOutline({ audience: 'vc', deck: [{ key: 'problem' as const, body_md: '- x' }] }, project).title, /Acme — Investor pitch/);
    assert.match(pitchPackToOutline({ audience: 'internal', deck: [{ key: 'problem' as const, body_md: '- x' }] }, project).title, /Internal pitch/);
  });

  await test('pitchPackToOutline is resilient to a pack with junk/missing panels', () => {
    const o = pitchPackToOutline({ deck: [{ key: 'traction' as const, body_md: '- x' }, null as any, { body_md: 'no key' } as any] }, project);
    assert.equal(o.slides.length, 1);
  });

  // ── boardMeetingToOutline ───────────────────────────────────────────────────
  const agenda = `## Deliveries since last meeting\n- Shipped X\n- Shipped Y\n\n## Portfolio status\n- Project A is stalled`;

  await test('splitMarkdownSections splits on headings and ignores the preamble', () => {
    const s = splitMarkdownSections(`intro text\n## One\nbody one\n## Two\nbody two`);
    assert.deepEqual(s.map((x) => x.heading), ['One', 'Two']);
    assert.equal(s[0].body, 'body one');
  });

  await test('splitMarkdownSections handles empty input', () => {
    assert.deepEqual(splitMarkdownSections(''), []);
  });

  await test('boardMeetingToOutline builds an agenda slide plus one slide per section', () => {
    const o = boardMeetingToOutline({ id: 'm1', title: 'Board Meeting — 2026-07-16', agenda_md: agenda });
    assert.equal(o.slides[0].id, 'agenda');
    assert.deepEqual(o.slides[0].bullets, ['Deliveries since last meeting', 'Portfolio status']);
    assert.deepEqual(o.slides.map((s) => s.id), ['agenda', 'agenda-0', 'agenda-1']);
    assert.deepEqual(o.slides[1].bullets, ['Shipped X', 'Shipped Y']);
  });

  await test('boardMeetingToOutline appends verdict + decisions when the meeting is complete', () => {
    const o = boardMeetingToOutline({
      id: 'm1', title: 'BM', agenda_md: agenda,
      report_md: '- Verdict: ship the paywall',
      actionables: [{ title: 'Ship paywall', body_md: 'do it', rationale: 'revenue now' }],
    });
    const ids = o.slides.map((s) => s.id);
    assert.ok(ids.includes('verdict'));
    assert.ok(ids.includes('decisions'));
    const decisions = o.slides.find((s) => s.id === 'decisions')!;
    assert.deepEqual(decisions.bullets, ['Ship paywall']);
    assert.match(decisions.notes, /Rationale: revenue now/);
  });

  await test('boardMeetingToOutline still yields a publishable deck with no agenda', () => {
    const o = boardMeetingToOutline({ id: 'm1', title: 'BM' });
    assert.equal(o.slides.length, 1);
    assert.equal(o.slides[0].id, 'agenda');
  });

  if (failures) { console.error(`\n${failures} test(s) failed`); process.exit(1); }
  console.log('\nall deckle tests passed');
}

main();
