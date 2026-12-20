import 'server-only'
import { prisma } from '@/lib/prisma'
import { DealStatus } from '@prisma/client'
import { DEFAULT_CONFIG, DEFAULT_TIERS } from './defaults'
import { evaluateBadge, metricValue, windowTotals } from './engine'
import { badgeFee, dealValueOf, legacyFee } from './fees'
import { buildSnapshot } from './snapshot'
import { notify } from '@/lib/notifications'
import { releaseDate } from '@/lib/payouts'
import type { ApprovedDeal, BadgeConfig, BadgeSide, BadgeTier } from './types'

export const BADGES_MODULE = 'badges'

export function isBadgesEnabled(enabledModules: string[] | null | undefined): boolean {
  return !!enabledModules?.includes(BADGES_MODULE)
}

/** Configuração e níveis vindos do banco; cai nos padrões só se a tabela estiver vazia. */
export async function loadBadgeSettings(): Promise<{ config: BadgeConfig; tiers: BadgeTier[] }> {
  const [cfg, rows] = await Promise.all([
    prisma.badgeConfig.findUnique({ where: { id: 'global' } }),
    prisma.badgeTier.findMany({ orderBy: [{ side: 'asc' }, { level: 'asc' }] }),
  ])
  const config: BadgeConfig = cfg
    ? { metric: cfg.metric, windowMonths: cfg.windowMonths, graceDays: cfg.graceDays, feeFloorPct: cfg.feeFloorPct, platformMinTakePct: cfg.platformMinTakePct, claimHours: cfg.claimHours, holdDays: cfg.holdDays, targetVisibleFromLevel: cfg.targetVisibleFromLevel }
    : DEFAULT_CONFIG
  const tiers: BadgeTier[] = rows.length
    ? rows.map(r => ({ side: r.side, level: r.level, name: r.name, minSaving: r.minSaving, minClosedValue: r.minClosedValue, minActivityValue: r.minActivityValue, feePct: r.feePct, closerSharePct: r.closerSharePct, maxActiveDeals: r.maxActiveDeals, advanceFeePct: r.advanceFeePct }))
    : DEFAULT_TIERS
  return { config, tiers }
}

export const tiersOf = (tiers: BadgeTier[], side: BadgeSide) => tiers.filter(t => t.side === side)
export const tierAt = (tiers: BadgeTier[], side: BadgeSide, level: number) =>
  tiersOf(tiers, side).find(t => t.level === level) ?? tiersOf(tiers, side)[0]

/** Mesas APPROVED do sujeito (empresa ou closer). Só conta o que já foi aprovado e auditado. */
async function approvedDealsOf(side: BadgeSide, subjectId: string): Promise<ApprovedDeal[]> {
  const rows = await prisma.deal.findMany({
    where: { status: DealStatus.APPROVED, ...(side === 'COMPANY' ? { organizationId: subjectId } : { closerId: subjectId }) },
    select: { approvedAt: true, updatedAt: true, savingValue: true, currentValue: true, quantity: true },
  })
  return rows.map(r => ({
    approvedAt: r.approvedAt ?? r.updatedAt,
    saving: r.savingValue ?? 0,
    closedValue: (r.currentValue ?? 0) * (r.quantity || 1),
  }))
}

async function ensureBadge(side: BadgeSide, subjectId: string, now: Date, metric: BadgeConfig['metric']) {
  const where = side === 'COMPANY' ? { organizationId: subjectId } : { userId: subjectId }
  const found = await prisma.userBadge.findFirst({ where })
  if (found) return found
  const created = await prisma.userBadge.create({
    data: { side, ...where, level: 1, maxLevel: 1, maxLevelAt: now },
  })
  await prisma.badgeHistory.create({
    data: { side, ...where, fromLevel: null, toLevel: 1, reason: 'INICIAL', metric, metricValue: 0 },
  })
  return created
}

async function recipientsOf(side: BadgeSide, subjectId: string): Promise<string[]> {
  if (side === 'CLOSER') return [subjectId]
  const members = await prisma.usersOnOrganizations.findMany({ where: { organizationId: subjectId }, select: { userId: true } })
  return members.map(m => m.userId)
}


const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

