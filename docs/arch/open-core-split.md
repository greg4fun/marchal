# marshal — Open-Core Boundary

marshal is **open core**: the full single-machine product is open-source and
self-hostable under Apache-2.0; a commercial cloud layer adds hosted multi-machine
coordination and team governance. The boundary is drawn so the open product is
genuinely useful standalone — not a crippled teaser.

## Open source (Apache-2.0)

Everything needed to run marshal for yourself on your own machine:

| Module | Path | What it is |
|---|---|---|
| Command Centre API | `apps/web/functions/api/` | The prompt→DAG→execution control-plane API (Hono) |
| Web UI | `apps/web/src/` | The React SPA |
| Fleet agent | `scripts/agent.ts` | Autonomous prompt→code→git daemon (sandbox-by-default) |
| Board of Directors | `packages/council/` | One-command provider-agnostic strategic council |
| Self-host runtime | `packages/selfhost/` | Node + SQLite/KV adapters (no Cloudflare) |
| Security policy | `scripts/lib/security.ts` | Sandbox/flag-gating/audit policy |
| Schema | `migrations/` | The full database schema |
| Mobile app | `apps/mobile/` | Expo capture/review client |
| Browser extension | `packages/browser-extension/` | Tab/history capture |

## Commercial (proprietary cloud layer — not in this repo)

The hosted control plane and the things that only make sense across machines/people:

- **Hosted cloud control plane** — managed multi-machine sync (the cloud D1/KV today).
- **Team / org governance** — multi-user RBAC dashboards, SSO, org-wide audit, approval gates.
- **Hosted spend analytics** — cross-project/cross-user cost rollups and budgets.
- **Fleet-at-scale coordination** — managed queue, cross-machine locks, presence.

Self-hosters get single-machine (and DIY multi-machine) for free; teams that don't
want to operate the control plane buy the hosted layer. This mirrors Cline's
open-core + Teams model.

## Licensing note

Start **permissive (Apache-2.0)** for maximum reach and HN/community goodwill. If a
cloud competitor later clones the hosted product, the standard escalation is
**AGPL-for-core + commercial license** — recorded as a future decision, not adopted
now (permissive maximizes virality, which is the current priority). See the report's
open-core recommendation.

## Status

- ✅ Open-core boundary defined (this doc) + Apache-2.0 `LICENSE`.
- ✅ Open modules build/run standalone (self-host runtime proven: Node + SQLite, no Cloudflare).
- ✅ MCP server (`packages/mcp/`) exposing the command centre + council — built and stdio-tested.
- ⏳ Physical package restructure (moving proprietary concerns out behind a hard interface) — staged follow-up.
