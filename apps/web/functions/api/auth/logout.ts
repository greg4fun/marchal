function isSecureRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === 'https:') return true;
  } catch { /* fall through */ }
  return request.headers.get('x-forwarded-proto') === 'https';
}

export const onRequestPost: PagesFunction = async (context) => {
  const secure = context.request ? isSecureRequest(context.request) : true;
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      // Expire the cookie immediately.
      'Set-Cookie': `lp_session=; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=0`,
    },
  });
};