/**
 * Recalcula o badge de uma empresa ou closer. Idempotente: rodar de novo sem mudança nos dados não altera nada.
 * Promove na hora; só rebaixa depois da carência, um nível por ciclo; avisa no início da carência.
 */
export async function recalcBadge(side: BadgeSide, subjectId: string, now = new Date()) {
  const { config, tiers } = await loadBadgeSettings()
  const sideTiers = tiersOf(tiers, side)
  const badge = await ensureBadge(side, subjectId, now, config.metric)
  const totals = windowTotals(await approvedDealsOf(side, subjectId), now, config.windowMonths)
  const value = metricValue(totals, config.metric)
  const action = evaluateBadge({ level: badge.level, graceStartedAt: badge.graceStartedAt }, sideTiers, config, totals, now)
  const subject = side === 'COMPANY' ? { organizationId: subjectId } : { userId: subjectId }
  const names = (lvl: number) => tierAt(tiers, side, lvl).name
  const label = config.metric === 'SAVING' ? 'de saving' : 'em valor fechado'

  switch (action.type) {
    case 'PROMOTE': {
      await prisma.userBadge.update({
        where: { id: badge.id },
        data: {
          level: action.level, graceStartedAt: null,
          ...(action.level > badge.maxLevel ? { maxLevel: action.level, maxLevelAt: now } : {}),
        },
      })
      await prisma.badgeHistory.create({ data: { side, ...subject, fromLevel: badge.level, toLevel: action.level, reason: 'PROMOCAO', metric: config.metric, metricValue: value } })
      await notify(await recipientsOf(side, subjectId), 'BADGE_PROMOCAO', `Você subiu para ${names(action.level)}!`,
        side === 'COMPANY' ? `Seu fee de sucesso agora é menor. Badge ${names(action.level)} ativo.` : `Sua parcela do fee aumentou. Badge ${names(action.level)} ativo.`)
      break
    }
    case 'START_GRACE': {
      await prisma.userBadge.update({ where: { id: badge.id }, data: { graceStartedAt: action.graceStartedAt } })
      const parts: string[] = []
      if (action.shortfall.metric > 0) parts.push(`${brl(action.shortfall.metric)} ${label}`)
      if (action.shortfall.activity > 0) parts.push(`${brl(action.shortfall.activity)} em operações aprovadas`)
      await notify(await recipientsOf(side, subjectId), 'BADGE_RISCO', `Seu badge ${names(badge.level)} está em risco`,
        `Faltam ${parts.join(' e ') || 'movimentação'} nos últimos ${config.windowMonths} meses. Você tem até ${action.graceEndsAt.toLocaleDateString('pt-BR')} para manter o nível.`)
      break
    }
    case 'CLEAR_GRACE': {
      await prisma.userBadge.update({ where: { id: badge.id }, data: { graceStartedAt: null } })
      await prisma.badgeHistory.create({ data: { side, ...subject, fromLevel: badge.level, toLevel: badge.level, reason: 'RENOVACAO', metric: config.metric, metricValue: value } })
      break
    }
    case 'DEMOTE': {
      await prisma.userBadge.update({ where: { id: badge.id }, data: { level: action.level, graceStartedAt: action.restartGrace ? now : null } })
      await prisma.badgeHistory.create({ data: { side, ...subject, fromLevel: badge.level, toLevel: action.level, reason: 'REBAIXAMENTO', metric: config.metric, metricValue: value } })
      await notify(await recipientsOf(side, subjectId), 'BADGE_REBAIXAMENTO', `Seu badge agora é ${names(action.level)}`,
        `O nível anterior não foi mantido ao fim da carência. Gere novos resultados para voltar a subir.`)
      break
    }
    default:
      break
  }
  return action
}

/**
 * Fee da mesa que acabou de ser aprovada: % do valor do acordo (preço negociado x quantidade).
 * Módulo ligado: badges vigentes antes desta mesa contar para promoção. Desligado: taxa fixa.
 */
