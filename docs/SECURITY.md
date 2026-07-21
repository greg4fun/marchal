# marshal — Execution Security Model

marshal's fleet runs AI coding CLIs **autonomously** against real checkouts. That
power is the product; unsafe defaults are the liability. This document describes
the safe-by-default posture (the report's recommendation #6: *"make security a
feature, not an afterthought"*).

## Principles

1. **No auto-approve out of the box.** `--dangerously-skip-permissions` (Claude),
   `--full-auto` (Codex), and `--yolo` (Gemini) are **never emitted by default** —
   even if a project sets `skip_permissions`. They are *withheld* and a warning is
   logged.
2. **Dangerous flags require a real sandbox or an explicit override.** They are
   permitted only when:
   - the agent runs in a **container** (`MARSHAL_SANDBOX=container`), or
   - the operator explicitly sets **`MARSHAL_ALLOW_DANGEROUS=1`**.
   A git worktree limits blast radius but shares the host filesystem/home, so it
   does **not** by itself authorize auto-approve.
3. **Path containment.** Execution and worktree paths are validated to resolve
   *inside* their project (`assertWithin`), blocking the documented `rm -rf ~/`
   class of escape where a stray path expands to the home directory.
4. **Append-only audit trail.** Every dispatch is recorded locally to
   `~/.marshal/audit.log` (mode `0600`), independent of the cloud API — command,
   provider, project, machine, isolation level, and whether dangerous flags were
   applied.

## Configuration

| Env var | Default | Effect |
|---|---|---|
| `MARSHAL_SANDBOX` | `worktree` | `none` \| `worktree` \| `container` isolation level |
| `MARSHAL_ALLOW_DANGEROUS` | _unset_ | `1`/`true` permits auto-approve flags without a container |
| `MARSHAL_AUDIT_DIR` | `~/.marshal` | Audit log directory |
| `MARSHAL_CLAUDE_BIN` / `MARSHAL_CODEX_BIN` / `MARSHAL_GEMINI_BIN` | platform defaults | CLI paths |

## Decision matrix (implemented in `scripts/lib/security.ts`)

| Provider | Default (worktree/none) | Container or `ALLOW_DANGEROUS=1` |
|---|---|---|
| Claude | `claude [--model …]` | `claude --dangerously-skip-permissions [--model …]` |
| Codex | `codex exec` | `codex --full-auto` |
| Gemini | `gemini` | `gemini --yolo` |
| Custom `cli_command` | dangerous flags **stripped** | passed through unchanged |

The policy is pure and unit-tested (`scripts/lib/security.test.ts`,
`npx tsx scripts/lib/security.test.ts`) so these guarantees are verifiable
without the live fleet.

## Status / remaining work

- ✅ Fleet agent (`scripts/agent.ts`) — dispatch routed through the policy; audit log wired.
- ✅ Terminal server (`scripts/terminal-server.ts`) second executor — `--dangerously-skip-permissions`
  now gated through `dangerousAllowed()` (legacy default was always-on).
- ✅ Container runner — `wrapInContainer()` / `applyIsolation()` implemented and unit-tested:
  `MARSHAL_SANDBOX=container` runs the agent in Docker with only the project mounted at
  `/workspace` and no network by default.
- ✅ Board (`scripts/board.ts`) advisory agents — all auto-approve flag sites (Chairman launch,
  print-mode claude/codex, `PROVIDER_AUTO_FLAGS`) now gated through `dangerousAllowed()`.
  Note: board agents run in non-interactive print mode; if a provider hangs on a permission
  prompt under standard perms, run it in a container rather than re-enabling auto-approve.
- ⏳ Wire `applyIsolation()` into the fleet dispatch so `MARSHAL_SANDBOX=container` wraps the
  launched command end-to-end (the runner exists; the dispatch still execs in the worktree).
  Making container isolation the *enforced* default requires live-fleet testing.
