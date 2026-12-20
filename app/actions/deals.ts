'use server'

import { prisma } from '@/lib/prisma'
import { DealStatus, Role } from '@prisma/client'
import { revalidatePath } from 'next/cache'
import {
  authErrorMessage,
  getOptionalUser,
  isOrgMember,
  requireCloser,
  requireUser,
  resolveUserOrgId,
} from '@/lib/auth'

export interface CreateDealDTO {
  title: string
  description?: string
  quantity?: number      // Quantidade de unidades/itens
  targetValue?: number   // Valor unitário pago hoje (baseline unitário)
  currentValue?: number  // Valor unitário negociado
  organizationId?: string // Opcional: o servidor usa a empresa do usuário logado
  createdById?: string    // Ignorado: o autor é sempre o usuário logado
}

function revalidateDeals() {
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/empresa')
  revalidatePath('/dashboard/closer')
}

function calcTotals(qtyInput: number | undefined, targetUnit: number, currentUnit: number) {
  const qty = qtyInput && qtyInput > 0 ? Math.floor(qtyInput) : 1
  const totalBaseline = targetUnit * qty
  const totalCurrent = currentUnit * qty
  const totalSaving = totalBaseline > totalCurrent ? totalBaseline - totalCurrent : 0
  return { qty, totalSaving }
}

function cleanNumber(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

// 1. Mesas criadas pelo usuário logado (Minhas Mesas)
export async function getDealsByUser(_userId?: string) {
  try {
    const user = await requireUser()
    const deals = await prisma.deal.findMany({
      where: { createdById: user.id },
      include: {
        organization: { select: { name: true } },
        createdBy: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
    return { success: true, data: deals }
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
    const deals = await prisma.deal.findMany({
      where: { organizationId },
      include: { createdBy: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    })
    return { success: true, data: deals }
  } catch (error) {
    console.error('Erro ao buscar deals:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar negociações.') }
  }
}

// 3. Pool de mesas (Cockpit do Closer) — somente negociadores
export async function getAllDeals() {
  try {
    await requireCloser()
    const deals = await prisma.deal.findMany({
      include: {
        organization: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
    return { success: true, data: deals }
  } catch (error) {
    console.error('Erro ao buscar todas as negociações:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar mesas ativas.') }
  }
}

// 4. Criar uma nova mesa de negociação (usuário logado, na empresa dele)
export async function createDeal(data: CreateDealDTO) {
  try {
    const user = await requireUser()
    const title = data.title?.trim()
    if (!title) return { success: false, error: 'Informe o produto ou serviço da mesa.' }

    const organizationId = await resolveUserOrgId(user, data.organizationId)
    const targetUnit = cleanNumber(data.targetValue)
    const currentUnit = cleanNumber(data.currentValue)
    const { qty, totalSaving } = calcTotals(data.quantity, targetUnit, currentUnit)

    const newDeal = await prisma.deal.create({
      data: {
        title: title.slice(0, 200),
        description: data.description?.slice(0, 2000),
        quantity: qty,
        targetValue: targetUnit,
        currentValue: currentUnit,
        savingValue: totalSaving,
        status: DealStatus.IN_NEGOTIATION,
        organizationId,
        createdById: user.id,
      },
    })

    revalidateDeals()
    return { success: true, data: newDeal }
  } catch (error: unknown) {
    console.error('Erro ao criar deal:', error)
    return { success: false, error: authErrorMessage(error, 'Falha ao registrar negociação.') }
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
    const { qty, totalSaving } = calcTotals(data.quantity, targetUnit, currentUnit)

    const deal = await prisma.deal.create({
      data: {
        title: title.slice(0, 200),
        description: data.description?.slice(0, 2000),
        quantity: qty,
        targetValue: targetUnit,
        currentValue: currentUnit,
        savingValue: totalSaving,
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
    await requireCloser()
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
      },
    })

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao submeter proposta:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao registrar proposta.') }
  }
}

// Somente membros da empresa dona da mesa podem aprovar ou cancelar.
async function requireDealOwnerOrg(dealId: string) {
  const user = await requireUser()
  const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { organizationId: true, status: true } })
  if (!deal) return { error: 'Mesa não encontrada.' as const }
  if (!(await isOrgMember(user.id, deal.organizationId))) {
    return { error: 'Você não tem acesso a esta mesa.' as const }
  }
  return { deal }
}

// 6. Aprovar Saving
export async function aprovarSaving(dealId: string) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }
    if (check.deal.status !== DealStatus.PENDING_APPROVAL) {
      return { success: false, error: 'Só é possível aprovar mesas aguardando aprovação.' }
    }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: { status: DealStatus.APPROVED },
    })

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao aprovar saving:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao aprovar o saving da mesa.') }
  }
}

// 7. Rejeitar ou Cancelar Mesa
export async function rejeitarMesa(dealId: string) {
  try {
    const check = await requireDealOwnerOrg(dealId)
    if ('error' in check) return { success: false, error: check.error }

    const updated = await prisma.deal.update({
      where: { id: dealId },
      data: { status: DealStatus.REJECTED },
    })

    revalidateDeals()
    return { success: true, data: updated }
  } catch (error) {
    console.error('Erro ao rejeitar mesa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao cancelar mesa.') }
  }
}
