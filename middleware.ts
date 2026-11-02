// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const sessionCookie = request.cookies.get('sproutly_session');
  const { pathname } = request.url ? new URL(request.url) : { pathname: '' };

  // If trying to access any route under /dashboard without a session cookie, redirect to /login
  if (pathname.startsWith('/dashboard') && !sessionCookie) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  return NextResponse.next();
}

// Specify which routes this middleware runs on
export const config = {
  matcher: ['/dashboard/:path*'],
};