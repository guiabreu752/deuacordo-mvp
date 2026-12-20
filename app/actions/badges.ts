'use server'

import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { authErrorMessage, isCloser, isOrgMember, requireAdmin, requireUser } from '@/lib/auth'
import { BADGES_MODULE, buildOverview, isBadgesEnabled, loadBadgeSettings, type BadgeOverview } from '@/lib/badges/server'
import { runDailyJobs } from '@/lib/deal-jobs'
import type { BadgeConfig, BadgeTier } from '@/lib/badges/types'

// ---------- Usuário ----------

export async function getMyBadges(): Promise<{ success: boolean; enabled: boolean; company: BadgeOverview | null; closer: BadgeOverview | null; error?: string }> {
  try {
    const user = await requireUser()
    const link = await prisma.usersOnOrganizations.findFirst({
      where: { userId: user.id },
      orderBy: { organizationId: 'asc' },
      include: { organization: { select: { id: true, enabledModules: true } } },
    })
    const companyOn = !!link && isBadgesEnabled(link.organization.enabledModules)
    const company = companyOn ? await buildOverview('COMPANY', link!.organizationId) : null
    // Todo negociador tem badge (começa no nível de entrada).
    const closer = isCloser(user) ? await buildOverview('CLOSER', user.id) : null
    return { success: true, enabled: companyOn || !!closer, company, closer }
  } catch (e) {
    console.error('Erro ao carregar badges:', e)
    return { success: false, enabled: false, company: null, closer: null, error: authErrorMessage(e, 'Erro ao carregar badges.') }
  }
}

/**
 * Duplo-Cego: devolve só o NOME do badge da outra parte da mesa, nunca a identidade.
 * Membro da empresa vê o badge do closer; o closer vê o badge da empresa.
 */
export async function getCounterpartBadge(dealId: string): Promise<{ success: boolean; badge: { name: string; level: number } | null }> {
  try {
    const user = await requireUser()
    const deal = await prisma.deal.findUnique({
      where: { id: dealId },
      select: { organizationId: true, closerId: true, organization: { select: { enabledModules: true } } },
    })
    if (!deal || !isBadgesEnabled(deal.organization.enabledModules)) return { success: true, badge: null }
    const { tiers } = await loadBadgeSettings()
    const isMember = await isOrgMember(user.id, deal.organizationId)
    if (isMember && deal.closerId) {
      const b = await prisma.userBadge.findUnique({ where: { userId: deal.closerId } })
      const t = b && tiers.find(x => x.side === 'CLOSER' && x.level === b.level)
      return { success: true, badge: t ? { name: t.name, level: t.level } : null }
    }
    if (!isMember && isCloser(user)) {
      const b = await prisma.userBadge.findUnique({ where: { organizationId: deal.organizationId } })
      const t = b && tiers.find(x => x.side === 'COMPANY' && x.level === b.level)
      return { success: true, badge: t ? { name: t.name, level: t.level } : null }
    }
    return { success: true, badge: null }
  } catch {
    return { success: false, badge: null }
  }
}

// ---------- Administrador ----------

export interface BadgeAdminData {
  config: BadgeConfig
  tiers: BadgeTier[]
  organizations: { id: string; name: string; enabled: boolean }[]
}

export async function getBadgeAdmin(): Promise<{ success: boolean; data?: BadgeAdminData; error?: string }> {
  try {
    await requireAdmin()
    const { config, tiers } = await loadBadgeSettings()
    const orgs = await prisma.organization.findMany({ select: { id: true, name: true, enabledModules: true }, orderBy: { name: 'asc' } })
    return { success: true, data: { config, tiers, organizations: orgs.map(o => ({ id: o.id, name: o.name, enabled: isBadgesEnabled(o.enabledModules) })) } }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao carregar configuração.') }
  }
}

const pct = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100
const money = (n: number) => Number.isFinite(n) && n >= 0

