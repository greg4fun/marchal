# Release checklist — v0.1.0 public launch

Ordered; everything up to "Publish" is reversible.

- [ ] Feature-parity rebase merged + CI green (tests, web build, docker, pack smoke)

## 0. Credentials hygiene (do first)
- [ ] **Rotate the fleet API token** that was in the old FLEET.md
      (Settings → API Tokens: delete old, mint new for your own fleet).

## 1. npm
- [ ] `npm login`
- [ ] `npm publish` from the repo root (prepack builds the SPA into the
      tarball; the name `agent-marshal` was verified available).
- [ ] Smoke it from anywhere: `npx agent-marshal@latest` → UI boots,
      first-boot screen appears.

## 2. Public GitHub repo (fresh history)
The current repo's history contains pre-scrub files (internal prompt docs, a
live token in old FLEET.md revisions). Publish from an orphan commit:

```sh
git checkout marshal-open-core
git checkout --orphan public-main
git add -A
git commit -m "marshal 0.1.0 — initial open-source release"
git remote add public git@github.com:<you>/marshal.git
git push public public-main:main
git tag v0.1.0 && git push public v0.1.0
```
Keep this repo (full history) private as the archive.

- [ ] Repo description: "Self-hosted mission control for AI coding agents —
      plan with a DAG, dispatch a fleet running Claude Code / Codex / Gemini
      in tmux, review diffs, convene a Board of Directors. Node + SQLite."
- [ ] Topics: `ai-agents claude-code codex gemini self-hosted tmux
      agent-orchestration mcp sqlite developer-tools`
- [ ] If the repo path differs from `gregstencel/marshal`, sweep the URL:
      `grep -rn "gregstencel/marshal" --include="*.{md,json,mjs,tsx}" .`
- [ ] Social preview: 1280×640 export of docs/site hero.
- [ ] Enable Discussions; pin "Roadmap" + "Install troubleshooting" threads.

## 3. Demo assets (block launch on the GIF)
- [ ] Record per docs/launch/demo-plan.md → `docs/media/demo-loop.gif`
      (+ optional `docs/media/council.gif`), un-comment the README image line.

## 4. Announce
- [ ] Show HN: "Show HN: Marshal – self-hosted mission control for Claude
      Code/Codex/Gemini fleets". First comment: origin story (drowning in
      AI-built repos), the sandbox-by-default stance, what's honestly rough.
      Tue–Thu, ~14:00–15:00 UTC.
- [ ] r/selfhosted (docker-compose angle) · r/LocalLLaMA (zero-key Ollama
      council angle) · X thread (hook GIF → council clip → repo link).
- [ ] Day-of: watch Issues; install friction is the likely failure class.
