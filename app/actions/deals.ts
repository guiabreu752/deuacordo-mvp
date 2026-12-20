'use server'

import { prisma } from '@/lib/prisma'
import { DealStatus, Role, type Prisma } from '@prisma/client'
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
import { closerCapacity, feeViews, freezeFeeAndRecalc, isBadgesEnabled, loadBadgeSettings } from '@/lib/badges/server'
import { actorFor, canDo, checkProposal, rankProposals, statusAfterProposals, type Actor } from '@/lib/deal-state'
import { notify, orgMemberIds } from '@/lib/notifications'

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

// Visão da empresa. Na disputa, a mesa mostra a MELHOR proposta ativa como proposta atual;
// o alvo da empresa continua guardado (alvoValue). O negociador nunca é identificado, só o badge.
const EMPRESA_INCLUDE = {
  createdBy: { select: { name: true, email: true } },
  organization: { select: { name: true, enabledModules: true } },
  feeSnapshot: true,
  proposals: { where: { status: 'ATIVA' }, select: { unitPrice: true, updatedAt: true }, orderBy: { unitPrice: 'asc' } },
} satisfies Prisma.DealInclude

type EmpresaRow = Prisma.DealGetPayload<{ include: typeof EMPRESA_INCLUDE }>

async function empresaView(deals: EmpresaRow[]) {
  const rows = deals.map(d => {
    const melhor = d.proposals[0]?.unitPrice ?? null
    const pendente = d.status === DealStatus.PENDING_APPROVAL && melhor !== null
    const qty = d.quantity || 1
    return {
      ...d,
      alvoValue: d.status === DealStatus.APPROVED ? null : d.currentValue,
      currentValue: pendente ? melhor : d.currentValue,
      savingValue: pendente ? Math.max(0, ((d.targetValue ?? 0) - melhor!) * qty) : d.savingValue,
    }
  })
  const mods = new Map(rows.map(d => [d.organizationId, d.organization.enabledModules]))
  const fees = await feeViews(rows, mods)
  return rows.map(({ organization, closerId, proposals, ...d }) => {
    const fee = fees.get(d.id)!
    return {
      ...d,
      organization: { name: organization.name },
      fee,
      propostasAtivas: proposals.length,
      closerBadge: closerId ? fee.closerBadge : null,
    }
  })
}

// 1. Mesas criadas pelo usuário logado (Minhas Mesas)
export async function getDealsByUser(_userId?: string) {
  try {
    const user = await requireUser()
    const deals = await prisma.deal.findMany({ where: { createdById: user.id }, include: EMPRESA_INCLUDE, orderBy: { createdAt: 'desc' } })
    return { success: true, data: await empresaView(deals) }
  } catch (error) {
    console.error('Erro ao buscar mesas do usuário:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar suas mesas de negociação.') }
  }
}

// 2. Mesas de uma Organização (somente membros)
export async function getDealsByOrganization(organizationId: string) {
  try {
    const user = await requireUser()
    if (!(await isOrgMember(user.id, organizationId))) {
      return { success: false, error: 'Você não tem acesso a esta empresa.' }
    }
    const deals = await prisma.deal.findMany({ where: { organizationId }, include: EMPRESA_INCLUDE, orderBy: { createdAt: 'desc' } })
    return { success: true, data: await empresaView(deals) }
  } catch (error) {
    console.error('Erro ao buscar deals:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar negociações.') }
  }
}

// 2b. Propostas da disputa, para a empresa decidir. Ranking pelo menor preço; o Closer aparece só pelo badge.
export async function getDealProposals(dealId: string) {
  try {
    const user = await requireUser()
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, include: { organization: { select: { enabledModules: true } } } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    if (!(await isOrgMember(user.id, deal.organizationId))) return { success: false, error: 'Você não tem acesso a esta mesa.' }
    const list = await prisma.dealProposal.findMany({
      where: { dealId, status: { in: ['ATIVA', 'VENCEDORA'] } },
      select: { id: true, closerId: true, unitPrice: true, note: true, status: true, updatedAt: true },
    })
    const fakeDeals = list.map(p => ({
      id: p.id, status: 'PENDING_APPROVAL', organizationId: deal.organizationId, closerId: p.closerId,
      savingValue: null, currentValue: p.unitPrice, targetValue: deal.targetValue, quantity: deal.quantity,
    }))
    const fees = await feeViews(fakeDeals, new Map([[deal.organizationId, deal.organization.enabledModules]]))
    const data = rankProposals(list).map(({ closerId: _c, ...p }) => {
      const f = fees.get(p.id)!
      return {
        ...p,
        closerBadge: f.closerBadge,
        dealValue: f.dealValue, feePct: f.feePct, feeValue: f.feeValue, totalToPay: f.totalToPay,
        saving: f.saving, netValue: f.netValue,
        savingPct: deal.targetValue ? ((deal.targetValue - p.unitPrice) / deal.targetValue) * 100 : 0,
      }
    })
    return { success: true, data }
  } catch (error) {
    console.error('Erro ao carregar propostas:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar as propostas.') }
  }
}

