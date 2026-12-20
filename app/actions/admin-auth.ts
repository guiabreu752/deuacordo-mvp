'use server'

import { cookies } from 'next/headers'
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_MAX_AGE,
  checkAdminPassword,
  createAdminSessionValue,
  isAdminConfigured,
} from '@/lib/admin-session'

export async function loginAdmin(password: string) {
  if (!isAdminConfigured()) {
    return {
      success: false,
      error: 'Acesso admin desativado: configure ADMIN_SECRET_KEY (mínimo 12 caracteres) na Vercel.',
    }
  }

  if (await checkAdminPassword(password)) {
    const cookieStore = await cookies()
    cookieStore.set(ADMIN_COOKIE, await createAdminSessionValue(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: ADMIN_SESSION_MAX_AGE,
      path: '/',
    })
    return { success: true }
  }

  return { success: false, error: 'Senha de administrador incorreta.' }
}

export async function logoutAdmin() {
  const cookieStore = await cookies()
  cookieStore.delete(ADMIN_COOKIE)
  return { success: true }
}
