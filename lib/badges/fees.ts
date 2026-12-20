import type { BadgeConfig, BadgeTier } from './types'

// Modelo de cobrança: o fee é um percentual do VALOR DO ACORDO (preço negociado x quantidade),
// pago pelo comprador na plataforma, que intermedeia o pagamento ao fornecedor. É auditável.
// O percentual vem do badge da empresa; a parte do closer vem do badge dele.

/** Regra fixa quando o módulo `badges` está desligado para a empresa. */
export const LEGACY_FEE_PCT = 3
export const LEGACY_CLOSER_SHARE_PCT = 70

export interface FeeBreakdown {
  feePct: number            // % sobre o valor do acordo
  closerSharePct: number    // % do fee que vai para o closer
  platformSharePct: number
  dealValue: number         // base de cálculo
  feeValue: number
  closerValue: number
  platformValue: number
  marginAdjusted: boolean
  log: string | null
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 10_000) / 10_000

/** Valor do acordo: preço unitário negociado x quantidade. */
export function dealValueOf(unitPrice: number | null | undefined, quantity: number | null | undefined): number {
  const p = Math.max(0, unitPrice ?? 0)
  const q = Math.max(1, Math.floor(quantity || 1))
  return r2(p * q)
}

function build(dealValue: number, feePct: number, closerSharePct: number, adjusted: boolean, log: string | null): FeeBreakdown {
  const v = Math.max(0, dealValue)
  const feeValue = r2((v * feePct) / 100)
  // Parte do closer arredondada para baixo: a plataforma nunca fica um centavo abaixo do piso.
  const closerValue = Math.floor((feeValue * closerSharePct) + 1e-6) / 100
  return {
    feePct,
    closerSharePct,
    platformSharePct: r4(100 - closerSharePct),
    dealValue: v,
    feeValue,
    closerValue,
    platformValue: r2(feeValue - closerValue),
    marginAdjusted: adjusted,
    log,
  }
}

/** Taxa fixa (módulo desligado). */
export function legacyFee(dealValue: number): FeeBreakdown {
  return build(dealValue, LEGACY_FEE_PCT, LEGACY_CLOSER_SHARE_PCT, false, null)
}

/**
 * Fee com badges. Nunca abaixo do piso; se a plataforma reter menos que `platformMinTakePct`
 * do valor do acordo, reduz a parte do closer até respeitar o mínimo.
 */
export function badgeFee(dealValue: number, companyTier: BadgeTier, closerTier: BadgeTier | null, config: BadgeConfig): FeeBreakdown {
  const feePct = Math.max(companyTier.feePct ?? LEGACY_FEE_PCT, config.feeFloorPct)
  let closerShare = closerTier?.closerSharePct ?? LEGACY_CLOSER_SHARE_PCT
  let adjusted = false
  let log: string | null = null

  const platformTake = (feePct * (100 - closerShare)) / 100
  if (platformTake < config.platformMinTakePct) {
    const maxCloser = r4(100 - (config.platformMinTakePct * 100) / feePct)
    const safe = Math.max(0, Math.floor(maxCloser * 10_000) / 10_000)
    log = `Trava de margem: parte do closer reduzida de ${closerShare}% para ${safe}% do fee para a plataforma reter ao menos ${config.platformMinTakePct}% do valor do acordo.`
    closerShare = safe
    adjusted = true
  }
  return build(dealValue, feePct, closerShare, adjusted, log)
}