// 3. Pool do Closer. Duplo-Cego: só o perfil qualificado e o badge da empresa.
// Disputa às cegas: o closer vê a própria proposta, nunca a dos outros, o alvo da empresa ou quantos disputam.
export async function getAllDeals() {
  try {
    const user = await requireCloser()
    const myOrgs = (await prisma.usersOnOrganizations.findMany({ where: { userId: user.id }, select: { organizationId: true } })).map(o => o.organizationId)
    const deals = await prisma.deal.findMany({
      where: {
        organizationId: { notIn: myOrgs },
        OR: [
          { status: { in: [DealStatus.IN_NEGOTIATION, DealStatus.PENDING_APPROVAL] } },
          { proposals: { some: { closerId: user.id } } },
        ],
      },
      include: {
        organization: {
          select: {
            segmentoEmpresa: true, faturamentoAnual: true, gastoComprasAno: true, escopoMercado: true, categoriasPraticadas: true,
            enabledModules: true,
          },
        },
        proposals: { where: { closerId: user.id }, select: { unitPrice: true, note: true, status: true, updatedAt: true } },
        feeSnapshot: true,
      },
      orderBy: { createdAt: 'desc' },
    })
    const mods = new Map(deals.map(d => [d.organizationId, d.organization.enabledModules]))
    // Estimativa pelo preço da própria proposta (ou pelo preço de hoje, sem proposta) e com o badge de quem olha.
    const fees = await feeViews(deals.map(d => {
      const mine = d.proposals[0]
      const venceu = mine?.status === 'VENCEDORA'
      return {
        id: d.id, organizationId: d.organizationId, closerId: venceu ? user.id : null, savingValue: null,
        status: mine ? 'PENDING_APPROVAL' : 'IN_NEGOTIATION',
        currentValue: mine?.unitPrice ?? null, targetValue: d.targetValue, quantity: d.quantity,
        feeSnapshot: venceu ? d.feeSnapshot : null,
      }
    }), mods, user.id)
    const companyBadges = await prisma.userBadge.findMany({ where: { organizationId: { in: [...new Set(deals.map(d => d.organizationId))] } }, select: { organizationId: true, level: true } })
    const { tiers } = await loadBadgeSettings()
    const badgeName = (orgId: string) => {
      const lvl = companyBadges.find(b => b.organizationId === orgId)?.level ?? 1
      return tiers.find(t => t.side === 'COMPANY' && t.level === lvl)?.name ?? null
    }
    const cap = await closerCapacity(user.id)
    // Badge premium: closer a partir do nível configurado vê o alvo da empresa nas mesas em disputa.
    const { config } = await loadBadgeSettings()
    const meuNivel = (await prisma.userBadge.findUnique({ where: { userId: user.id }, select: { level: true } }))?.level ?? 1
    const veAlvo = meuNivel >= config.targetVisibleFromLevel
    const premiumNome = tiers.find(t => t.side === 'CLOSER' && t.level === config.targetVisibleFromLevel)?.name ?? 'premium'
    const data = deals.map(d => {
      const { enabledModules, ...perfil } = d.organization
      const mine = d.proposals[0] ?? null
      const fee = fees.get(d.id)!
      const encerrada = d.status === DealStatus.APPROVED || d.status === DealStatus.REJECTED || d.status === DealStatus.COMPLETED
      return {
        id: d.id, title: d.title, description: d.description, quantity: d.quantity, targetValue: d.targetValue,
        dueDate: d.dueDate, createdAt: d.createdAt,
        status: d.status,
        organization: perfil,
        companyBadge: isBadgesEnabled(enabledModules) ? badgeName(d.organizationId) : null,
        minhaProposta: mine,
        alvo: veAlvo && (d.status === DealStatus.IN_NEGOTIATION || d.status === DealStatus.PENDING_APPROVAL) && d.currentValue && d.currentValue < (d.targetValue ?? 0) ? d.currentValue : null,
        resultado: !mine ? 'SEM_PROPOSTA' : mine.status === 'VENCEDORA' ? 'VENCEU' : encerrada && mine.status !== 'RETIRADA' ? 'NAO_ESCOLHIDA' : mine.status,
        fee: { basis: fee.basis, dealValue: fee.dealValue, feePct: fee.feePct, feeValue: fee.feeValue, closerSharePct: fee.closerSharePct, closerValue: fee.closerValue, frozen: fee.frozen },
      }
    })
    const ativas = data.filter(d => d.minhaProposta?.status === 'ATIVA' && (d.status === 'IN_NEGOTIATION' || d.status === 'PENDING_APPROVAL')).length
    return { success: true, data, capacity: { max: cap.max, used: ativas, tierName: cap.tierName }, alvo: { visivel: veAlvo, aPartirDe: premiumNome } }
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

// ---------- Núcleo: contexto da mesa e transição segura ----------

type Ctx = {
  user: Awaited<ReturnType<typeof requireUser>>
  deal: NonNullable<Awaited<ReturnType<typeof prisma.deal.findUnique>>>
  actor: Actor | null
}

async function loadCtx(dealId: string): Promise<Ctx | { error: string }> {
  const user = await requireUser()
  const deal = await prisma.deal.findUnique({ where: { id: dealId } })
  if (!deal) return { error: 'Mesa não encontrada.' }
  const isMember = await isOrgMember(user.id, deal.organizationId)
  return { user, deal, actor: actorFor({ isMember, isCloser: isCloser(user) }) }
}

/** Aplica a mudança só se a mesa ainda estiver no status lido. False = alguém mudou antes. */
async function transition(dealId: string, from: DealStatus | DealStatus[], data: Prisma.DealUncheckedUpdateManyInput) {
  const r = await prisma.deal.updateMany({ where: { id: dealId, status: Array.isArray(from) ? { in: from } : from }, data })
  return r.count === 1
}

const STALE = 'A mesa mudou enquanto você agia. Atualize a página e tente de novo.'
const EM_DISPUTA = [DealStatus.IN_NEGOTIATION, DealStatus.PENDING_APPROVAL]
const moeda = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

class StaleError extends Error {}

/** Recalcula o status pela quantidade de propostas ativas (dentro da transação). */
async function syncStatus(tx: Prisma.TransactionClient, dealId: string) {
  const ativas = await tx.dealProposal.count({ where: { dealId, status: 'ATIVA' } })
  const deal = await tx.deal.findUnique({ where: { id: dealId }, select: { status: true } })
  if (!deal) return
  const next = statusAfterProposals(deal.status, ativas)
  if (next !== deal.status) await tx.deal.update({ where: { id: dealId }, data: { status: next as DealStatus } })
}

async function participantes(dealId: string, statuses = ['ATIVA']) {
  const rows = await prisma.dealProposal.findMany({ where: { dealId, status: { in: statuses } }, select: { closerId: true } })
  return rows.map(r => r.closerId)
}

// 5. Proposta na disputa. O closer entra na mesa ao propor; pode melhorar a própria proposta até a aprovação.
export async function submeterProposta(dealId: string, proposedUnitPrice: number, note?: string) {
  try {
    const user = await requireCloser()
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor } = ctx
    if (actor === 'EMPRESA') return { success: false, error: 'Você não pode negociar uma mesa da sua própria empresa.' }
    const chk = canDo('PROPOSE', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }

    const p = checkProposal(deal.targetValue ?? 0, proposedUnitPrice, deal.quantity || 1)
    if (!p.ok) return { success: false, error: p.error }

    const existente = await prisma.dealProposal.findUnique({ where: { dealId_closerId: { dealId, closerId: user.id } } })
    const nova = !existente || existente.status !== 'ATIVA'
    if (nova) {
      const cap = await closerCapacity(user.id)
      const ativas = await prisma.dealProposal.count({ where: { closerId: user.id, status: 'ATIVA', deal: { status: { in: EM_DISPUTA } } } })
      if (ativas >= cap.max) {
        return { success: false, error: `Seu badge ${cap.tierName} permite ${cap.max} disputas abertas ao mesmo tempo. Aguarde um resultado ou retire uma proposta.` }
      }
    }

    await prisma.$transaction(async tx => {
      const ok = await tx.deal.updateMany({ where: { id: dealId, status: { in: EM_DISPUTA } }, data: { updatedAt: new Date() } })
      if (ok.count !== 1) throw new StaleError()
      await tx.dealProposal.upsert({
        where: { dealId_closerId: { dealId, closerId: user.id } },
        create: { dealId, closerId: user.id, unitPrice: proposedUnitPrice, note: note?.trim().slice(0, 1000) || null },
        update: { unitPrice: proposedUnitPrice, note: note?.trim().slice(0, 1000) || null, status: 'ATIVA' },
      })
      await syncStatus(tx, dealId)
    })

    await logRound(dealId, 'PROPOSTA', 'CLOSER', user.id, proposedUnitPrice, `${nova ? 'Proposta enviada' : 'Proposta melhorada'}: saving de ${p.savingPct.toFixed(1)}%.${note?.trim() ? ` ${note.trim()}` : ''}`)
    await notify(await orgMemberIds(deal.organizationId), 'PROPOSTA', `${nova ? 'Nova proposta' : 'Proposta melhorada'} em "${deal.title}"`,
      `Um negociador ofereceu ${moeda(proposedUnitPrice)} por unidade (saving de ${p.savingPct.toFixed(1)}%). Compare as propostas no Deal Desk.`)
    revalidateDeals()
    return { success: true, data: { savingValue: p.saving, savingPct: p.savingPct } }
  } catch (error) {
    if (error instanceof StaleError) return { success: false, error: 'Esta mesa não está mais recebendo propostas.' }
    console.error('Erro ao submeter proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar proposta.') }
  }
}

