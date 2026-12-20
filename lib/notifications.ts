import 'server-only'
import { prisma } from '@/lib/prisma'

export type NotificationKind =
  | 'BADGE_PROMOCAO' | 'BADGE_RISCO' | 'BADGE_REBAIXAMENTO'
  | 'MESA_ASSUMIDA' | 'MESA_LIBERADA' | 'PROPOSTA' | 'CONTRAPROPOSTA' | 'APROVADA' | 'CANCELADA' | 'PRAZO'

export async function notify(userIds: string[], kind: NotificationKind | string, title: string, body: string) {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (!ids.length) return
  try {
    await prisma.notification.createMany({ data: ids.map(userId => ({ userId, kind, title: title.slice(0, 160), body: body.slice(0, 600) })) })
  } catch (e) {
    // Aviso nunca derruba a ação principal.
    console.error('Falha ao criar notificação', e)
  }
}

export async function orgMemberIds(organizationId: string): Promise<string[]> {
  const rows = await prisma.usersOnOrganizations.findMany({ where: { organizationId }, select: { userId: true } })
  return rows.map(r => r.userId)
}