export async function computeDealFee(
  deal: { organizationId: string; closerId: string | null; currentValue: number | null; quantity: number | null },
  orgModules: string[],
  now = new Date(),
) {
  const value = dealValueOf(deal.currentValue, deal.quantity)
  if (!isBadgesEnabled(orgModules)) {
    return { fee: legacyFee(value), company: null, closer: null, badgesApplied: false }
  }
  const { config, tiers } = await loadBadgeSettings()
  const companyBadge = await ensureBadge('COMPANY', deal.organizationId, now, config.metric)
  const closerBadge = deal.closerId ? await ensureBadge('CLOSER', deal.closerId, now, config.metric) : null
  const company = tierAt(tiers, 'COMPANY', companyBadge.level)
  const closer = closerBadge ? tierAt(tiers, 'CLOSER', closerBadge.level) : null
  return { fee: badgeFee(value, company, closer, config), company, closer, badgesApplied: true }
}

/** Grava o snapshot imutável e, se o módulo estiver ligado, dispara a promoção. Nunca derruba a aprovação. */
export async function freezeFeeAndRecalc(dealId: string) {
  try {
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, include: { organization: { select: { enabledModules: true } } } })
    if (!deal || deal.status !== DealStatus.APPROVED) return
    const existing = await prisma.dealFeeSnapshot.findUnique({ where: { dealId } })
    if (!existing) {
      const calc = await computeDealFee(deal, deal.organization.enabledModules)
      const snap = buildSnapshot({ badgesApplied: calc.badgesApplied, company: calc.company, closer: calc.closer, fee: calc.fee, savingValue: deal.savingValue ?? 0 })
      await prisma.dealFeeSnapshot.create({ data: { dealId, ...snap } })
      if (calc.fee.marginAdjusted && calc.fee.log) {
        await prisma.dealRound.create({ data: { dealId, kind: 'NOTA', authorRole: 'SISTEMA', note: calc.fee.log } })
      }
    }
    // Comissão do vencedor entra retida na carteira (holdDays após a aprovação).
    const frozen = await prisma.dealFeeSnapshot.findUnique({ where: { dealId } })
    if (deal.closerId && frozen && frozen.closerValue > 0) {
      const { config } = await loadBadgeSettings()
      const exists = await prisma.commissionPayout.findUnique({ where: { dealId } })
      if (!exists) {
        await prisma.commissionPayout.create({
          data: { dealId, closerId: deal.closerId, amount: frozen.closerValue, availableAt: releaseDate(deal.approvedAt ?? new Date(), config.holdDays) },
        })
      }
    }
    if (isBadgesEnabled(deal.organization.enabledModules)) {
      await recalcBadge('COMPANY', deal.organizationId)
      if (deal.closerId) await recalcBadge('CLOSER', deal.closerId)
    }
  } catch (e) {
    console.error('Badges: erro ao congelar fee/recalcular', e)
  }
}

/** Rotina diária: recalcula todas as empresas com o módulo ligado e os closers das mesas delas. */
export async function recalcAllBadges(now = new Date()) {
  const orgs = await prisma.organization.findMany({ where: { enabledModules: { has: BADGES_MODULE } }, select: { id: true } })
  const orgIds = orgs.map(o => o.id)
  const closerRows = await prisma.deal.findMany({ where: { organizationId: { in: orgIds }, closerId: { not: null } }, select: { closerId: true }, distinct: ['closerId'] })
  const closerIds = closerRows.map(r => r.closerId!).filter(Boolean)
  let changes = 0
  for (const id of orgIds) if ((await recalcBadge('COMPANY', id, now)).type !== 'NONE') changes++
  for (const id of closerIds) if ((await recalcBadge('CLOSER', id, now)).type !== 'NONE') changes++
  return { organizations: orgIds.length, closers: closerIds.length, changes }
}

// ---------- Leitura para as telas ----------

export interface BadgeOverview {
  side: BadgeSide
  level: number
  name: string
  nextName: string | null
  metric: 'SAVING' | 'CLOSED_VALUE'
  windowMonths: number
  value: number
  nextThreshold: number | null
  remaining: number | null
  activity: number
  activityRequired: number
  graceEndsAt: string | null
  shortfall: { metric: number; activity: number } | null
  rewardPct: number          // COMPANY: fee sobre o valor do acordo; CLOSER: parte do closer no fee
  maxLevel: number
  maxLevelName: string
  maxLevelYear: number | null
  ladder: { level: number; name: string; threshold: number; rewardPct: number }[]
  history: { id: string; date: string; fromName: string | null; toName: string; reason: string; metricValue: number }[]
}