// 6. Closer retira a própria proposta (antes da decisão da empresa).
export async function retirarProposta(dealId: string) {
  try {
    const user = await requireCloser()
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('WITHDRAW', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    await prisma.$transaction(async tx => {
      const r = await tx.dealProposal.updateMany({ where: { dealId, closerId: user.id, status: 'ATIVA' }, data: { status: 'RETIRADA' } })
      if (r.count !== 1) throw new StaleError()
      await syncStatus(tx, dealId)
    })
    await logRound(dealId, 'NOTA', 'CLOSER', user.id, null, 'Um negociador retirou a proposta.')
    await notify(await orgMemberIds(ctx.deal.organizationId), 'PROPOSTA', `Uma proposta foi retirada em "${ctx.deal.title}"`, 'Um negociador saiu da disputa.')
    revalidateDeals()
    return { success: true }
  } catch (error) {
    if (error instanceof StaleError) return { success: false, error: 'Você não tem proposta ativa nesta mesa.' }
    console.error('Erro ao retirar proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao retirar a proposta.') }
  }
}

// 7. Publicar um rascunho para os Closers
export async function publicarMesa(dealId: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('PUBLISH', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    if (!(ctx.deal.targetValue && ctx.deal.targetValue > 0)) return { success: false, error: 'Defina o preço atual antes de publicar.' }
    const ok = await transition(dealId, DealStatus.DRAFT, { status: DealStatus.IN_NEGOTIATION })
    if (!ok) return { success: false, error: STALE }
    await logRound(dealId, 'PUBLICADA', 'EMPRESA', ctx.user.id, null, 'Mesa aberta para a disputa.')
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao publicar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao publicar a mesa.') }
  }
}

