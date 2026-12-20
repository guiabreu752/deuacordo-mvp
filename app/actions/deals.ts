'use server'

import { prisma } from '@/lib/prisma'
import { DealStatus, Role } from '@prisma/client'
import { revalidatePath } from 'next/cache'
import {
  authErrorMessage,
  getOptionalUser,
  isCloser,
  isOrgMember,
  requireCloser,
  requireUser,
  resolveUserOrgId,
} from '@/lib/auth'
import { suggestTargetPrice, type CalcBlock } from '@/lib/breakdown-calc'
import { freezeFeeAndRecalc, isBadgesEnabled, loadBadgeSettings } from '@/lib/badges/server'

export interface CreateDealDTO {
  title: string
  description?: string
  quantity?: number      // Quantidade de unidades/itens
  targetValue?: number   // Valor unitário pago hoje (baseline unitário)
  currentValue?: number  // Valor unitário negociado
  organizationId?: string // Opcional: o servidor usa a empresa do usuário logado
  createdById?: string    // Ignorado: o autor é sempre o usuário logado
  draft?: boolean         // Salvar como rascunho, sem abrir para os Closers
  dueInDays?: number      // Prazo para resultado (1 a 120 dias)
  costBreakdownId?: string // Análise de custo usada para abrir a mesa
}

type RoundKind = 'ABERTURA' | 'PUBLICADA' | 'PROPOSTA' | 'CONTRAPROPOSTA' | 'NOTA' | 'APROVADA' | 'CANCELADA'

async function logRound(dealId: string, kind: RoundKind, authorRole: 'EMPRESA' | 'CLOSER' | 'SISTEMA', createdById: string | null, unitPrice?: number | null, note?: string | null) {
  await prisma.dealRound.create({
    data: { dealId, kind, authorRole, createdById, unitPrice: unitPrice ?? null, note: note?.trim().slice(0, 1000) || null },
  })
}

function dueDateFromDays(days: number | undefined): Date | null {
  if (!days || !Number.isFinite(days)) return null
  const d = Math.min(Math.max(Math.floor(days), 1), 120)
  return new Date(Date.now() + d * 86_400_000)
}

function revalidateDeals() {
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/empresa')
  revalidatePath('/dashboard/closer')
}

