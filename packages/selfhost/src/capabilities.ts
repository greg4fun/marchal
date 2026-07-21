// System capabilities probe (self-host only). The UI uses this to gate
// features on what's actually installed — a fresh Docker container has no
// tmux or agent CLIs, so instead of dead buttons the UI can show setup cards.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export interface Capabilities {
  tmux: boolean;
  claude: boolean;
  codex: boolean;
  gemini: boolean;
  agy: boolean;
  ollama: boolean;
  docker: boolean;
  /** True when marshal itself runs inside a container (terminals live on host machines). */
  inContainer: boolean;
}

function onPath(bin: string): boolean {
  try {
    execFileSync('which', [bin], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

let cached: Capabilities | null = null;
let cachedAt = 0;
const TTL_MS = 30_000; // cheap, but no need to shell out on every poll

export function probeCapabilities(): Capabilities {
  const now = Date.now();
  if (cached && now - cachedAt < TTL_MS) return cached;
  cached = {
    tmux: onPath('tmux'),
    claude: onPath('claude'),
    codex: onPath('codex'),
    gemini: onPath('gemini'),
    agy: onPath('agy'),
    ollama: onPath('ollama'),
    docker: onPath('docker'),
    inContainer: existsSync('/.dockerenv') || existsSync('/run/.containerenv'),
  };
  cachedAt = now;
  return cached;
}