// 8. Aprovar uma proposta da disputa: ela vence, as outras perdem (sem ver o preço vencedor).
// O fee e a comissão ficam congelados; a comissão entra retida na carteira do vencedor.
export async function aprovarProposta(dealId: string, proposalId: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('APPROVE', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const prop = await prisma.dealProposal.findUnique({ where: { id: proposalId } })
    if (!prop || prop.dealId !== dealId || prop.status !== 'ATIVA') return { success: false, error: 'Esta proposta não está mais disponível.' }
    const p = checkProposal(deal.targetValue ?? 0, prop.unitPrice, deal.quantity || 1, 0)
    if (!p.ok) return { success: false, error: 'Esta proposta é inválida.' }

    await prisma.$transaction(async tx => {
      const ok = await tx.deal.updateMany({
        where: { id: dealId, status: DealStatus.PENDING_APPROVAL },
        data: { status: DealStatus.APPROVED, approvedAt: new Date(), closerId: prop.closerId, currentValue: prop.unitPrice, savingValue: p.saving },
      })
      if (ok.count !== 1) throw new StaleError()
      const won = await tx.dealProposal.updateMany({ where: { id: proposalId, status: 'ATIVA' }, data: { status: 'VENCEDORA' } })
      if (won.count !== 1) throw new StaleError()
      await tx.dealProposal.updateMany({ where: { dealId, status: 'ATIVA' }, data: { status: 'NAO_ESCOLHIDA' } })
    })

    await freezeFeeAndRecalc(dealId)
    await logRound(dealId, 'APROVADA', 'EMPRESA', user.id, prop.unitPrice, 'Proposta escolhida pela empresa.')
    const [snap, payout] = await Promise.all([
      prisma.dealFeeSnapshot.findUnique({ where: { dealId } }),
      prisma.commissionPayout.findUnique({ where: { dealId } }),
    ])
    await notify([prop.closerId], 'APROVADA', `Você venceu a disputa em "${deal.title}"`,
      snap ? `Comissão de ${moeda(snap.closerValue)}${payout ? `, liberada em ${payout.availableAt.toLocaleDateString('pt-BR')}. Você pode antecipar na sua carteira.` : '.'}` : 'A empresa escolheu sua proposta.')
    const perdedores = (await participantes(dealId, ['NAO_ESCOLHIDA'])).filter(id => id !== prop.closerId)
    await notify(perdedores, 'CANCELADA', `Disputa encerrada em "${deal.title}"`, 'A empresa escolheu outra proposta. Continue participando de novas mesas.')
    revalidateDeals()
    return { success: true, data: { feeSnapshot: snap } }
  } catch (error) {
    if (error instanceof StaleError) return { success: false, error: STALE }
    console.error('Erro ao aprovar proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao aprovar a proposta.') }
  }
}

