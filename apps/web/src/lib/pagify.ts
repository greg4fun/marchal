// "Pagify" — sends a prompt into an active terminal session asking the LLM to
// turn its most recent output into a self-contained HTML page saved locally.
// If you run your own pastebin/pages service, customize the prompt to publish
// there (e.g. append "then publish it with: <your-cli> publish <file>").
//
// This prompt is intentionally a single editable constant so the wording can
// change in one place without touching button code in three terminal
// components.

export const PAGIFY_PROMPT = [
  'Take everything you just output above (your most recent assistant turn) and',
  'turn it into a single self-contained HTML page — inline CSS, inline JS, no',
  'external dependencies, under 2 MB. Pick a clean readable layout that fits',
  'the content (tables for tabular data, headings + prose for narrative, code',
  'blocks for code). Save it to /tmp/pagify-$(date +%s).html, open it with the',
  'default browser if possible (e.g. `open` / `xdg-open`), and reply with the',
  'file path.',
].join(' ');

// Inject the pagify prompt into an open terminal WebSocket. Matches the
// "type as text, hit Enter ~200ms later" pattern other terminal callers use
// — bracketed-paste-aware CLIs (claude, codex, gemini) need the gap so the
// submit isn't swallowed into the same paste.
export function sendPagifyToWebSocket(ws: WebSocket | null | undefined): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify({ type: 'input', data: PAGIFY_PROMPT }));
  setTimeout(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data: '\r' }));
    }
  }, 200);
  return true;
}
