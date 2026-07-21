interface Env {
  AUTH_PASSWORD_HASH: string;
  AUTH_SECRET: string;
  DB: D1Database;
}

// Legacy single-password hash (superuser fallback)
async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// PBKDF2 verification for per-user passwords: pbkdf2$<iter>$<saltB64>$<hashB64>
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function verifyPbkdf2(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = parseInt(parts[1], 10);
  const salt = b64ToBytes(parts[2]);
  const expected = parts[3];
  const keyMaterial = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, 256
  );
  const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
  // constant-time-ish compare
  if (hashB64.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < hashB64.length; i++) diff |= hashB64.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function isSecureRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === 'https:') return true;
  } catch { /* fall through */ }
  return request.headers.get('x-forwarded-proto') === 'https';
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

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const body = await context.request.json().catch(() => ({})) as { email?: string; password?: string };
  const password = body.password;
  const email = body.email?.trim().toLowerCase();

  if (!password) {
    return new Response(JSON.stringify({ error: 'Password required' }), {
      status: 400, headers: { 'Content-Type': 'application/json' },
    });
  }

  const db = context.env.DB;
  let user: any = null;

  if (email && db) {
    user = await db.prepare(
      "SELECT id, email, name, password_hash, role, status FROM users WHERE email = ?"
    ).bind(email).first();
    if (!user) {
      return new Response(JSON.stringify({ error: 'Invalid email or password' }), {
        status: 401, headers: { 'Content-Type': 'application/json' },
      });
    }
    if (user.status !== 'active') {
      return new Response(JSON.stringify({ error: 'Account disabled' }), {
        status: 403, headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // Verify password
  let ok = false;
  if (user && user.password_hash) {
    ok = await verifyPbkdf2(password, user.password_hash);
  } else {
    // Legacy / superuser path: compare SHA-256(password) to env hash.
    // Used when no email supplied (legacy clients) or for the superuser whose hash is NULL.
    ok = (await sha256Hex(password)) === context.env.AUTH_PASSWORD_HASH;
  }

  if (!ok) {
    return new Response(JSON.stringify({ error: email ? 'Invalid email or password' : 'Invalid password' }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }

  // Resolve the identity for the session. No-email login => superuser.
  if (!user && db) {
    user = await db.prepare(
      "SELECT id, email, name, role FROM users WHERE role = 'superuser' ORDER BY created_at ASC LIMIT 1"
    ).first();
  }

  const claims = user
    ? { uid: user.id, email: user.email, role: user.role }
    : { role: 'superuser' }; // DB-less fallback (e.g. very first boot)

  if (user && db) {
    await db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(user.id).run();
  }

  const token = await createToken(context.env.AUTH_SECRET, claims);
  const secure = isSecureRequest(context.request);

  return new Response(JSON.stringify({
    success: true,
    user: user ? { id: user.id, email: user.email, name: user.name, role: user.role } : null,
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': `lp_session=${token}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=${30 * 24 * 60 * 60}`,
    },
  });
};
