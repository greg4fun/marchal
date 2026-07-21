# Launch demo — "marshal delivers three projects at once"

The story: one command centre, three projects, three agents building
simultaneously, one board verdict. ~90 seconds of footage.

## Setup (once, ~10 min, on the demo machine)

```sh
# 1. Boot marshal fresh (or reuse your instance)
npx agent-marshal                     # create admin on first boot

# 2. Mint a token: Settings → API Tokens → Generate

# 3. Create the demo portfolio (3 tiny repos + staged build prompts)
MARSHAL_URL=http://localhost:8787 MARSHAL_TOKEN=<token> \
  npx tsx scripts/demo-workspace.ts

# 4. Start the execution plane on this machine (two terminals or tmux)
MARSHAL_URL=http://localhost:8787 MARSHAL_TOKEN=<token> npx tsx scripts/agent.ts
MARSHAL_URL=http://localhost:8787 npx tsx scripts/terminal-server.ts
```

The three demo projects are deliberately small enough for an agent to finish
each in a couple of minutes: a world-clock page (Sundial 🕰️), a name-generator
CLI (Portmanteau 🎲), and a CSV summarizer (Ledgerline 📊).

## The recording (screen-record, then trim + gifski, keep < 5 MB)

1. **Dashboard** — three project cards visible. (2s)
2. **Fire the fleet**: `npx tsx scripts/demo-workspace.ts --run` in a corner
   terminal — all three prompts enqueue. (3s)
3. **/terminals** — add the three sessions; three agents typing at once.
   Linger here; this is the money shot. (15–20s)
4. **One project → Terminal tab → "Show page"** — Sundial's clock page live
   in the split preview. (8s)
5. **Create snapshot** button → **Git Tree tab** — the commit appears. (8s)
6. **Board**: `npx agent-marshal council "Which of my three demo projects
   should I ship first?"` — advisors answer, Chairman synthesizes. Works
   with zero keys (mock) — for the GIF, Ollama or Claude reads better. (15s)
7. Close on the dashboard, three cards now showing fresh activity. (3s)

A second, 10-second GIF of just step 6 (the council) is the README's
secondary demo — it's the zero-setup hook.

## Cleanup between takes

```sh
rm -rf ~/marshal-demo && sqlite3 marshal.db "DELETE FROM projects WHERE slug LIKE 'demo-%'"
```
(or just delete the three projects in the UI — repos re-scaffold on the next
script run.)