/** Atalho: aprova a melhor proposta ativa. */
export async function aprovarSaving(dealId: string) {
  const best = await prisma.dealProposal.findFirst({ where: { dealId, status: 'ATIVA' }, orderBy: [{ unitPrice: 'asc' }, { updatedAt: 'asc' }] })
  if (!best) return { success: false, error: 'Não há proposta ativa nesta mesa.' }
  return aprovarProposta(dealId, best.id)
}

// 9. Nova rodada: a empresa pede que todos os participantes melhorem. Ninguém vê a proposta do outro.
export async function contraproporMesa(dealId: string, input: { note?: string; counterUnitPrice?: number }) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('COUNTER', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const note = input.note?.trim()
    const counter = input.counterUnitPrice && input.counterUnitPrice > 0 ? input.counterUnitPrice : null
    if (!note && !counter) return { success: false, error: 'Explique o que espera ou informe um preço de referência.' }
    if (counter && counter >= (deal.targetValue ?? Infinity)) return { success: false, error: 'O preço de referência deve ser menor que o preço pago hoje.' }
    await logRound(dealId, 'CONTRAPROPOSTA', 'EMPRESA', user.id, counter, note || 'Nova rodada aberta.')
    await notify(await participantes(dealId), 'CONTRAPROPOSTA', `Nova rodada em "${deal.title}"`,
      `A empresa pediu propostas melhores.${counter ? ` Referência: ${moeda(counter)} por unidade.` : ''} ${note ?? ''}`.trim())
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro na nova rodada:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao abrir nova rodada.') }
  }
}

