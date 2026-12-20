import 'server-only'
import { prisma } from '@/lib/prisma'
import { DealStatus } from '@prisma/client'
import { recalcAllBadges } from '@/lib/badges/server'
import { notify, orgMemberIds } from '@/lib/notifications'

const DAY = 86_400_000

/** Reservas vencidas voltam ao pool (idempotente: só pega as que ainda têm closer). */
export async function expireClaims(now = new Date()) {
  const vencidas = await prisma.deal.findMany({
    where: { status: DealStatus.IN_NEGOTIATION, closerId: { not: null }, claimExpiresAt: { lte: now } },
    select: { id: true, title: true, closerId: true, organizationId: true },
  })
  let n = 0
  for (const d of vencidas) {
    const r = await prisma.deal.updateMany({
      where: { id: d.id, status: DealStatus.IN_NEGOTIATION, closerId: d.closerId, claimExpiresAt: { lte: now } },
      data: { closerId: null, claimedAt: null, claimExpiresAt: null },
    })
    if (r.count !== 1) continue
    n++
    await prisma.dealRound.create({ data: { dealId: d.id, kind: 'NOTA', authorRole: 'SISTEMA', note: 'Exclusividade do negociador venceu sem proposta. A mesa voltou para o pool.' } })
    await notify([d.closerId!], 'MESA_LIBERADA', `Sua exclusividade em "${d.title}" venceu`, 'A mesa voltou para o pool. Assuma de novo se ainda quiser negociar.')
    await notify(await orgMemberIds(d.organizationId), 'MESA_LIBERADA', `"${d.title}" voltou para o pool`, 'O negociador não enviou proposta a tempo. Outro Closer pode assumir.')
  }
  return n
}

/** Avisa prazos que vencem nas próximas 24h ou venceram nas últimas 24h (no máximo dois avisos por mesa). */
export async function deadlineAlerts(now = new Date()) {
  const deals = await prisma.deal.findMany({
    where: {
      status: { in: [DealStatus.IN_NEGOTIATION, DealStatus.PENDING_APPROVAL] },
      dueDate: { gt: new Date(now.getTime() - DAY), lte: new Date(now.getTime() + DAY) },
    },
    select: { id: true, title: true, dueDate: true, status: true, organizationId: true, closerId: true },
  })
  for (const d of deals) {
    const late = d.dueDate!.getTime() <= now.getTime()
    const titulo = late ? `Prazo vencido em "${d.title}"` : `"${d.title}" vence em até 24h`
    const corpo = d.status === DealStatus.PENDING_APPROVAL
      ? 'Há uma proposta esperando sua decisão no Deal Desk.'
      : late ? 'Ajuste o prazo ou cancele a mesa no Deal Desk.' : 'Acompanhe a negociação no Deal Desk.'
    await notify(await orgMemberIds(d.organizationId), 'PRAZO', titulo, corpo)
    if (d.closerId && d.status === DealStatus.IN_NEGOTIATION) await notify([d.closerId], 'PRAZO', titulo, 'Envie sua proposta antes do prazo da empresa.')
  }
  return deals.length
}

export async function runDailyJobs(now = new Date()) {
  const claimsExpired = await expireClaims(now)
  const deadlines = await deadlineAlerts(now)
  const badges = await recalcAllBadges(now)
  return { claimsExpired, deadlines, ...badges }
}
