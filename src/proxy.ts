import { NextResponse, type NextRequest } from 'next/server';

// Runs before every matched request. It is a fast first gate only: real authentication and
// permission checks happen on the server for every admin page, action and API route.

const SESSION_COOKIE = process.env.ADMIN_SESSION_COOKIE || 'studio_session';
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // API routes that change data must come from this site (Server Actions have their own check).
  // Two routes are called by outside services and authenticate every request themselves:
  // the WhatsApp webhook (Meta's signature) and the message scheduler (CRON_SECRET).
  const selfAuthenticated = pathname === '/api/whatsapp/webhook' || pathname === '/api/cron/messages';
  if (pathname.startsWith('/api/') && MUTATING.has(req.method) && !selfAuthenticated && !sameOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-site request refused.' }, { status: 403 });
  }

  if (pathname.startsWith('/admin')) {
    const isLogin = pathname === '/admin/login' || pathname.startsWith('/admin/login/');
    // Without a session cookie there is nothing to check: send page requests straight to login.
    // Server Action posts are left alone so they return their own error instead of an HTML redirect.
    if (!isLogin && req.method === 'GET' && !req.cookies.get(SESSION_COOKIE)?.value) {
      const url = req.nextUrl.clone();
      url.pathname = '/admin/login';
      url.search = '';
      const next = pathname + search;
      if (next !== '/admin') url.searchParams.set('next', next);
      return NextResponse.redirect(url);
    }
    const res = NextResponse.next();
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/api/:path*'],
};
