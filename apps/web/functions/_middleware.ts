interface Env {
  AUTH_PASSWORD_HASH: string;
  AUTH_SECRET: string;
}

// NOTE: /api/api-tokens must NEVER be public — minting API tokens is a
// superuser-only operation enforced again inside the route handler.
const PUBLIC_PATHS = ['/api/auth/login', '/api/auth/check', '/api/auth/logout', '/api/auth/setup', '/login', '/api/auth/verify', '/api/mobile/', '/api/dashboard/today-tasks'];

async function verifyToken(token: string, secret: string): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payload, signature] = parts;

  // Verify HMAC
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedSig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );
  const expectedSigHex = Array.from(new Uint8Array(expectedSig))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  if (signature !== expectedSigHex) return false;

  // Check expiry
  try {
    const data = JSON.parse(atob(payload));
    if (data.exp && data.exp < Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);

  // Allow public paths
  if (PUBLIC_PATHS.some(p => url.pathname.startsWith(p))) {
    return context.next();
  }

  // Allow static assets (no extension = SPA route, let through to check cookie on HTML)
  const ext = url.pathname.split('.').pop();
  if (ext && ['js', 'css', 'svg', 'png', 'ico', 'woff', 'woff2', 'ttf'].includes(ext)) {
    return context.next();
  }

  // Check Bearer token (API tokens — used by fleet agents)
  const authHeader = context.request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ') && url.pathname.startsWith('/api/')) {
    const bearerToken = authHeader.slice(7);
    const tokenData = new TextEncoder().encode(bearerToken);
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', tokenData)))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    const db = (context.env as any).DB;
    if (db) {
      const row = await db.prepare("SELECT id, expires_at FROM api_tokens WHERE token_hash = ?").bind(tokenHash).first() as any;
      if (row && (!row.expires_at || new Date(row.expires_at) >= new Date())) {
        await db.prepare("UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?").bind(row.id).run();
        return context.next();
      }
    }
  }

  // Check auth cookie
  const cookie = context.request.headers.get('Cookie') || '';
  const match = cookie.match(/lp_session=([^;]+)/);
  const token = match?.[1];

  if (!token || !(await verifyToken(token, context.env.AUTH_SECRET))) {
    // For API requests, return 401
    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // For page requests, serve the login page
    // Redirect to /login which will be handled by the SPA
    // But we need to serve index.html with a flag
    const response = await context.next();

    // Inject a meta tag so the SPA knows to show login
    const html = await response.text();
    const injected = html.replace(
      '<div id="root"></div>',
      '<div id="root" data-auth="required"></div>'
    );
    return new Response(injected, {
      headers: {
        'Content-Type': 'text/html',
        ...Object.fromEntries(response.headers.entries()),
      },
    });
  }

  return context.next();
};
