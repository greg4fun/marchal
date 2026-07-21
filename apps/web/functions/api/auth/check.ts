interface Env {
  AUTH_SECRET: string;
  DB: D1Database;
}

async function verifyAndDecode(token: string, secret: string): Promise<any | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const expectedSig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expectedSigHex = Array.from(new Uint8Array(expectedSig))
    .map(b => b.toString(16).padStart(2, '0')).join('');
  if (signature !== expectedSigHex) return null;
  try {
    const data = JSON.parse(atob(payload));
    if (data.exp && data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const cookie = context.request.headers.get('Cookie') || '';
  const match = cookie.match(/lp_session=([^;]+)/);
  const token = match?.[1];
  const claims = token ? await verifyAndDecode(token, context.env.AUTH_SECRET) : null;

  if (!claims) {
    return new Response(JSON.stringify({ authenticated: false }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const db = context.env.DB;
  let user: any = null;

  if (claims.uid && db) {
    user = await db.prepare(
      "SELECT id, email, name, role, status FROM users WHERE id = ?"
    ).bind(claims.uid).first();
    // If the account was disabled/deleted, treat session as invalid.
    if (!user || user.status !== 'active') {
      return new Response(JSON.stringify({ authenticated: false }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
  } else if (db) {
    // Legacy token (no uid) => superuser identity.
    user = await db.prepare(
      "SELECT id, email, name, role FROM users WHERE role = 'superuser' ORDER BY created_at ASC LIMIT 1"
    ).first();
  }

  return new Response(JSON.stringify({
    authenticated: true,
    user: user
      ? { id: user.id, email: user.email, name: user.name, role: user.role }
      : { id: null, email: null, name: 'Superuser', role: 'superuser' },
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
