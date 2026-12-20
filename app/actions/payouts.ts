'use server'

import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { authErrorMessage, requireAdmin, requireCloser } from '@/lib/auth'
import { loadBadgeSettings, tierAt } from '@/lib/badges/server'
import { advanceQuote, daysLeft } from '@/lib/payouts'
import { notify } from '@/lib/notifications'

const moeda = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

async function closerAdvancePct(closerId: string) {
  const { config, tiers } = await loadBadgeSettings()
  const b = await prisma.userBadge.findUnique({ where: { userId: closerId }, select: { level: true } })
  const t = tierAt(tiers, 'CLOSER', b?.level ?? 1)
  return { pct: t.advanceFeePct ?? 3, tierName: t.name, holdDays: config.holdDays }
}

// Carteira do Closer: retido, disponível e recebido, com cotação de antecipação de cada comissão retida.
export async function getMyWallet() {
  try {
    const user = await requireCloser()
    const { pct, tierName, holdDays } = await closerAdvancePct(user.id)
    const rows = await prisma.commissionPayout.findMany({
      where: { closerId: user.id },
      orderBy: { availableAt: 'asc' },
      include: { deal: { select: { title: true } } },
    })
    const now = new Date()
    const items = rows.map(r => ({
      id: r.id, title: r.deal.title, amount: r.amount, status: r.status, availableAt: r.availableAt,
      daysLeft: daysLeft(r.availableAt, now), netAmount: r.netAmount, advanceFee: r.advanceFee, paidAt: r.paidAt,
      quote: r.status === 'RETIDA' ? advanceQuote(r.amount, r.availableAt, holdDays, pct, now) : null,
    }))
    const sum = (st: string[]) => items.filter(i => st.includes(i.status)).reduce((s, i) => s + (i.netAmount ?? i.amount), 0)
    return {
      success: true, items, tierName, advancePct: pct, holdDays,
      totals: { retido: sum(['RETIDA']), aPagar: sum(['DISPONIVEL', 'ANTECIPACAO_SOLICITADA']), recebido: sum(['PAGA']) },
    }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao carregar a carteira.'), items: [], totals: { retido: 0, aPagar: 0, recebido: 0 } }
  }
}

// Antecipar uma comissão retida: a taxa é calculada no servidor (badge e dias que faltam) e fica gravada.
export async function antecipar(payoutId: string) {
  try {
    const user = await requireCloser()
    const payout = await prisma.commissionPayout.findUnique({ where: { id: payoutId } })
    if (!payout || payout.closerId !== user.id) return { success: false, error: 'Comissão não encontrada.' }
    if (payout.status !== 'RETIDA') return { success: false, error: 'Esta comissão não está mais retida.' }
    const { pct, holdDays } = await closerAdvancePct(user.id)
    const q = advanceQuote(payout.amount, payout.availableAt, holdDays, pct)
    if (q.daysLeft === 0) return { success: false, error: 'Esta comissão já está liberada, sem taxa.' }
    const r = await prisma.commissionPayout.updateMany({
      where: { id: payoutId, status: 'RETIDA' },
      data: { status: 'ANTECIPACAO_SOLICITADA', advanceFeePct: q.feePct, advanceFee: q.fee, netAmount: q.net, requestedAt: new Date() },
    })
    if (r.count !== 1) return { success: false, error: 'A comissão mudou. Atualize a página.' }
    revalidatePath('/dashboard/closer')
    return { success: true, data: q }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao antecipar.') }
  }
}

// ---------- Administrador ----------

export async function getPayoutQueue() {
  try {
    await requireAdmin()
    const [fila, retido] = await Promise.all([
      prisma.commissionPayout.findMany({
        where: { status: { in: ['DISPONIVEL', 'ANTECIPACAO_SOLICITADA'] } },
        orderBy: [{ requestedAt: 'asc' }, { availableAt: 'asc' }],
        include: { deal: { select: { title: true } }, closer: { select: { name: true, email: true } } },
      }),
      prisma.commissionPayout.aggregate({ where: { status: 'RETIDA' }, _sum: { amount: true }, _count: { _all: true } }),
    ])
    return {
      success: true,
      retido: { valor: retido._sum.amount ?? 0, qtd: retido._count._all },
      fila: fila.map(f => ({
        id: f.id, title: f.deal.title, closer: f.closer.name || f.closer.email, email: f.closer.email,
        status: f.status, amount: f.amount, advanceFee: f.advanceFee, netAmount: f.netAmount ?? f.amount,
        availableAt: f.availableAt, requestedAt: f.requestedAt,
      })),
    }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao carregar pagamentos.'), fila: [], retido: { valor: 0, qtd: 0 } }
  }
}

/** Registra que o pagamento ao Closer foi feito (fora do sistema). */
export async function marcarPago(payoutId: string) {
  try {
    await requireAdmin()
    const p = await prisma.commissionPayout.findUnique({ where: { id: payoutId }, include: { deal: { select: { title: true } } } })
    if (!p) return { success: false, error: 'Pagamento não encontrado.' }
    const r = await prisma.commissionPayout.updateMany({
      where: { id: payoutId, status: { in: ['DISPONIVEL', 'ANTECIPACAO_SOLICITADA'] } },
      data: { status: 'PAGA', paidAt: new Date(), netAmount: p.netAmount ?? p.amount },
    })
    if (r.count !== 1) return { success: false, error: 'Este pagamento já foi registrado ou ainda está retido.' }
    await notify([p.closerId], 'APROVADA', 'Comissão paga', `${moeda(p.netAmount ?? p.amount)} referente a "${p.deal.title}".`)
    revalidatePath('/dashboard/admin')
    return { success: true }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao registrar o pagamento.') }
  }
}
