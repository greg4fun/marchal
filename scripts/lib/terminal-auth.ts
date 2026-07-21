// Pure helpers for the terminal server's origin-allowlist / shared-secret auth.
// Kept free of process.env and network types so they can be unit-tested
// (see terminal-auth.test.ts), mirroring the security.ts / isolation.ts pattern.
import { timingSafeEqual } from 'crypto';

/** Normalize an Origin-ish string to scheme://host[:port] with no trailing slash. */
export function normalizeOrigin(o: string): string {
  const s = (o || '').trim();
  if (!s) return '';
  try { return new URL(s).origin; } catch { return s.replace(/\/+$/, ''); }
}

/** Build the allowed-origin set from raw candidates (env CSV entries, app URL, defaults). */
export function buildAllowedOrigins(candidates: string[]): Set<string> {
  return new Set(candidates.map(normalizeOrigin).filter(Boolean));
}

/** True iff the presented Origin header is in the allowlist. */
export function isOriginAllowed(origin: string | undefined | null, allowed: Set<string>): boolean {
  if (!origin) return false;
  return allowed.has(normalizeOrigin(origin));
}

/** Constant-time comparison of a presented secret against the configured one. */
export function secretMatches(provided: string, expected: string): boolean {
  if (!expected || !provided) return false;
  try {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}