function cleanNumber(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

// Nome do badge a partir do nível (só o rótulo; nunca identidade). null se o módulo estiver desligado.
async function badgeNamer() {
  const { tiers } = await loadBadgeSettings()
  return (side: 'COMPANY' | 'CLOSER', level: number | null | undefined) =>
    level ? tiers.find(t => t.side === side && t.level === level)?.name ?? null : null
}

// 1. Mesas criadas pelo usuário logado (Minhas Mesas)
export async function getDealsByUser(_userId?: string) {
  try {
    const user = await requireUser()
    const deals = await prisma.deal.findMany({
      where: { createdById: user.id },
      include: {
        organization: { select: { name: true, enabledModules: true } },
        createdBy: { select: { name: true, email: true } },
        feeSnapshot: true,
        closer: { select: { badge: { select: { level: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    })
    return { success: true, data: await withEmpresaBadges(deals) }
  } catch (error) {
    console.error('Erro ao buscar mesas do usuário:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar suas mesas de negociação.') }
  }
}

type WithBadges = { organization: { enabledModules: string[] } & Record<string, unknown>; closer: { badge: { level: number } | null } | null }
// Empresa vê o badge do Closer (nunca quem é) e esconde detalhes internos de módulos.
async function withEmpresaBadges<T extends WithBadges>(deals: T[]) {
  const nameOf = await badgeNamer()
  return deals.map(({ closer, organization, ...d }) => {
    const { enabledModules, ...org } = organization
    return { ...d, organization: org, closerBadge: isBadgesEnabled(enabledModules) ? nameOf('CLOSER', closer?.badge?.level) : null }
  })
}

// 2. Mesas de uma Organização (somente membros)
export async function getDealsByOrganization(organizationId: string) {
  try {
    const user = await requireUser()
    if (!(await isOrgMember(user.id, organizationId))) {
      return { success: false, error: 'Você não tem acesso a esta empresa.' }
    }
    const deals = await prisma.deal.findMany({
      where: { organizationId },
      include: {
        createdBy: { select: { name: true, email: true } },
        organization: { select: { enabledModules: true } },
        feeSnapshot: true,
        closer: { select: { badge: { select: { level: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    })
    return { success: true, data: await withEmpresaBadges(deals) }
  } catch (error) {
    console.error('Erro ao buscar deals:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar negociações.') }
  }
}

// 3. Pool de mesas (Cockpit do Closer) — somente negociadores
export async function getAllDeals() {
  try {
    await requireCloser()
    // Duplo-Cego: o Closer vê só o perfil qualificado da empresa (nunca nome nem autor) e o badge dela.
    // Rascunhos ainda não foram abertos para os Closers.
    const deals = await prisma.deal.findMany({
      where: { status: { not: DealStatus.DRAFT } },
      include: {
        organization: {
          select: {
            segmentoEmpresa: true, faturamentoAnual: true, gastoComprasAno: true, escopoMercado: true, categoriasPraticadas: true,
            enabledModules: true, badge: { select: { level: true } },
          },
        },
        feeSnapshot: true,
      },
      orderBy: { createdAt: 'desc' },
    })
    const nameOf = await badgeNamer()
    const data = deals.map(({ organization, ...d }) => {
      const { enabledModules, badge, ...perfil } = organization
      return { ...d, organization: perfil, companyBadge: isBadgesEnabled(enabledModules) ? nameOf('COMPANY', badge?.level) : null }
    })
    return { success: true, data }
  } catch (error) {
    console.error('Erro ao buscar todas as negociações:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar mesas ativas.') }
  }
}

// 4. Criar uma nova mesa de negociação (usuário logado, na empresa dele)
// O saving começa em zero: só vira economia real quando há proposta aprovada.
// O preço alvo fica em currentValue.
export async function createDeal(data: CreateDealDTO) {
  try {
    const user = await requireUser()
    const title = data.title?.trim()
    if (!title) return { success: false, error: 'Informe o produto ou serviço da mesa.' }

    const organizationId = await resolveUserOrgId(user, data.organizationId)
    const baselineUnit = cleanNumber(data.targetValue)
    const goalUnit = cleanNumber(data.currentValue)
    if (baselineUnit <= 0) return { success: false, error: 'Informe o preço que você paga hoje.' }
    if (goalUnit > 0 && goalUnit >= baselineUnit) {
      return { success: false, error: 'O preço alvo deve ser menor que o preço atual.' }
    }
    const qty = data.quantity && data.quantity > 0 ? Math.floor(data.quantity) : 1

    let costBreakdownId: string | null = null
    if (data.costBreakdownId) {
      const b = await prisma.costBreakdown.findUnique({ where: { id: data.costBreakdownId }, select: { organizationId: true } })
      if (!b || b.organizationId !== organizationId) return { success: false, error: 'Análise de custo não encontrada nesta empresa.' }
      costBreakdownId = data.costBreakdownId
    }

    const newDeal = await prisma.deal.create({
      data: {
        title: title.slice(0, 200),
        description: data.description?.slice(0, 2000),
        quantity: qty,
        targetValue: baselineUnit,
        currentValue: goalUnit > 0 ? goalUnit : baselineUnit,
        savingValue: 0,
        status: data.draft ? DealStatus.DRAFT : DealStatus.IN_NEGOTIATION,
        dueDate: dueDateFromDays(data.dueInDays),
        costBreakdownId,
        organizationId,
        createdById: user.id,
      },
    })
    await logRound(newDeal.id, 'ABERTURA', 'EMPRESA', user.id, goalUnit > 0 ? goalUnit : null,
      data.draft ? 'Mesa salva como rascunho.' : 'Mesa aberta para os Closers.')

    revalidateDeals()
    return { success: true, data: newDeal }
  } catch (error: unknown) {
    console.error('Erro ao criar deal:', error)
    return { success: false, error: authErrorMessage(error, 'Falha ao registrar negociação.') }
  }
}

// 4a. Abrir mesa a partir de uma análise do AI Breakdown.
// Preço atual = preço de venda da ficha; preço alvo = preço menos a redução de custo identificada.
export async function createDealFromBreakdown(input: {
  breakdownId: string
  quantity?: number
  dueInDays?: number
  targetUnitPrice?: number
  draft?: boolean
}) {
  try {
    const user = await requireUser()
    const b = await prisma.costBreakdown.findUnique({ where: { id: input.breakdownId } })
    if (!b || !(await isOrgMember(user.id, b.organizationId))) {
      return { success: false, error: 'Análise não encontrada.' }
    }
    const blocks = JSON.parse(b.blocksJson || '[]') as CalcBlock[]
    const suggestion = suggestTargetPrice({ sellingPrice: b.sellingPrice, blocks })
    const goal = input.targetUnitPrice && input.targetUnitPrice > 0 ? input.targetUnitPrice : suggestion.targetPrice
    if (!goal) return { success: false, error: suggestion.reason || 'Defina o preço alvo.' }

    const res = await createDeal({
      title: b.productName,
      description: `Aberta a partir da análise de custo "${b.productName}".`,
      quantity: input.quantity,
      targetValue: b.sellingPrice,
      currentValue: goal,
      dueInDays: input.dueInDays,
      draft: input.draft,
      costBreakdownId: b.id,
    })
    if (!res.success) return { success: false, error: res.error, data: undefined }
    return { success: true, error: undefined, data: res.data }
  } catch (error) {
    console.error('Erro ao abrir mesa pela análise:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao abrir a mesa.') }
  }
}

// 4b. Demanda enviada pelo funil público (/empresa)
// Logado: vira uma mesa da empresa do usuário. Visitante: entra como lead (DRAFT)
// numa organização interna de leads, sem criar usuários ou empresas a partir do navegador.
const LEADS_ORG_SLUG = 'leads-publicos'
const LEADS_USER_EMAIL = 'leads@deuacordo.com'

export async function submitPublicDemand(data: CreateDealDTO) {
  try {
    const user = await getOptionalUser()
    if (user) return createDeal(data)

    const title = data.title?.trim()
    if (!title) return { success: false, error: 'Informe o produto ou serviço.' }

    const org = await prisma.organization.upsert({
      where: { slug: LEADS_ORG_SLUG },
      update: {},
      create: { name: 'Leads públicos', slug: LEADS_ORG_SLUG },
    })
    const leadUser = await prisma.user.upsert({
      where: { email: LEADS_USER_EMAIL },
      update: {},
      create: { email: LEADS_USER_EMAIL, name: 'Leads do site', role: Role.ADMIN },
    })

    const targetUnit = cleanNumber(data.targetValue)
    const currentUnit = cleanNumber(data.currentValue)
    const qty = data.quantity && data.quantity > 0 ? Math.floor(data.quantity) : 1

    const deal = await prisma.deal.create({
      data: {
        title: title.slice(0, 200),
        description: data.description?.slice(0, 2000),
        quantity: qty,
        targetValue: targetUnit,
        currentValue: currentUnit,
        savingValue: 0,
        status: DealStatus.DRAFT,
        organizationId: org.id,
        createdById: leadUser.id,
      },
    })

    revalidatePath('/dashboard/closer')
    return { success: true, data: { id: deal.id }, error: undefined }
  } catch (error) {
    console.error('Erro ao registrar demanda pública:', error)
    return { success: false, error: 'Erro ao enviar solicitação. Tente novamente.' }
  }
}

// 5. Submeter proposta (somente negociadores)
export async function submeterProposta(dealId: string, proposedUnitPrice: number) {
  try {
    const closerUser = await requireCloser()
    if (!Number.isFinite(proposedUnitPrice) || proposedUnitPrice <= 0) {
      return { success: false, error: 'Informe um valor unitário válido.' }
    }

    const currentDeal = await prisma.deal.findUnique({ where: { id: dealId } })
    if (!currentDeal) return { success: false, error: 'Mesa não encontrada.' }
    if (currentDeal.status !== DealStatus.IN_NEGOTIATION && currentDeal.status !== DealStatus.DRAFT) {
      return { success: false, error: 'Esta mesa não está aberta para propostas.' }
    }

    const qty = currentDeal.quantity || 1
    const targetUnit = currentDeal.targetValue ?? 0

    if (proposedUnitPrice >= targetUnit) {
      return { success: false, error: 'O valor unitário negociado deve ser menor que o valor pago atualmente.' }
    }

    const totalTarget = targetUnit * qty
    const totalProposed = proposedUnitPrice * qty
    const totalSaving = totalTarget - totalProposed
    const percentualSaving = (totalSaving / totalTarget) * 100

    if (percentualSaving < 3) {
      return { success: false, error: `O saving de ${percentualSaving.toFixed(1)}% é inferior ao mínimo de 3% necessário para a mesa.` }
    }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: {
        currentValue: proposedUnitPrice,
        savingValue: totalSaving,
        status: DealStatus.PENDING_APPROVAL,
        // O primeiro closer a propor fica registrado na mesa (base dos badges do closer).
        ...(currentDeal.closerId ? {} : { closerId: closerUser.id }),
      },
    })
    await logRound(dealId, 'PROPOSTA', 'CLOSER', closerUser.id, proposedUnitPrice,
      `Saving de ${percentualSaving.toFixed(1)}% sobre o preço atual.`)

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao submeter proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar proposta.') }
  }
}

// Somente membros da empresa dona da mesa podem agir sobre ela.
async function requireDealOwnerOrg(dealId: string) {
  const user = await requireUser()
  const deal = await prisma.deal.findUnique({ where: { id: dealId } })
  if (!deal) return { error: 'Mesa não encontrada.' as const }
  if (!(await isOrgMember(user.id, deal.organizationId))) {
    return { error: 'Você não tem acesso a esta mesa.' as const }
  }
  return { deal, user }
}

// 6. Publicar um rascunho para os Closers
export async function publicarMesa(dealId: string) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    if (check.deal.status !== DealStatus.DRAFT) {
      return { success: false, error: 'Só rascunhos podem ser publicados.' }
    }
    const updated = await prisma.deal.update({ where: { id: dealId }, data: { status: DealStatus.IN_NEGOTIATION } })
    await logRound(dealId, 'PUBLICADA', 'EMPRESA', check.user.id, null, 'Mesa aberta para os Closers.')
    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao publicar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao publicar a mesa.') }
  }
}

// 7. Aprovar Saving
export async function aprovarSaving(dealId: string) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    if (check.deal.status !== DealStatus.PENDING_APPROVAL) {
      return { success: false, error: 'Só é possível aprovar mesas aguardando aprovação.' }
    }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: { status: DealStatus.APPROVED, approvedAt: new Date() },
    })
    // Congela fee e split da mesa (snapshot imutável) e recalcula badges se o módulo estiver ligado.
    await freezeFeeAndRecalc(dealId)
    await logRound(dealId, 'APROVADA', 'EMPRESA', check.user.id, check.deal.currentValue, 'Proposta aprovada pela empresa.')

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao aprovar saving:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao aprovar o saving da mesa.') }
  }
}

