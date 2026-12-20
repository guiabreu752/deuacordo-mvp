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
import { closerCapacity, feeViews, freezeFeeAndRecalc, loadBadgeSettings } from '@/lib/badges/server'
import { actorFor, canDo, checkProposal, claimActive, claimAvailable, type Actor } from '@/lib/deal-state'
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

// Visão da empresa: fee pelos badges, situação do negociador (sem identidade) e nada de dados internos.
const EMPRESA_INCLUDE = {
  createdBy: { select: { name: true, email: true } },
  organization: { select: { name: true, enabledModules: true } },
  feeSnapshot: true,
} satisfies Prisma.DealInclude

type EmpresaRow = Prisma.DealGetPayload<{ include: typeof EMPRESA_INCLUDE }>

async function empresaView(deals: EmpresaRow[]) {
  const mods = new Map(deals.map(d => [d.organizationId, d.organization.enabledModules]))
  const fees = await feeViews(deals, mods)
  const now = new Date()
  return deals.map(({ organization, closerId, feeSnapshot, ...d }) => {
    const fee = fees.get(d.id)!
    const negociador = closerId
      ? (d.status === DealStatus.IN_NEGOTIATION && !claimActive(d.claimExpiresAt, now) ? 'RESERVA_VENCIDA' : 'ATRIBUIDO')
      : 'SEM_NEGOCIADOR'
    return {
      ...d,
      organization: { name: organization.name },
      feeSnapshot,
      fee,
      closerBadge: closerId ? fee.closerBadge : null,
      negociador,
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

// 3. Pool do Closer. Duplo-Cego: só o perfil qualificado e o badge da empresa, nunca nome nem autor.
// Mostra mesas abertas livres (ou com reserva vencida) e todas as mesas deste closer.
export async function getAllDeals() {
  try {
    const user = await requireCloser()
    const now = new Date()
    const myOrgs = (await prisma.usersOnOrganizations.findMany({ where: { userId: user.id }, select: { organizationId: true } })).map(o => o.organizationId)
    const deals = await prisma.deal.findMany({
      where: {
        organizationId: { notIn: myOrgs },
        OR: [
          { closerId: user.id, status: { not: DealStatus.DRAFT } },
          { status: DealStatus.IN_NEGOTIATION, OR: [{ closerId: null }, { claimExpiresAt: null }, { claimExpiresAt: { lte: now } }] },
        ],
      },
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
    const mods = new Map(deals.map(d => [d.organizationId, d.organization.enabledModules]))
    // Mesa de outro closer com reserva vencida: estimar com o badge de quem está olhando.
    const fees = await feeViews(deals.map(d => (d.closerId === user.id ? d : { ...d, closerId: null })), mods, user.id)
    const cap = await closerCapacity(user.id)
    const data = deals.map(({ organization, closerId, organizationId: _o, createdById: _c, feeSnapshot: _f, ...d }) => {
      const { enabledModules: _m, badge: _b, ...perfil } = organization
      const fee = fees.get(d.id)!
      const minha = closerId === user.id
      const reserva = minha && (d.status !== DealStatus.IN_NEGOTIATION || claimActive(d.claimExpiresAt, now)) ? 'SUA' : 'LIVRE'
      return {
        ...d,
        organization: perfil,
        companyBadge: fee.companyBadge,
        reserva,
        claimExpiresAt: reserva === 'SUA' ? d.claimExpiresAt : null,
        // O closer vê o valor do acordo, o fee e a parte dele; nunca a economia líquida da empresa.
        fee: { basis: fee.basis, dealValue: fee.dealValue, feePct: fee.feePct, feeValue: fee.feeValue, closerSharePct: fee.closerSharePct, closerValue: fee.closerValue, frozen: fee.frozen },
      }
    })
    const ativas = data.filter(d => d.reserva === 'SUA' && (d.status === 'IN_NEGOTIATION' || d.status === 'PENDING_APPROVAL')).length
    return { success: true, data, capacity: { max: cap.max, used: ativas, tierName: cap.tierName, claimHours: cap.claimHours } }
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
  actor: Actor
}

async function loadCtx(dealId: string): Promise<Ctx | { error: string }> {
  const user = await requireUser()
  const deal = await prisma.deal.findUnique({ where: { id: dealId } })
  if (!deal) return { error: 'Mesa não encontrada.' }
  const isMember = await isOrgMember(user.id, deal.organizationId)
  const actor = actorFor({ isMember, isCloser: isCloser(user), userId: user.id, closerId: deal.closerId, claimExpiresAt: deal.claimExpiresAt, status: deal.status })
  if (!actor) return { error: 'Você não tem acesso a esta mesa.' }
  return { user, deal, actor }
}

/**
 * Aplica a mudança só se a mesa ainda estiver no status lido (evita duas aprovações ou
 * proposta em cima de contraproposta). Devolve false se outra pessoa mudou a mesa antes.
 */
async function transition(dealId: string, from: DealStatus, data: Prisma.DealUncheckedUpdateManyInput) {
  const r = await prisma.deal.updateMany({ where: { id: dealId, status: from }, data })
  return r.count === 1
}

const STALE = 'A mesa mudou enquanto você agia. Atualize a página e tente de novo.'

// 5. Closer assume a mesa: exclusividade por algumas horas, limitada pela capacidade do badge.
export async function assumirMesa(dealId: string) {
  try {
    const user = await requireCloser()
    const deal = await prisma.deal.findUnique({ where: { id: dealId } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    if (await isOrgMember(user.id, deal.organizationId)) return { success: false, error: 'Você não pode negociar uma mesa da sua própria empresa.' }
    const now = new Date()
    if (!claimAvailable(deal, user.id, now)) {
      return { success: false, error: deal.status === DealStatus.IN_NEGOTIATION ? 'Outro negociador já está com esta mesa.' : 'Esta mesa não está aberta.' }
    }
    const cap = await closerCapacity(user.id)
    const ativas = await prisma.deal.count({
      where: {
        closerId: user.id, id: { not: dealId },
        OR: [{ status: DealStatus.PENDING_APPROVAL }, { status: DealStatus.IN_NEGOTIATION, claimExpiresAt: { gt: now } }],
      },
    })
    if (ativas >= cap.max) {
      return { success: false, error: `Seu badge ${cap.tierName} permite ${cap.max} mesas ao mesmo tempo. Conclua ou libere uma antes.` }
    }
    const expires = new Date(now.getTime() + cap.claimHours * 3_600_000)
    const renovando = deal.closerId === user.id
    // Condição extra: ninguém pegou a mesa entre a leitura e a gravação.
    const r = await prisma.deal.updateMany({
      where: {
        id: dealId, status: DealStatus.IN_NEGOTIATION,
        OR: [{ closerId: null }, { closerId: user.id }, { claimExpiresAt: null }, { claimExpiresAt: { lte: now } }],
      },
      data: { closerId: user.id, claimedAt: renovando ? deal.claimedAt ?? now : now, claimExpiresAt: expires },
    })
    if (r.count !== 1) return { success: false, error: 'Outro negociador assumiu esta mesa agora há pouco.' }
    if (!renovando) {
      await logRound(dealId, 'NOTA', 'SISTEMA', null, null, `Mesa assumida por um negociador ${cap.tierName}. Exclusividade de ${cap.claimHours}h.`)
      await notify(await orgMemberIds(deal.organizationId), 'MESA_ASSUMIDA', `Um negociador assumiu "${deal.title}"`,
        `Um Closer ${cap.tierName} está negociando sua mesa. Exclusividade até ${expires.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`)
    }
    revalidateDeals()
    return { success: true, data: { claimExpiresAt: expires.toISOString() } }
  } catch (error) {
    console.error('Erro ao assumir mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao assumir a mesa.') }
  }
}

// 6. Liberar a mesa: o closer desiste, ou a empresa troca de negociador (com motivo).
export async function liberarMesa(dealId: string, reason?: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('RELEASE', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    if (!deal.closerId) return { success: false, error: 'Não há negociador nesta mesa.' }
    if (deal.status === DealStatus.PENDING_APPROVAL) {
      return { success: false, error: 'Há uma proposta aguardando sua decisão. Aprove ou contraproponha antes de trocar o negociador.' }
    }
    const motivo = reason?.trim()
    if (actor === 'EMPRESA' && (!motivo || motivo.length < 3)) return { success: false, error: 'Informe o motivo da troca de negociador.' }
    const ok = await transition(dealId, deal.status, { closerId: null, claimedAt: null, claimExpiresAt: null })
    if (!ok) return { success: false, error: STALE }
    const quem = actor === 'EMPRESA' ? 'EMPRESA' : 'CLOSER'
    await logRound(dealId, 'NOTA', quem, user.id, null, actor === 'EMPRESA' ? `Negociador liberado pela empresa: ${motivo}` : 'O negociador liberou a mesa. Ela voltou para o pool.')
    if (actor === 'EMPRESA') await notify([deal.closerId], 'MESA_LIBERADA', `Você foi liberado de "${deal.title}"`, `A empresa trocou o negociador. Motivo: ${motivo}`)
    else await notify(await orgMemberIds(deal.organizationId), 'MESA_LIBERADA', `"${deal.title}" voltou para o pool`, 'O negociador liberou a mesa. Outro Closer pode assumi-la.')
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao liberar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao liberar a mesa.') }
  }
}

// 7. Proposta do closer que está com a mesa. Saving calculado no servidor.
export async function submeterProposta(dealId: string, proposedUnitPrice: number, note?: string) {
  try {
    const user = await requireCloser()
    let ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    // Mesa livre: assumir automaticamente na primeira proposta (respeita capacidade e exclusividade).
    if (ctx.actor === 'CLOSER_OTHER' && claimAvailable(ctx.deal, user.id)) {
      const claim = await assumirMesa(dealId)
      if (!claim.success) return { success: false, error: claim.error }
      ctx = await loadCtx(dealId)
      if ('error' in ctx) return { success: false, error: ctx.error }
    }
    const { deal, actor } = ctx
    const chk = canDo('PROPOSE', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }

    const p = checkProposal(deal.targetValue ?? 0, proposedUnitPrice, deal.quantity || 1)
    if (!p.ok) return { success: false, error: p.error }

    const ok = await transition(dealId, DealStatus.IN_NEGOTIATION, {
      currentValue: proposedUnitPrice, savingValue: p.saving, status: DealStatus.PENDING_APPROVAL,
    })
    if (!ok) return { success: false, error: STALE }
    const texto = `Saving de ${p.savingPct.toFixed(1)}% sobre o preço atual.${note?.trim() ? ` ${note.trim()}` : ''}`
    await logRound(dealId, 'PROPOSTA', 'CLOSER', user.id, proposedUnitPrice, texto)
    await notify(await orgMemberIds(deal.organizationId), 'PROPOSTA', `Nova proposta em "${deal.title}"`,
      `Saving de ${p.savingPct.toFixed(1)}% (${p.saving.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}). Aprove ou contraproponha no Deal Desk.`)

    revalidateDeals()
    return { success: true, data: { savingValue: p.saving, savingPct: p.savingPct } }
  } catch (error) {
    console.error('Erro ao submeter proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar proposta.') }
  }
}

// 8. Publicar um rascunho para os Closers
export async function publicarMesa(dealId: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('PUBLISH', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    if (!(ctx.deal.targetValue && ctx.deal.targetValue > 0)) return { success: false, error: 'Defina o preço atual antes de publicar.' }
    const ok = await transition(dealId, DealStatus.DRAFT, { status: DealStatus.IN_NEGOTIATION })
    if (!ok) return { success: false, error: STALE }
    await logRound(dealId, 'PUBLICADA', 'EMPRESA', ctx.user.id, null, 'Mesa aberta para os Closers.')
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao publicar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao publicar a mesa.') }
  }
}

// 9. Aprovar: recalcula o saving pelo preço proposto, congela o fee pelos badges e promove na hora.
export async function aprovarSaving(dealId: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('APPROVE', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const p = checkProposal(deal.targetValue ?? 0, deal.currentValue ?? 0, deal.quantity || 1, 0)
    if (!p.ok) return { success: false, error: 'A proposta desta mesa é inválida. Peça uma nova proposta.' }

    const ok = await transition(dealId, DealStatus.PENDING_APPROVAL, {
      status: DealStatus.APPROVED, approvedAt: new Date(), savingValue: p.saving, claimExpiresAt: null,
    })
    if (!ok) return { success: false, error: STALE }
    await freezeFeeAndRecalc(dealId)
    await logRound(dealId, 'APROVADA', 'EMPRESA', user.id, deal.currentValue, 'Proposta aprovada pela empresa.')
    const snap = await prisma.dealFeeSnapshot.findUnique({ where: { dealId } })
    if (deal.closerId) {
      await notify([deal.closerId], 'APROVADA', `Proposta aprovada em "${deal.title}"`,
        snap ? `Sua comissão: ${snap.closerValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${snap.closerSharePct}% do fee).` : 'A empresa aprovou sua proposta.')
    }
    revalidateDeals()
    return { success: true, data: { feeSnapshot: snap } }
  } catch (error) {
    console.error('Erro ao aprovar saving:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao aprovar o saving da mesa.') }
  }
}

// 10. Contraproposta: a mesa volta ao closer, que ganha a exclusividade renovada para responder.
export async function contraproporMesa(dealId: string, input: { note?: string; counterUnitPrice?: number }) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('COUNTER', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const note = input.note?.trim()
    const counter = input.counterUnitPrice && input.counterUnitPrice > 0 ? input.counterUnitPrice : null
    if (!note && !counter) return { success: false, error: 'Explique o motivo ou informe um preço de contraproposta.' }
    if (counter && counter >= (deal.targetValue ?? Infinity)) return { success: false, error: 'A contraproposta deve ser menor que o preço pago hoje.' }
    if (counter && deal.currentValue && counter >= deal.currentValue) return { success: false, error: 'A contraproposta deve ser menor que a proposta recebida.' }

    const { claimHours } = (await loadBadgeSettings()).config
    const ok = await transition(dealId, DealStatus.PENDING_APPROVAL, {
      status: DealStatus.IN_NEGOTIATION, savingValue: 0,
      currentValue: counter ?? deal.currentValue,
      claimExpiresAt: deal.closerId ? new Date(Date.now() + claimHours * 3_600_000) : null,
    })
    if (!ok) return { success: false, error: STALE }
    await logRound(dealId, 'CONTRAPROPOSTA', 'EMPRESA', user.id, counter, note || 'Proposta recusada.')
    if (deal.closerId) {
      await notify([deal.closerId], 'CONTRAPROPOSTA', `Contraproposta em "${deal.title}"`,
        `${counter ? `Alvo da empresa: ${counter.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} por unidade. ` : ''}${note ?? ''} Você tem ${claimHours}h de exclusividade para responder.`)
    }
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro na contraproposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao enviar a contraproposta.') }
  }
}

// 11. Cancelar mesa (motivo obrigatório)
export async function cancelarMesa(dealId: string, reason: string) {
  try {
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const { deal, actor, user } = ctx
    const chk = canDo('CANCEL', deal.status, actor)
    if (!chk.ok) return { success: false, error: chk.error }
    const motivo = reason?.trim()
    if (!motivo || motivo.length < 3) return { success: false, error: 'Informe o motivo do cancelamento.' }
    const ok = await transition(dealId, deal.status, { status: DealStatus.REJECTED, closedReason: motivo.slice(0, 500), savingValue: 0, claimExpiresAt: null })
    if (!ok) return { success: false, error: STALE }
    await logRound(dealId, 'CANCELADA', 'EMPRESA', user.id, null, motivo)
    if (deal.closerId) await notify([deal.closerId], 'CANCELADA', `Mesa "${deal.title}" cancelada`, `Motivo: ${motivo}`)
    revalidateDeals()
    return { success: true }
  } catch (error) {
    console.error('Erro ao cancelar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao cancelar mesa.') }
  }
}

// 12a. Ajustar o prazo de uma mesa aberta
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

// 12b. Nota na linha do tempo (empresa dona ou closer da mesa)
export async function registrarNota(dealId: string, note: string) {
  try {
    const text = note?.trim()
    if (!text) return { success: false, error: 'Escreva a nota.' }
    const ctx = await loadCtx(dealId)
    if ('error' in ctx) return { success: false, error: ctx.error }
    const chk = canDo('NOTE', ctx.deal.status, ctx.actor)
    if (!chk.ok) return { success: false, error: chk.error }
    await logRound(dealId, 'NOTA', ctx.actor === 'EMPRESA' ? 'EMPRESA' : 'CLOSER', ctx.user.id, null, text)
    const para = ctx.actor === 'EMPRESA' ? (ctx.deal.closerId ? [ctx.deal.closerId] : []) : await orgMemberIds(ctx.deal.organizationId)
    await notify(para, 'NOTA', `Nova nota em "${ctx.deal.title}"`, text.slice(0, 200))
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
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { organizationId: true, closerId: true, status: true } })
    if (!deal) return { success: false, error: 'Mesa não encontrada.' }
    const member = await isOrgMember(user.id, deal.organizationId)
    const podeVer = member || (isCloser(user) && (deal.closerId === user.id || deal.status === DealStatus.IN_NEGOTIATION))
    if (!podeVer) return { success: false, error: 'Você não tem acesso a esta mesa.' }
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