export async function buildOverview(side: BadgeSide, subjectId: string, now = new Date()): Promise<BadgeOverview> {
  const { config, tiers } = await loadBadgeSettings()
  const sideTiers = tiersOf(tiers, side).sort((a, b) => a.level - b.level)
  const badge = await ensureBadge(side, subjectId, now, config.metric)
  const totals = windowTotals(await approvedDealsOf(side, subjectId), now, config.windowMonths)
  const value = metricValue(totals, config.metric)
  const cur = tierAt(tiers, side, badge.level)
  const next = sideTiers.find(t => t.level > badge.level) ?? null
  const thr = (t: BadgeTier) => (config.metric === 'SAVING' ? t.minSaving : t.minClosedValue)
  const reward = (t: BadgeTier) => (side === 'COMPANY' ? Math.max(t.feePct ?? 0, config.feeFloorPct) : t.closerSharePct ?? 0)
  const where = side === 'COMPANY' ? { organizationId: subjectId } : { userId: subjectId }
  const hist = await prisma.badgeHistory.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 })
  const graceEnds = badge.graceStartedAt ? new Date(badge.graceStartedAt.getTime() + config.graceDays * 86_400_000) : null
  const shortfall = badge.graceStartedAt
    ? { metric: Math.max(0, thr(cur) - value), activity: Math.max(0, cur.minActivityValue - totals.closedValue) }
    : null
  return {
    side,
    level: badge.level,
    name: cur.name,
    nextName: next?.name ?? null,
    metric: config.metric,
    windowMonths: config.windowMonths,
    value,
    nextThreshold: next ? thr(next) : null,
    remaining: next ? Math.max(0, thr(next) - value) : null,
    activity: totals.closedValue,
    activityRequired: cur.minActivityValue,
    graceEndsAt: graceEnds ? graceEnds.toISOString() : null,
    shortfall,
    rewardPct: reward(cur),
    maxLevel: badge.maxLevel,
    maxLevelName: tierAt(tiers, side, badge.maxLevel).name,
    maxLevelYear: badge.maxLevelAt ? badge.maxLevelAt.getFullYear() : null,
    ladder: sideTiers.map(t => ({ level: t.level, name: t.name, threshold: thr(t), rewardPct: reward(t) })),
    history: hist.map(h => ({
      id: h.id,
      date: h.createdAt.toISOString(),
      fromName: h.fromLevel ? tierAt(tiers, side, h.fromLevel).name : null,
      toName: tierAt(tiers, side, h.toLevel).name,
      reason: h.reason,
      metricValue: h.metricValue,
    })),
  }
}

// ---------- Fee estimado para mesas em aberto (empresa e closer veem o mesmo cálculo do servidor) ----------

export interface FeeView {
  basis: 'PROPOSTA' | 'ALVO' | 'ATUAL'   // sobre qual preço o valor foi estimado
  dealValue: number         // valor do acordo (base do fee)
  feePct: number            // % sobre o valor do acordo
  feeValue: number
  totalToPay: number        // o que o comprador paga na plataforma: valor + fee
  closerSharePct: number
  closerValue: number
  saving: number            // economia bruta frente ao preço pago hoje
  netValue: number          // economia líquida: saving - fee (pode ser negativa)
  frozen: boolean           // true = mesa aprovada, valores congelados
  companyBadge: string | null
  closerBadge: string | null
}

type FeeInput = {
  id: string
  status?: string
  organizationId: string
  closerId: string | null
  savingValue: number | null
  currentValue?: number | null
  targetValue?: number | null
  quantity?: number | null
  feeSnapshot?: {
    feePct: number; feeValue: number; closerSharePct: number; closerValue: number; savingValue: number
    dealValue?: number | null; feeBase?: string | null; companyBadge: string | null; closerBadge: string | null
  } | null
}

