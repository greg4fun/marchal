interface Env {
  AUTH_PASSWORD_HASH: string;
  AUTH_SECRET: string;
  DB: D1Database;
}

// First-boot setup: claim the seeded superuser (password_hash NULL) by setting
// a real per-user PBKDF2 password. Only available while no user has a password
// AND no legacy AUTH_PASSWORD_HASH is configured.

const PBKDF2_ITERATIONS = 100000; // Workers caps PBKDF2 at 100k iterations

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

// Produces the exact format login.ts's verifyPbkdf2 expects: pbkdf2$<iter>$<saltB64>$<hashB64>
async function hashPbkdf2(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, keyMaterial, 256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(new Uint8Array(bits))}`;
}

async function createToken(secret: string, claims: Record<string, unknown>): Promise<string> {
  const payload = btoa(JSON.stringify({
    iat: Date.now(),
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 days
    ...claims,
  }));
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const sigHex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return `${payload}.${sigHex}`;
}

function isSecureRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === 'https:') return true;
  } catch { /* fall through */ }
  return request.headers.get('x-forwarded-proto') === 'https';
}

async function needsSetup(env: Env): Promise<boolean> {
  if (env.AUTH_PASSWORD_HASH) return false;
  if (!env.DB) return false; // no DB => nothing to set up against
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL'
  ).first() as { n: number } | null;
  return !row || Number(row.n) === 0;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  return new Response(JSON.stringify({ needs_setup: await needsSetup(context.env) }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const body = await context.request.json().catch(() => ({})) as { email?: string; name?: string; password?: string };
  const password = body.password;
  const email = body.email?.trim().toLowerCase() || null;
  const name = body.name?.trim() || null;

  if (!password || password.length < 8) {
    return new Response(JSON.stringify({ error: 'Password must be at least 8 characters' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (email && !email.includes('@')) {
    return new Response(JSON.stringify({ error: 'Invalid email address' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!(await needsSetup(context.env))) {
    return new Response(JSON.stringify({ error: 'Setup already completed' }), {
      status: 403, headers: { 'Content-Type': 'application/json' },
    });
  }

  const db = context.env.DB;
  const passwordHash = await hashPbkdf2(password);

  // Race-safe one-shot: claim the seeded superuser row (hash still NULL) in a
  // single UPDATE; if another request got there first, no row changes.
  let changed = 0;
  try {
    const result = await db.prepare(
      "UPDATE users SET email = COALESCE(?, email), name = COALESCE(?, name), password_hash = ?, updated_at = datetime('now') " +
      "WHERE id = (SELECT id FROM users WHERE role = 'superuser' AND password_hash IS NULL ORDER BY created_at ASC LIMIT 1)"
    ).bind(email, name, passwordHash).run();
    changed = Number(result?.meta?.changes ?? 0);
  } catch {
    return new Response(JSON.stringify({ error: 'Email already in use' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (changed !== 1) {
    return new Response(JSON.stringify({ error: 'Setup already completed' }), {
      status: 403, headers: { 'Content-Type': 'application/json' },
    });
  }

  const user = await db.prepare(
    'SELECT id, email, name, role FROM users WHERE password_hash = ? LIMIT 1'
  ).bind(passwordHash).first() as any;

  if (!user) {
    return new Response(JSON.stringify({ error: 'Setup failed' }), {
      status: 500, headers: { 'Content-Type': 'application/json' },
    });
  }

  await db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(user.id).run();

  const token = await createToken(context.env.AUTH_SECRET, { uid: user.id, email: user.email, role: user.role });
  const secure = isSecureRequest(context.request);

  return new Response(JSON.stringify({
    success: true,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': `lp_session=${token}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=${30 * 24 * 60 * 60}`,
    },
  });
};
