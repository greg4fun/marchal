# Fleet — connect your machines

marshal's control plane (the web UI + API) is separate from the **execution
plane**: the machines that actually run your coding agents in tmux. Connect
one machine or ten — each runs a small daemon that registers itself, sends
heartbeats, and polls for work.

```
┌────────────────────┐        ┌─────────────────────────────┐
│  marshal (UI+API)  │◀──────▶│  your laptop / studio / VM  │
│  localhost:8787    │  HTTP  │  scripts/agent.ts (fleet)   │
└────────────────────┘        │  scripts/terminal-server.ts │
                              │  tmux · claude · codex · …  │
                              └─────────────────────────────┘
```

## Prerequisites (on each machine you connect)

- **Node 24+** and a clone of this repo
- **tmux** (`brew install tmux` / `apt install tmux`)
- The agent CLIs you want that machine to run: [Claude Code](https://claude.com/claude-code)
  (`claude`), OpenAI Codex CLI (`codex`), Gemini CLI (`gemini`) or Antigravity (`agy`) —
  any subset is fine; marshal only dispatches to what's installed.

## 1. Mint an API token

In the marshal web UI: **Settings → API Tokens → Generate**. Copy the token —
it is shown once.

## 2. Start the fleet agent

```bash
cd /path/to/marshal            # your clone, on the machine you're connecting
MARSHAL_URL=http://<marshal-host>:8787 \
MARSHAL_TOKEN=<your token> \
MACHINE_TAGS=dev,claude-code \
npx tsx scripts/agent.ts
```

The machine appears in **Settings → Machines** within a few seconds. Keep it
running in tmux for always-on machines:

```bash
tmux new -s marshal-fleet -d 'MARSHAL_URL=... MARSHAL_TOKEN=... npx tsx scripts/agent.ts'
```

The agent:
- executes queued prompts in per-project tmux sessions (sandboxed per
  `MARSHAL_SANDBOX`: `worktree` by default; auto-approve flags are withheld
  unless containerised or you set `MARSHAL_ALLOW_DANGEROUS=1`)
- pushes terminal snapshots so the web UI can watch sessions live
- answers "Create snapshot" (jj or git commit-all + push) and Git Tree
  requests from the project page

## 3. (Optional) Start the terminal server

For live interactive terminals and browser VS Code in the web UI:

```bash
cd /path/to/marshal
MARSHAL_URL=http://<marshal-host>:8787 npx tsx scripts/terminal-server.ts
```

Security model: privileged endpoints (spawning shells, writing files) only
accept requests from allowed browser Origins (your marshal URL + localhost
dev origins, extendable with `TERMINAL_ALLOWED_ORIGINS`) or callers
presenting `TERMINAL_SHARED_SECRET`. Everything else gets a 403.

Point the web UI at it: **Settings → Terminal server URL** (e.g.
`ws://that-machine.local:3000`).

## 4. (Optional) Per-project Docker isolation

Run a project's terminals + agents inside a per-project container: build the
box image once per machine, then flip the project's **Isolate** toggle in its
settings drawer.

```bash
docker build -t marshal-agent-docker:latest \
  --build-arg HOST_UID=$(id -u) --build-arg HOST_GID=$(id -g) \
  -f docker/marshal-agent-docker.Dockerfile .
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| Machine never appears | Check `MARSHAL_URL` is reachable from that machine (`curl $MARSHAL_URL/api/auth/check`) and the token is valid |
| Terminal tab shows "connect a machine" | The terminal server isn't running, or its URL isn't set in Settings |
| 403 from the terminal server | Add your browsing origin to `TERMINAL_ALLOWED_ORIGINS`, or set `TERMINAL_SHARED_SECRET` for scripts |
| Agent runs but prompts never execute | The project may be assigned to a different machine — check the project's machine setting |
| `LAUNCHPAD_URL is deprecated` warning | Rename the env var to `MARSHAL_URL` (the old name still works) |