// 10. Cancelar mesa (motivo obrigatório). Participantes são avisados.
export async function cancelarMesa(dealId: string, reason: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('CANCEL', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const motivo = reason?.trim()
    if (!motivo || motivo.length < 3) return { success: false, error: 'Informe o motivo do cancelamento.' }
    const quem = await participantes(dealId)
    const ok = await transition(dealId, deal.status, { status: DealStatus.REJECTED, closedReason: motivo.slice(0, 500), savingValue: 0 })
    if (!ok) return { success: false, error: STALE }
    await prisma.dealProposal.updateMany({ where: { dealId, status: 'ATIVA' }, data: { status: 'NAO_ESCOLHIDA' } })
    await logRound(dealId, 'CANCELADA', 'EMPRESA', user.id, null, motivo)
    await notify(quem, 'CANCELADA', `Mesa "${deal.title}" cancelada`, `Motivo: ${motivo}`)
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao cancelar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao cancelar mesa.') }
  }
}

// 11a. Ajustar o prazo de uma mesa aberta
export async function definirPrazo(dealId: string, days: number) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('SET_DUE', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const dueDate = dueDateFromDays(days)
    if (!dueDate) return { success: false, error: 'Informe um prazo válido em dias.' }
    const ok = await transition(dealId, ctx.deal.status, { dueDate })
    if (!ok) return { success: false, error: STALE }
    await logRound(dealId, 'NOTA', 'EMPRESA', ctx.user.id, null, `Prazo ajustado para ${Math.min(Math.max(Math.floor(days), 1), 120)} dia(s).`)
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao definir prazo:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao ajustar o prazo.') }
  }
}

// 11b. Nota: da empresa vai para todos os participantes; do closer, só para a empresa.
export async function registrarNota(dealId: string, note: string) {
  try {
    const text = note?.trim()
    if (!text) return { success: false, error: 'Escreva a nota.' }
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('NOTE', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    if (ctx.actor === 'CLOSER') {
      const minha = await prisma.dealProposal.findUnique({ where: { dealId_closerId: { dealId, closerId: ctx.user.id } } })
      if (!minha) return { success: false, error: 'Envie uma proposta para falar com a empresa.' }
    }
    await logRound(dealId, 'NOTA', ctx.actor === 'EMPRESA' ? 'EMPRESA' : 'CLOSER', ctx.user.id, null, text)
    const para = ctx.actor === 'EMPRESA' ? await participantes(dealId, ['ATIVA', 'VENCEDORA']) : await orgMemberIds(ctx.deal.organizationId)
    await notify(para, 'NOTA', `Nova nota em "${ctx.deal.title}"`, text.slice(0, 200))
    return { success: true }
  } catch (error) {
    console.error('Erro ao registrar nota:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar a nota.') }
  }
}

// 12. Histórico. Empresa vê tudo. Closer vê só o que é dele e os avisos públicos da empresa
// (nunca o alvo, a proposta dos outros ou os valores do fee).
export async function getDealRounds(dealId: string) {
  try {
    const user = await requireUser()
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { organizationId: true, closerId: true, status: true } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    const member = await isOrgMember(user.id, deal.organizationId)
    const select = { id: true, kind: true, authorRole: true, unitPrice: true, note: true, createdAt: true }
    if (member) {
      const rounds = await prisma.dealRound.findMany({ where: { dealId }, orderBy: { createdAt: 'asc' }, select })
      return { success: true, data: rounds }
    }
    if (!isCloser(user)) return { success: false, error: 'Você não tem acesso a esta mesa.' }
    const participa = await prisma.dealProposal.findUnique({ where: { dealId_closerId: { dealId, closerId: user.id } } })
    const aberta = deal.status === DealStatus.IN_NEGOTIATION || deal.status === DealStatus.PENDING_APPROVAL
    if (!participa && !aberta) return { success: false, error: 'Você não tem acesso a esta mesa.' }
    const rounds = await prisma.dealRound.findMany({
      where: {
        dealId,
        OR: [
          { createdById: user.id, authorRole: 'CLOSER' },
          { authorRole: 'EMPRESA', kind: { in: ['PUBLICADA', 'CONTRAPROPOSTA', 'NOTA', 'CANCELADA'] } },
          ...(deal.closerId === user.id ? [{ kind: 'APROVADA' }] : []),
        ],
      },
      orderBy: { createdAt: 'asc' },
      select,
    })
    return { success: true, data: rounds }
  } catch (error) {
    console.error('Erro ao carregar histórico:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar o histórico da mesa.') }
  }
}
