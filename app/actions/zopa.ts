'use server'

import { revalidatePath } from 'next/cache'
import { DealSide } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { AuthError, authErrorMessage, isOrgMember, requireUser } from '@/lib/auth'
import { calculateZopa, floorFromBreakdown, ZopaValidationError, type Side } from '@/lib/zopa'

export interface SaveZopaDTO {
  dealId: string
  side: Side
  currency?: string
  reservationPrice: number
  targetPrice: number
  batnaPrice?: number | null
  batnaDescription?: string | null
  counterpartEstimate?: number | null
  costBreakdownId?: string | null
  minMarginPct?: number | null
}

const DEFAULT_MIN_MARGIN = 8

async function loadOwnedDeal(dealId: string) {
  const user = await requireUser()
  const deal = await prisma.deal.findUnique({ where: { id: dealId } })
  if (!deal || !(await isOrgMember(user.id, deal.organizationId))) {
    throw new AuthError('Mesa não encontrada ou sem acesso.')
  }
  return deal
}

/** Dados para a tela da ZOPA: mesa, ZOPA salva e Breakdowns da empresa. */
export async function getZopaContext(dealId: string) {
  try {
    const deal = await loadOwnedDeal(dealId)
    const [zopa, breakdowns] = await Promise.all([
      prisma.dealZopa.findUnique({ where: { dealId } }),
      prisma.costBreakdown.findMany({
        where: { organizationId: deal.organizationId },
        select: { id: true, productName: true, totalCurrentCost: true, sellingPrice: true },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }),
    ])
    return {
      success: true as const,
      deal: {
        id: deal.id,
        title: deal.title,
        quantity: deal.quantity,
        baselinePrice: deal.targetValue,
        status: deal.status,
      },
      zopa,
      breakdowns,
    }
  } catch (error) {
    console.error('Erro ao carregar ZOPA:', error)
    return { success: false as const, error: authErrorMessage(error, 'Erro ao carregar a ZOPA. Verifique se o banco foi atualizado (prisma db push).') }
  }
}

/** Calcula e salva a ZOPA da mesa. */
export async function saveDealZopa(input: SaveZopaDTO) {
  try {
    const deal = await loadOwnedDeal(input.dealId)
    const side: Side = input.side === 'SELL' ? 'SELL' : 'BUY'

    // Estimativa da outra parte: Breakdown da empresa (compra) ou valor manual.
    let counterpartEstimate = input.counterpartEstimate ?? null
    let estimateSource = 'MANUAL'
    let costBreakdownId: string | null = null
    let minMarginPct: number | null = null

    if (side === 'BUY' && input.costBreakdownId) {
      const breakdown = await prisma.costBreakdown.findUnique({ where: { id: input.costBreakdownId } })
      if (!breakdown || breakdown.organizationId !== deal.organizationId) {
        return { success: false, error: 'Breakdown não encontrado nesta empresa.' }
      }
      minMarginPct = Number.isFinite(input.minMarginPct ?? NaN) ? Number(input.minMarginPct) : DEFAULT_MIN_MARGIN
      counterpartEstimate = floorFromBreakdown(breakdown.totalCurrentCost, minMarginPct)
      estimateSource = 'BREAKDOWN'
      costBreakdownId = breakdown.id
    }

    const result = calculateZopa({
      side,
      reservationPrice: input.reservationPrice,
      targetPrice: input.targetPrice,
      batnaPrice: input.batnaPrice,
      counterpartEstimate,
      estimateFromBreakdown: estimateSource === 'BREAKDOWN',
      baselinePrice: deal.targetValue,
      quantity: deal.quantity,
    })

    const data = {
      side: side === 'SELL' ? DealSide.SELL : DealSide.BUY,
      currency: (input.currency || 'BRL').slice(0, 3).toUpperCase(),
      reservationPrice: input.reservationPrice,
      targetPrice: input.targetPrice,
      batnaPrice: input.batnaPrice ?? null,
      batnaDescription: input.batnaDescription?.slice(0, 300) || null,
      counterpartEstimate,
      estimateSource,
      costBreakdownId,
      minMarginPct,
      hasZopa: result.hasZopa === true,
      zopaLow: result.zopaLow,
      zopaHigh: result.zopaHigh,
      openingPrice: result.openingPrice,
      walkAwayPrice: result.walkAwayPrice,
      confidence: result.confidence,
      concessionJson: JSON.stringify(result.concessions),
      insightsJson: JSON.stringify(result.insights),
    }

    const zopa = await prisma.dealZopa.upsert({
      where: { dealId: deal.id },
      update: data,
      create: { ...data, dealId: deal.id },
    })

    revalidatePath(`/dashboard/mesas/${deal.id}/zopa`)
    return { success: true, zopa, result }
  } catch (error) {
    if (error instanceof ZopaValidationError) return { success: false, error: error.message }
    console.error('Erro ao salvar ZOPA:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao calcular a ZOPA.') }
  }
}
