// Self-host auth gate — the Node twin of apps/web/functions/_middleware.ts.
//
// On Cloudflare Pages, _middleware.ts runs before the API app and rejects
// unauthenticated /api requests. The self-host server mounts the shared Hono
// app directly, so WITHOUT this gate every API route would be reachable
// anonymously (the app's internal role checks treat "no user" as
// "not a member" and fail open for non-superuser routes). Mount this before
// routing /api/* to the shared app.
import type { Context, Next } from 'hono';

// Keep in sync with apps/web/functions/_middleware.ts PUBLIC_PATHS.
// NOTE: /api/api-tokens must NEVER be public — minting API tokens is a
// superuser-only operation enforced again inside the route handler.
const PUBLIC_PATHS = [
  '/api/auth/login', '/api/auth/check', '/api/auth/logout', '/api/auth/setup',
  '/login', '/api/auth/verify', '/api/mobile/', '/api/dashboard/today-tasks',
];

async function verifySessionToken(token: string, secret: string): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const expectedSig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expectedSigHex = Array.from(new Uint8Array(expectedSig))
    .map(b => b.toString(16).padStart(2, '0')).join('');
  if (signature !== expectedSigHex) return false;
  try {
    const data = JSON.parse(atob(payload));
    if (data.exp && data.exp < Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Hono middleware: reject unauthenticated /api requests (session cookie or API token). */
export function authGate(env: { DB: any; AUTH_SECRET: string }) {
  return async (c: Context, next: Next) => {
    const path = new URL(c.req.url).pathname;
    if (!path.startsWith('/api/')) return next(); // static/SPA — the app shows its own login
    if (PUBLIC_PATHS.some(p => path.startsWith(p))) return next();

    // Bearer token (fleet agents / scripts)
    const authHeader = c.req.header('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const tokenHash = await sha256Hex(authHeader.slice(7));
      const row = await env.DB.prepare('SELECT id, expires_at FROM api_tokens WHERE token_hash = ?')
        .bind(tokenHash).first() as { id: string; expires_at: string | null } | null;
      if (row && (!row.expires_at || new Date(row.expires_at) >= new Date())) {
        await env.DB.prepare("UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?")
          .bind(row.id).run();
        return next();
      }
    }

    // Session cookie
    const cookie = c.req.header('Cookie') || '';
    const match = cookie.match(/lp_session=([^;]+)/);
    if (match && await verifySessionToken(match[1], env.AUTH_SECRET)) return next();

    return c.json({ error: 'Unauthorized' }, 401);
  };
}
