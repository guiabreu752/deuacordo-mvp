import 'server-only'
import { prisma } from '@/lib/prisma'
import { DealStatus } from '@prisma/client'
import { recalcAllBadges } from '@/lib/badges/server'
import { notify, orgMemberIds } from '@/lib/notifications'

const DAY = 86_400_000

/** Comissões retidas cujo prazo terminou ficam disponíveis para pagamento (idempotente). */
export async function releasePayouts(now = new Date()) {
  const due = await prisma.commissionPayout.findMany({
    where: { status: 'RETIDA', availableAt: { lte: now } },
    select: { id: true, closerId: true, amount: true, deal: { select: { title: true } } },
  })
  let n = 0
  for (const p of due) {
    const r = await prisma.commissionPayout.updateMany({ where: { id: p.id, status: 'RETIDA' }, data: { status: 'DISPONIVEL', netAmount: p.amount } })
    if (r.count !== 1) continue
    n++
    await notify([p.closerId], 'APROVADA', 'Comissão liberada', `${p.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de "${p.deal.title}" está liberada para pagamento.`)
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
    select: { id: true, title: true, dueDate: true, status: true, organizationId: true, proposals: { where: { status: 'ATIVA' }, select: { closerId: true } } },
  })
  for (const d of deals) {
    const late = d.dueDate!.getTime() <= now.getTime()
    const titulo = late ? `Prazo vencido em "${d.title}"` : `"${d.title}" vence em até 24h`
    const corpo = d.status === DealStatus.PENDING_APPROVAL
      ? 'Há uma proposta esperando sua decisão no Deal Desk.'
      : late ? 'Ajuste o prazo ou cancele a mesa no Deal Desk.' : 'Acompanhe a negociação no Deal Desk.'
    await notify(await orgMemberIds(d.organizationId), 'PRAZO', titulo, corpo)
    await notify(d.proposals.map(p => p.closerId), 'PRAZO', titulo, late ? 'O prazo da empresa venceu. A decisão pode sair a qualquer momento.' : 'Melhore sua proposta antes do prazo da empresa.')
  }
  return deals.length
}

export async function runDailyJobs(now = new Date()) {
  const payoutsReleased = await releasePayouts(now)
  const deadlines = await deadlineAlerts(now)
  const badges = await recalcAllBadges(now)
  return { payoutsReleased, deadlines, ...badges }
}