export async function saveBadgeAdmin(input: { config: BadgeConfig; tiers: BadgeTier[] }): Promise<{ success: boolean; error?: string }> {
  try {
    await requireAdmin()
    const { config, tiers } = input
    if (config.metric !== 'SAVING' && config.metric !== 'CLOSED_VALUE') return { success: false, error: 'Métrica inválida.' }
    if (!Number.isInteger(config.windowMonths) || config.windowMonths < 1 || config.windowMonths > 60) return { success: false, error: 'A janela deve ter entre 1 e 60 meses.' }
    if (!Number.isInteger(config.graceDays) || config.graceDays < 0 || config.graceDays > 365) return { success: false, error: 'A carência deve ter entre 0 e 365 dias.' }
    if (!pct(config.feeFloorPct) || !pct(config.platformMinTakePct)) return { success: false, error: 'Percentuais devem estar entre 0 e 100.' }
    if (!Number.isInteger(config.holdDays) || config.holdDays < 0 || config.holdDays > 180) return { success: false, error: 'A retenção da comissão deve ter entre 0 e 180 dias.' }
    if (!Number.isInteger(config.targetVisibleFromLevel) || config.targetVisibleFromLevel < 1 || config.targetVisibleFromLevel > 99) return { success: false, error: 'Informe a partir de qual nível o Closer vê o alvo.' }

    for (const side of ['COMPANY', 'CLOSER'] as const) {
      const list = tiers.filter(t => t.side === side).sort((a, b) => a.level - b.level)
      if (list.length < 1) return { success: false, error: 'Cada lado precisa de ao menos um nível.' }
      let prev: BadgeTier | null = null
      for (const t of list) {
        if (!t.name.trim()) return { success: false, error: 'Todo nível precisa de nome.' }
        if (!money(t.minSaving) || !money(t.minClosedValue) || !money(t.minActivityValue)) return { success: false, error: 'Limites devem ser valores positivos.' }
        if (side === 'COMPANY' && !pct(t.feePct ?? NaN)) return { success: false, error: 'Informe o fee de cada nível da empresa (0 a 100).' }
        if (side === 'CLOSER' && !pct(t.closerSharePct ?? NaN)) return { success: false, error: 'Informe a parcela do closer de cada nível (0 a 100).' }
        if (side === 'CLOSER' && (!Number.isInteger(t.maxActiveDeals ?? NaN) || (t.maxActiveDeals ?? 0) < 1)) return { success: false, error: 'Informe quantas disputas o closer de cada nível pode ter ao mesmo tempo.' }
        if (side === 'CLOSER' && !pct(t.advanceFeePct ?? NaN)) return { success: false, error: 'Informe a taxa de antecipação de cada nível do closer (0 a 100).' }
        if (prev && (t.minSaving < prev.minSaving || t.minClosedValue < prev.minClosedValue)) return { success: false, error: 'Os limites precisam crescer a cada nível.' }
        prev = t
      }
      if (list[0].minSaving !== 0 || list[0].minClosedValue !== 0) return { success: false, error: 'O primeiro nível é a entrada: limites devem ser 0.' }
    }

    await prisma.$transaction([
      prisma.badgeConfig.upsert({
        where: { id: 'global' },
        update: { ...config },
        create: { id: 'global', ...config },
      }),
      ...tiers.map(t =>
        prisma.badgeTier.upsert({
          where: { side_level: { side: t.side, level: t.level } },
          update: { name: t.name.trim(), minSaving: t.minSaving, minClosedValue: t.minClosedValue, minActivityValue: t.minActivityValue, feePct: t.feePct ?? null, closerSharePct: t.closerSharePct ?? null, maxActiveDeals: t.maxActiveDeals ?? 3, advanceFeePct: t.advanceFeePct ?? null },
          create: { side: t.side, level: t.level, name: t.name.trim(), minSaving: t.minSaving, minClosedValue: t.minClosedValue, minActivityValue: t.minActivityValue, feePct: t.feePct ?? null, closerSharePct: t.closerSharePct ?? null, maxActiveDeals: t.maxActiveDeals ?? 3, advanceFeePct: t.advanceFeePct ?? null },
        }),
      ),
    ])
    revalidatePath('/dashboard/admin/badges')
    return { success: true }
  } catch (e) {
    console.error('Erro ao salvar badges:', e)
    return { success: false, error: authErrorMessage(e, 'Erro ao salvar a configuração.') }
  }
}

