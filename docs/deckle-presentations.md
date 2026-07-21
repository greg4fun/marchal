# Deckle — interactive presentations for marshal agents

Deckle (your configured Deckle host — default: `agendalive.pages.dev`) turns a JSON
outline into a **live interactive presentation**: audience members open one link on their phones,
follow the presenter in real time, tap any bullet for an AI explanation grounded in the speaker
notes, ask anchored questions, and download an AI summary afterwards. Decks can be public or
private (access-code gate), and slides can embed self-contained HTML pages (flows, maps, demos —
including pages hosted on any pages host) that stay interactive.

**Any agent can generate a deck with one HTTP POST — no auth needed to create.**
Full contract with slide schema and patterns: `docs/DECKLE-API.md` in the Deckle project.

Quick shape:

```
POST https://<your-deckle-host>/api/publish
{ "title": "...", "visibility": "private",
  "doc": { "slides": [ { "id":"s1", "title":"...", "bullets":["..."], "notes":"facts/sources here — powers the in-deck AI" } ],
            "images": {}, "embeds": {} } }
→ { url, slug, token, code }   // keep slug+token to update the same URL later
```

## How it is wired into marshal (migration 0084)

Built and verified end-to-end on 2026-07-16.

- **Service** — `packages/shared/deckle.ts`: `publishDeck(outline, {visibility, existing})`,
  `fetchDeckQuestions(slug, code)`, `unansweredQuestions()`, plus bullet/markdown helpers.
  Lives in `packages/shared` (not `apps/api`, which is vestigial) because the Workers router
  and the node board daemon both call it. Mappers in `packages/shared/deckleOutlines.ts`.
  Tests: `npx tsx packages/shared/deckle.test.ts`.
- **Persistence** — `deckle_decks` keyed `(project_id, kind, ref_id)` holds
  `{slug, token, code, url, visibility, published_at}`; `deckle_deck_questions` holds the
  pulled Q&A. Passing the stored `slug`+`token` back to `/api/publish` is what makes
  regeneration reuse the same URL and access code.
- **Endpoints** — `POST /pitch-packs/:id/deckle` (publish/regenerate),
  `GET /projects/:id/deckle-decks`, `GET|POST /deckle-decks/:id/questions[/refresh]`,
  `POST|GET /board/meetings/:id/deckle`,
  `POST /board/meetings/:id/deckle/questions/refresh?relay=1`.
- **UI** — `ProjectDeckCard` on the project page: deck link, access code, Regenerate deck,
  Pull questions, and the question list.
- **Board loop** — `board.ts` publishes a deck when a meeting completes and posts the link +
  code to chairman chat; `relay=1` hands each unanswered question back exactly once.

The deck `token` never reaches a browser — the API strips it and regenerates server-side.

> **Host resolution**: your configured Deckle host is tried first; `agendalive.pages.dev` (the
> default) stays in the list as a transport fallback.

## Investor / Pitch mode fit

When Investor mode produces a pitch pack, it can additionally emit a Deckle deck:
1. Map the pitch narrative to slides (one idea per slide, ≤4 bullets).
2. Put the diligence layer (metrics, cohort math, sources, objection handling) in each slide's
   `notes` — investors tapping "Explain this" get grounded answers from exactly that material.
3. Render any market map / product flow as a self-contained HTML/SVG page and attach it via
   `embeds` (inline) or `embedUrl` (hosted on any pages host) — it stays interactive in the deck.
4. Return `url` (+ `code` if private) in the pitch pack; keep `slug`/`token` in the project record
   so a later run can update the same deck.
5. After a session, `GET /api/room/:slug/questions` pulls what investors actually asked — useful
   signal for the next iteration.