// 8. Contraproposta: a empresa recusa a proposta e a mesa volta para negociação
export async function contraproporMesa(dealId: string, input: { note?: string; counterUnitPrice?: number }) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    const { deal, user } = check
    if (deal.status !== DealStatus.PENDING_APPROVAL) {
      return { success: false, error: 'Só é possível contrapropor quando há uma proposta aguardando aprovação.' }
    }
    const note = input.note?.trim()
    const counter = input.counterUnitPrice
    if (!note && !(counter && counter > 0)) {
      return { success: false, error: 'Explique o motivo ou informe um preço de contraproposta.' }
    }
    if (counter !== undefined && counter !== null && counter > 0 && counter >= (deal.targetValue ?? Infinity)) {
      return { success: false, error: 'A contraproposta deve ser menor que o preço pago hoje.' }
    }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: {
        status: DealStatus.IN_NEGOTIATION,
        savingValue: 0,
        currentValue: counter && counter > 0 ? counter : deal.currentValue,
      },
    })
    await logRound(dealId, 'CONTRAPROPOSTA', 'EMPRESA', user.id, counter && counter > 0 ? counter : null, note || 'Proposta recusada.')

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro na contraproposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao enviar a contraproposta.') }
  }
}

// 9. Cancelar mesa (motivo obrigatório; mesa concluída não pode ser cancelada)
export async function cancelarMesa(dealId: string, reason: string) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    const { deal, user } = check
    if (deal.status === DealStatus.APPROVED || deal.status === DealStatus.COMPLETED) {
      return { success: false, error: 'Uma mesa concluída não pode ser cancelada.' }
    }
    if (deal.status === DealStatus.REJECTED) return { success: false, error: 'A mesa já está cancelada.' }
    const motivo = reason?.trim()
    if (!motivo || motivo.length < 3) return { success: false, error: 'Informe o motivo do cancelamento.' }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: { status: DealStatus.REJECTED, closedReason: motivo.slice(0, 500), savingValue: 0 },
    })
    await logRound(dealId, 'CANCELADA', 'EMPRESA', user.id, null, motivo)

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao cancelar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao cancelar mesa.') }
  }
}

