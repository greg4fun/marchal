/**
 * Pure helpers for Board of Agents response post-processing: ANSI stripping,
 * error-banner detection, and interactive pane-scrape extraction.
 *
 * Extracted from scripts/board.ts so the response-validity logic is
 * unit-testable (scripts/lib/board-output.test.ts) — the 2026-07-02 incident
 * class (quota banners consolidated as "completed" analyses, TUI chrome
 * padding an error into a "valid" response) lives entirely in these functions.
 */

// Strip ANSI escape codes
export function stripAnsi(text: string): string {
  return text.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

// Detect error responses that should be marked as failed.
// Scan the first AND last 20 lines (not the body, to avoid false positives on
// AI response content): CLI banners/usage errors appear at the head, but
// quota/rate-limit/auth banners in an interactive pane scrape appear at the
// END (agy quota incident 2026-07-02: "Individual quota reached … Resets in
// 120h" was saved as a *completed* response because only the head was scanned
// and no quota pattern existed).
export function isErrorResponse(content: string): boolean {
  const lines = content.split('\n');
  const scanZone = [...lines.slice(0, 20), ...lines.slice(-20)].join('\n');
  const errorPatterns = [
    /There's an issue with the selected model/i,
    /^error:/im,
    /^Unknown arguments:/im,
    /unexpected argument/i,
    /Usage:.*\[OPTIONS\]/i,
    /command not found/i,
    /No such file or directory/i,
    /quota (reached|exceeded)/i,
    /Please upgrade your subscription/i,
    /rate.?limit/i,
    /RESOURCE_EXHAUSTED/i,
    /Resets in \d+h/i,
    /Error authenticating/i,
  ];
  return errorPatterns.some(p => p.test(scanZone));
}

// TUI chrome detector: box-drawing borders, bare '>' input prompts, the agy
// "? for shortcuts … <model>" footer. Blank lines are NOT chrome — they're
// paragraph structure.
export function isTuiChrome(line: string): boolean {
  const t = line.trim();
  if (t === '') return false;
  if (/^[─│╭╮╰╯┌┐└┘┏┓┗┛━┃═║>\s]+$/.test(line)) return true;
  if (t.startsWith('? for shortcuts')) return true;
  return false;
}

// Extract the agent's response from an interactive tmux pane scrape.
export function extractResponse(paneOutput: string): string {
  const cleaned = stripAnsi(paneOutput);
  const lines = cleaned.split('\n');

  let responseStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('## Instructions') || lines[i].includes('## Query from CEO')) {
      responseStart = i + 1;
    }
  }

  let responseEnd = lines.length;
  for (let i = lines.length - 1; i > responseStart; i--) {
    const line = lines[i].trim();
    if (line === '' ||
        line.match(/^[❯$%]\s*$/) ||
        line.includes('claude>') ||
        line.includes('bypass permissions') ||
        line.match(/^\d+\s*tokens/) ||
        line.match(/^>\s*$/)) {
      responseEnd = i;
    } else {
      break;
    }
  }

  // Drop TUI chrome lines (see isTuiChrome) BEFORE the validity check, so
  // chrome alone can never constitute a "valid" >50-char response (2026-07-02
  // agy quota incident: input-box borders + footer padded an error banner
  // into a "completed" analysis). Blank lines are kept — they're paragraph
  // structure, not chrome.
  const response = lines.slice(responseStart, responseEnd)
    .filter(l => !isTuiChrome(l))
    .join('\n').trim();
  if (response.length < 50) {
    return '[Agent response could not be extracted — the agent may not have produced output in time]';
  }
  return response;
}