/** Preço usado na estimativa: proposta (se houver), senão alvo da empresa, senão o preço atual. */
function estimateBasis(d: FeeInput): { unit: number; basis: FeeView['basis'] } {
  const temProposta = d.status === 'PENDING_APPROVAL' || d.status === 'APPROVED' || d.status === 'COMPLETED'
  const base = d.targetValue ?? 0
  const cur = d.currentValue ?? 0
  if (temProposta && cur > 0) return { unit: cur, basis: 'PROPOSTA' }
  if (cur > 0 && cur < base) return { unit: cur, basis: 'ALVO' }
  return { unit: base, basis: 'ATUAL' }
}

/**
 * Fee de várias mesas de uma vez. Mesa aprovada usa o snapshot congelado.
 * Mesa sem closer usa o badge de quem está olhando (`viewerCloserId`), para o closer ver quanto ganharia.
 */
export async function feeViews(deals: FeeInput[], orgModules: Map<string, string[]>, viewerCloserId?: string | null): Promise<Map<string, FeeView>> {
  const out = new Map<string, FeeView>()
  if (!deals.length) return out
  const { config, tiers } = await loadBadgeSettings()
  const orgIds = [...new Set(deals.map(d => d.organizationId))]
  const closerIds = [...new Set([...deals.map(d => d.closerId).filter(Boolean) as string[], ...(viewerCloserId ? [viewerCloserId] : [])])]
  const [orgBadges, closerBadges] = await Promise.all([
    prisma.userBadge.findMany({ where: { organizationId: { in: orgIds } }, select: { organizationId: true, level: true } }),
    closerIds.length ? prisma.userBadge.findMany({ where: { userId: { in: closerIds } }, select: { userId: true, level: true } }) : Promise.resolve([]),
  ])
  const orgLevel = new Map(orgBadges.map(b => [b.organizationId!, b.level]))
  const closerLevel = new Map(closerBadges.map(b => [b.userId!, b.level]))

  for (const d of deals) {
    const qty = d.quantity || 1
    const { unit, basis } = estimateBasis(d)
    const dealValue = dealValueOf(unit, qty)
    const saving = Math.max(0, ((d.targetValue ?? 0) - unit) * qty)

    if (d.feeSnapshot) {
      const s = d.feeSnapshot
      const snapValue = s.dealValue ?? dealValue
      // Snapshot antigo (fee sobre saving): o comprador não paga o valor do acordo pela plataforma.
      const total = s.feeBase === 'DEAL_VALUE' ? snapValue + s.feeValue : s.feeValue
      out.set(d.id, {
        basis: 'PROPOSTA', dealValue: snapValue, feePct: s.feePct, feeValue: s.feeValue, totalToPay: total,
        closerSharePct: s.closerSharePct, closerValue: s.closerValue, saving: s.savingValue, netValue: s.savingValue - s.feeValue,
        frozen: true, companyBadge: s.companyBadge, closerBadge: s.closerBadge,
      })
      continue
    }
    let f
    let companyBadge: string | null = null
    let closerBadge: string | null = null
    if (!isBadgesEnabled(orgModules.get(d.organizationId))) {
      f = legacyFee(dealValue)
    } else {
      const company = tierAt(tiers, 'COMPANY', orgLevel.get(d.organizationId) ?? 1)
      const cid = d.closerId ?? viewerCloserId ?? null
      const closer = tierAt(tiers, 'CLOSER', cid ? closerLevel.get(cid) ?? 1 : 1)
      f = badgeFee(dealValue, company, closer, config)
      companyBadge = company.name
      closerBadge = d.closerId ? closer.name : null
    }
    out.set(d.id, {
      basis, dealValue, feePct: f.feePct, feeValue: f.feeValue, totalToPay: dealValue + f.feeValue,
      closerSharePct: f.closerSharePct, closerValue: f.closerValue, saving, netValue: saving - f.feeValue,
      frozen: false, companyBadge, closerBadge,
    })
  }
  return out
}

/** Quantas mesas o closer pode ter reservadas ao mesmo tempo, pelo badge dele. */
export async function closerCapacity(closerId: string): Promise<{ max: number; tierName: string; claimHours: number }> {
  const { config, tiers } = await loadBadgeSettings()
  const b = await prisma.userBadge.findUnique({ where: { userId: closerId }, select: { level: true } })
  const t = tierAt(tiers, 'CLOSER', b?.level ?? 1)
  return { max: t.maxActiveDeals ?? 3, tierName: t.name, claimHours: config.claimHours }
}
