import 'server-only'
import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config'
import { isAdminSession } from './admin-session'

export class AuthError extends Error {
  constructor(message = 'Sessão expirada. Faça login novamente.') {
    super(message)
    this.name = 'AuthError'
  }
}

export interface SessionUser {
  id: string
  email: string | null
  role: Role
}

async function getSupabaseServer() {
  const cookieStore = await cookies()
  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        } catch {
          // Chamado fora de uma Server Action/Route Handler: a renovação do cookie é ignorada.
        }
      },
    },
  })
}

/** Usuário autenticado (validado no Supabase), garantindo o registro no banco. */
export async function requireUser(): Promise<SessionUser> {
  const supabase = await getSupabaseServer()
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) throw new AuthError()

  const authUser = data.user
  const existing = await prisma.user.findUnique({ where: { id: authUser.id } })
  if (existing) return { id: existing.id, email: existing.email, role: existing.role }

  const name = (authUser.user_metadata?.nome_completo as string | undefined) ?? null
  const fallbackEmail = `user-${authUser.id.slice(0, 8)}@deuacordo.com`
  const email = authUser.email ?? fallbackEmail
  const clash = authUser.email ? await prisma.user.findUnique({ where: { email } }) : null
  const created = await prisma.user.create({
    data: { id: authUser.id, email: clash ? fallbackEmail : email, name, role: Role.BUYER },
  })
  return { id: created.id, email: created.email, role: created.role }
}

/** Usuário logado ou null, sem lançar erro. */
export async function getOptionalUser(): Promise<SessionUser | null> {
  try {
    return await requireUser()
  } catch {
    return null
  }
}

export function isCloser(user: SessionUser) {
  return user.role === Role.CONSULTANT || user.role === Role.ADMIN
}

export async function requireCloser(): Promise<SessionUser> {
  const user = await requireUser()
  if (!isCloser(user)) throw new AuthError('Acesso restrito a negociadores.')
  return user
}

export async function isOrgMember(userId: string, organizationId: string) {
  const link = await prisma.usersOnOrganizations.findUnique({
    where: { userId_organizationId: { userId, organizationId } },
  })
  return Boolean(link)
}

/** Garante que o usuário pertence à organização. */
export async function requireOrgMember(organizationId: string): Promise<SessionUser> {
  const user = await requireUser()
  if (!(await isOrgMember(user.id, organizationId))) {
    throw new AuthError('Você não tem acesso a esta empresa.')
  }
  return user
}

/**
 * Organização do usuário. Se ele ainda não tiver nenhuma, cria uma empresa
 * pessoal vinculada a ele (mantém o comportamento de onboarding sob demanda).
 */
export async function resolveUserOrgId(user: SessionUser, preferredOrgId?: string | null) {
  if (preferredOrgId && (await isOrgMember(user.id, preferredOrgId))) return preferredOrgId

  const link = await prisma.usersOnOrganizations.findFirst({
    where: { userId: user.id },
    orderBy: { organizationId: 'asc' },
  })
  if (link) return link.organizationId

  const org = await prisma.organization.create({
    data: {
      name: 'Minha Empresa',
      slug: `org-${user.id.slice(0, 8)}-${Date.now().toString(36)}`,
      users: { create: { userId: user.id, role: Role.BUYER } },
    },
  })
  return org.id
}

/** Ações administrativas: exige o cookie de admin assinado. */
export async function requireAdmin() {
  const cookieStore = await cookies()
  if (!(await isAdminSession(cookieStore.get('admin_session')?.value))) {
    throw new AuthError('Acesso restrito ao administrador.')
  }
}

/** Converte erros de autorização em mensagem amigável para a UI. */
export function authErrorMessage(error: unknown, fallback: string) {
  return error instanceof AuthError ? error.message : fallback
}