/** Liga ou desliga o módulo para uma empresa (feature flag em enabledModules). */
export async function setBadgesForOrganization(organizationId: string, enabled: boolean): Promise<{ success: boolean; error?: string }> {
  try {
    await requireAdmin()
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { enabledModules: true } })
    if (!org) return { success: false, error: 'Empresa não encontrada.' }
    const rest = org.enabledModules.filter(m => m !== BADGES_MODULE)
    await prisma.organization.update({ where: { id: organizationId }, data: { enabledModules: enabled ? [...rest, BADGES_MODULE] : rest } })
    revalidatePath('/dashboard/admin/badges')
    return { success: true }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao atualizar o módulo.') }
  }
}

export async function runBadgeRecalc(): Promise<{ success: boolean; summary?: string; error?: string }> {
  try {
    await requireAdmin()
    const r = await runDailyJobs()
    return { success: true, summary: `${r.organizations} empresas e ${r.closers} closers verificados, ${r.changes} mudanças de badge, ${r.payoutsReleased} comissões liberadas, ${r.deadlines} avisos de prazo.` }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao recalcular.') }
  }
}

/** Público: tabela de fee da empresa por badge (sem dados de ninguém). Usada nas telas de venda. */
export async function getPublicFeeTable(): Promise<{ entryPct: number; minPct: number; tiers: { name: string; feePct: number }[] }> {
  try {
    const { config, tiers } = await loadBadgeSettings()
    const list = tiers.filter(t => t.side === 'COMPANY').sort((a, b) => a.level - b.level)
      .map(t => ({ name: t.name, feePct: Math.max(t.feePct ?? 0, config.feeFloorPct) }))
    return { entryPct: list[0]?.feePct ?? 3, minPct: Math.min(...list.map(t => t.feePct)), tiers: list }
  } catch {
    return { entryPct: 3, minPct: 1.5, tiers: [] }
  }
}

/** Números gerais para a página inicial do admin. */
export async function getAdminOverview() {
  try {
    await requireAdmin()
    const [orgs, users, byStatus, fees] = await Promise.all([
      prisma.organization.count(),
      prisma.user.count(),
      prisma.deal.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.dealFeeSnapshot.aggregate({ _sum: { feeValue: true, closerValue: true, platformValue: true, dealValue: true } }),
    ])
    const [retido, antecip] = await Promise.all([
      prisma.commissionPayout.aggregate({ where: { status: 'RETIDA' }, _sum: { amount: true } }),
      prisma.commissionPayout.aggregate({ where: { status: { in: ['ANTECIPACAO_SOLICITADA', 'PAGA'] }, advanceFee: { not: null } }, _sum: { advanceFee: true } }),
    ])
    const count = (s: string) => byStatus.find(b => b.status === s)?._count._all ?? 0
    return {
      success: true,
      data: {
        orgs, users,
        abertas: count('IN_NEGOTIATION') + count('DRAFT'),
        aguardando: count('PENDING_APPROVAL'),
        aprovadas: count('APPROVED'),
        valorAcordos: fees._sum.dealValue ?? 0,
        feeTotal: fees._sum.feeValue ?? 0,
        closers: fees._sum.closerValue ?? 0,
        plataforma: fees._sum.platformValue ?? 0,
        retido: retido._sum.amount ?? 0,
        taxasAntecipacao: antecip._sum.advanceFee ?? 0,
      },
    }
  } catch (e) {
    return { success: false, error: authErrorMessage(e, 'Erro ao carregar o painel.') }
  }
}
