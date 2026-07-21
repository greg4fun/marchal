# marshal — <90s demo script + GIF recipe

The launch demo shows the core loop end-to-end. Keep it under 90 seconds.

## Script (time each beat)

| Time | Beat | On screen |
|---|---|---|
| 0:00–0:08 | **Hook** | Terminal: `npx marshal` → browser opens to the dashboard. VO: "Mission control for your AI-generated projects." |
| 0:08–0:25 | **Capture → plan** | Paste an idea. AI generates a phased plan + implementation prompts. |
| 0:25–0:40 | **DAG** | Show the prompts split into a dependency DAG; approve. |
| 0:40–0:60 | **Fleet builds** | Dispatch to a local agent; it runs in a **sandboxed worktree** (call out: no YOLO mode). |
| 0:60–0:75 | **Diff review** | The committed diff appears; skim it. |
| 0:75–0:88 | **Board of Directors** | `npx marshal council "ship it or keep iterating?"` → advisors + Chairman synthesis. |
| 0:88–0:90 | **CTA** | "Self-hostable, open-source, sandbox-by-default. github.com/…/marshal" |

## GIF capture recipe (for the README hero GIFs)

- **Tool:** [`vhs`](https://github.com/charmbracelet/vhs) (scriptable) or `asciinema` + `agg` for terminal; macOS screen-record + `gifski` for the UI.
- **Dimensions:** 1200×750 for the UI loop; 900×600 for the council terminal.
- **Frame rate:** 12–15 fps. **Budget:** keep each GIF < 5 MB (README load time).
- Two GIFs: (1) DAG → fleet → diff loop; (2) the `marshal council` run.

Drop the rendered GIFs at the placeholders in `README.md`.
