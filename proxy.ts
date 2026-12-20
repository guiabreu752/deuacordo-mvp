import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { ADMIN_COOKIE, isAdminSession } from '@/lib/admin-session'

// Protege as telas de administração (Pulse e Academy) com a sessão de admin assinada.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isLoginPage = pathname === '/admin/login'
  const authenticated = await isAdminSession(request.cookies.get(ADMIN_COOKIE)?.value)

  if (!isLoginPage && !authenticated) {
    const loginUrl = new URL('/admin/login', request.url)
    loginUrl.searchParams.set('redirect', pathname)
    return NextResponse.redirect(loginUrl)
  }

  if (isLoginPage && authenticated) {
    return NextResponse.redirect(new URL('/dashboard/admin', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/dashboard/admin/:path*',
    '/dashboard/pulse/admin/:path*',
    '/pulse/admin/:path*',
    '/academy/admin/:path*',
    '/admin/login',
  ],
}