// 10. Ajustar o prazo de uma mesa aberta
export async function definirPrazo(dealId: string, days: number) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    const open: DealStatus[] = [DealStatus.DRAFT, DealStatus.IN_NEGOTIATION, DealStatus.PENDING_APPROVAL]
    if (!open.includes(check.deal.status)) return { success: false, error: 'Esta mesa já foi encerrada.' }
    const dueDate = dueDateFromDays(days)
    if (!dueDate) return { success: false, error: 'Informe um prazo válido em dias.' }
    const updated = await prisma.deal.update({ where: { id: dealId }, data: { dueDate } })
    await logRound(dealId, 'NOTA', 'EMPRESA', check.user.id, null, `Prazo ajustado para ${Math.min(Math.max(Math.floor(days), 1), 120)} dia(s).`)
    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao definir prazo:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao ajustar o prazo.') }
  }
}

// 11. Nota na linha do tempo da mesa (empresa dona ou Closer)
export async function registrarNota(dealId: string, note: string) {
  try {
    const user = await requireUser()
    const text = note?.trim()
    if (!text) return { success: false, error: 'Escreva a nota.' }
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { organizationId: true } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    const member = await isOrgMember(user.id, deal.organizationId)
    if (!member && !isCloser(user)) return { success: false, error: 'Você não tem acesso a esta mesa.' }
    await logRound(dealId, 'NOTA', member ? 'EMPRESA' : 'CLOSER', user.id, null, text)
    return { success: true }
  } catch (error) {
    console.error('Erro ao registrar nota:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar a nota.') }
  }
}

// 12. Histórico da mesa (empresa dona ou Closer). Não expõe nomes: só o papel de quem agiu.
export async function getDealRounds(dealId: string) {
  try {
    const user = await requireUser()
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { organizationId: true } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    if (!(await isOrgMember(user.id, deal.organizationId)) && !isCloser(user)) {
      return { success: false, error: 'Você não tem acesso a esta mesa.' }
    }
    const rounds = await prisma.dealRound.findMany({
      where: { dealId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, kind: true, authorRole: true, unitPrice: true, note: true, createdAt: true },
    })
    return { success: true, data: rounds }
  } catch (error) {
    console.error('Erro ao carregar histórico:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar o histórico da mesa.') }
  }
}
