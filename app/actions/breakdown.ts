'use server'

import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { authErrorMessage, isOrgMember, requireUser, resolveUserOrgId } from '@/lib/auth'
import { totalCurrent, totalTarget } from '@/lib/breakdown-calc'

export interface SubItem {
  id: string
  name: string
  quantity: number
  unitCost: number
  totalCost: number
}

export interface BreakdownBlockItem {
  id: string
  name: string
  currentCost: number
  targetCost: number
  subItems?: SubItem[]
}

export interface SaveCostBreakdownDTO {
  id?: string
  productName: string
  sellingPrice: number
  projectedVolume?: number // unidades por mês
  taxRatePct?: number      // imposto sobre a venda, em %
  blocks: BreakdownBlockItem[]
  organizationId?: string
}

export interface FixedCostItem { id: string; name: string; value: number }
export interface RawMaterialItem { id: string; name: string; price: number; unit: string }

// 1. Buscar todos os Breakdowns por Organização
export async function getBreakdownsByOrganization(organizationIdInput?: string) {
  try {
    const user = await requireUser()
    const organizationId = await resolveUserOrgId(user, organizationIdInput)
    const breakdowns = await prisma.costBreakdown.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    })

    const parsed = breakdowns.map(b => ({
      ...b,
      blocks: JSON.parse(b.blocksJson || '[]') as BreakdownBlockItem[],
    }))

    return { success: true, data: parsed, organizationId }
  } catch (error) {
    console.error('Erro ao buscar cost breakdowns:', error)
    return { success: false, error: authErrorMessage(error, 'Falha ao carregar análises de custos.') }
  }
}

// 2. Salvar/Atualizar Breakdown garantindo a existência da Organização
export async function saveCostBreakdown(data: SaveCostBreakdownDTO) {
  try {
    if (!data.productName.trim()) {
      return { success: false, error: 'O nome do produto é obrigatório.' }
    }

    // A análise sempre pertence à empresa do usuário logado.
    const user = await requireUser()
    const organizationId = await resolveUserOrgId(user, data.organizationId)
    if (!Number.isFinite(data.sellingPrice) || data.sellingPrice < 0) {
      return { success: false, error: 'Informe um preço de venda válido.' }
    }

    // Custos por unidade. Bloco sem alvo informado mantém o custo atual como alvo.
    const totalCurrentCost = totalCurrent(data.blocks)
    const totalTargetCost = totalTarget(data.blocks)

    const currentProfit = data.sellingPrice - totalCurrentCost
    const currentMarkup = totalCurrentCost > 0 ? (currentProfit / totalCurrentCost) * 100 : 0

    const targetProfit = data.sellingPrice - totalTargetCost
    const targetMarkup = totalTargetCost > 0 ? (targetProfit / totalTargetCost) * 100 : 0

    const projectedVolume = Number.isFinite(data.projectedVolume) && (data.projectedVolume ?? 0) > 0 ? Number(data.projectedVolume) : 100
    const taxRatePct = Number.isFinite(data.taxRatePct) ? Math.min(Math.max(Number(data.taxRatePct), 0), 100) : 0

    const blocksJson = JSON.stringify(data.blocks)

    let breakdown

    if (data.id) {
      const existing = await prisma.costBreakdown.findUnique({ where: { id: data.id }, select: { organizationId: true } })
      if (!existing || !(await isOrgMember(user.id, existing.organizationId))) {
        return { success: false, error: 'Análise não encontrada.' }
      }
      breakdown = await prisma.costBreakdown.update({
        where: { id: data.id },
        data: {
          productName: data.productName.trim(),
          sellingPrice: data.sellingPrice,
          projectedVolume,
          taxRatePct,
          totalCurrentCost,
          totalTargetCost,
          currentProfit,
          currentMarkup,
          targetProfit,
          targetMarkup,
          blocksJson,
        },
      })
    } else {
      breakdown = await prisma.costBreakdown.create({
        data: {
          productName: data.productName.trim(),
          sellingPrice: data.sellingPrice,
          projectedVolume,
          taxRatePct,
          totalCurrentCost,
          totalTargetCost,
          currentProfit,
          currentMarkup,
          targetProfit,
          targetMarkup,
          blocksJson,
          organizationId,
        },
      })
    }

    revalidatePath('/dashboard/ai-breakdown')
    return {
      success: true,
      data: {
        ...breakdown,
        blocks: JSON.parse(breakdown.blocksJson) as BreakdownBlockItem[],
      },
    }
  } catch (error: unknown) {
    console.error('Erro ao salvar cost breakdown:', error)
    return {
      success: false,
      error: authErrorMessage(error, 'Erro ao salvar breakdown na biblioteca.'),
    }
  }
}

// 3. Excluir item
export async function deleteCostBreakdown(id: string) {
  try {
    const user = await requireUser()
    const existing = await prisma.costBreakdown.findUnique({ where: { id }, select: { organizationId: true } })
    if (!existing || !(await isOrgMember(user.id, existing.organizationId))) {
      return { success: false, error: 'Análise não encontrada.' }
    }
    await prisma.costBreakdown.delete({ where: { id } })
    revalidatePath('/dashboard/ai-breakdown')
    return { success: true }
  } catch (error) {
    console.error('Erro ao excluir cost breakdown:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao excluir item.') }
  }
}
// 4. Custos fixos e banco de insumos da empresa (compartilhados por todas as fichas)
export async function getCostSettings(organizationIdInput?: string) {
  try {
    const user = await requireUser()
    const organizationId = await resolveUserOrgId(user, organizationIdInput)
    const row = await prisma.orgCostSettings.findUnique({ where: { organizationId } })
    return {
      success: true as const,
      exists: !!row,
      fixedCosts: JSON.parse(row?.fixedCostsJson || '[]') as FixedCostItem[],
      rawMaterials: JSON.parse(row?.rawMaterialsJson || '[]') as RawMaterialItem[],
    }
  } catch (error) {
    console.error('Erro ao buscar premissas de custo:', error)
    return { success: false as const, error: authErrorMessage(error, 'Falha ao carregar os custos fixos e insumos.') }
  }
}

export async function saveCostSettings(input: { fixedCosts: FixedCostItem[]; rawMaterials: RawMaterialItem[] }) {
  try {
    const user = await requireUser()
    const organizationId = await resolveUserOrgId(user)

    const fixedCosts = (input.fixedCosts || []).slice(0, 200).map(f => ({
      id: String(f.id).slice(0, 40),
      name: String(f.name || '').trim().slice(0, 120),
      value: Number.isFinite(Number(f.value)) && Number(f.value) >= 0 ? Number(f.value) : 0,
    })).filter(f => f.name)
    const rawMaterials = (input.rawMaterials || []).slice(0, 500).map(r => ({
      id: String(r.id).slice(0, 40),
      name: String(r.name || '').trim().slice(0, 120),
      price: Number.isFinite(Number(r.price)) && Number(r.price) >= 0 ? Number(r.price) : 0,
      unit: String(r.unit || 'un').slice(0, 10),
    })).filter(r => r.name)

    await prisma.orgCostSettings.upsert({
      where: { organizationId },
      update: { fixedCostsJson: JSON.stringify(fixedCosts), rawMaterialsJson: JSON.stringify(rawMaterials) },
      create: { organizationId, fixedCostsJson: JSON.stringify(fixedCosts), rawMaterialsJson: JSON.stringify(rawMaterials) },
    })
    return { success: true as const }
  } catch (error) {
    console.error('Erro ao salvar premissas de custo:', error)
    return { success: false as const, error: authErrorMessage(error, 'Falha ao salvar os custos fixos e insumos.') }
  }
}
