import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Define public paths that don't require authentication
const publicPaths = [
  '/',
  '/login',
  '/signup',
  '/verify',
  '/forgot-password',
  '/forgot-username',
  '/api/auth/login',
  '/api/auth/signup',
  '/api/auth/check-username',
  '/api/auth/check-email',
  '/api/auth/check-phone',
];

// Define auth paths that should redirect to auth-default if already authenticated
const authPaths = [
  '/login',
  '/signup',
  '/verify',
  '/forgot-password',
  '/forgot-username',
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  
  // Check if the path is public
  const isPublicPath = publicPaths.some(path => 
    pathname === path || pathname.startsWith(path + '/')
  );
  
  // Check if the path is an auth path
  const isAuthPath = authPaths.some(path => 
    pathname === path || pathname.startsWith(path + '/')
  );
  
  // Get the auth token from cookies
  const authToken = request.cookies.get('auth_token')?.value;
  
  // If user is authenticated and trying to access auth pages, redirect to auth-default
  if (authToken && isAuthPath) {
    return NextResponse.redirect(new URL('/auth-default', request.url));
  }
  
  // If user is not authenticated and trying to access protected pages (not public),
  // redirect to login
  if (!authToken && !isPublicPath) {
    // Don't redirect API calls
    if (!pathname.startsWith('/api/')) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }
  
  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|public/).*)',
  ],
};