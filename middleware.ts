// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  // Allow Server Action RPC calls to pass through so they return a valid Flight payload
  if (request.headers.get('next-action')) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get('sproutly_session');
  const { pathname } = new URL(request.url);

  if (pathname.startsWith('/dashboard')) {
    if (!sessionCookie?.value) {
      return NextResponse.redirect(new URL('/', request.url));
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey) {
      try {
        const res = await fetch(
          `${supabaseUrl}/rest/v1/UserAcc?username=ilike.${encodeURIComponent(
            sessionCookie.value
          )}&select=status&limit=1`,
          {
            headers: {
              apikey: supabaseKey,
              Authorization: `Bearer ${supabaseKey}`,
            },
            cache: 'no-store',
          }
        );

        if (res.ok) {
          const rows = await res.json();
          const user = Array.isArray(rows) ? rows[0] : null;
          const statusLower = (user?.status || 'Active').toLowerCase();

          if (!user || ['deactivated', 'inactive'].includes(statusLower)) {
            const redirectResponse = NextResponse.redirect(new URL('/', request.url));
            redirectResponse.cookies.delete('sproutly_session');
            return redirectResponse;
          }
        }
      } catch {
        // Ignore transient network errors; DashboardLayout polling handles recovery
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*'],
};