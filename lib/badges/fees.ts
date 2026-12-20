import type { BadgeConfig, BadgeTier } from './types'

/** Regra antiga (módulo `badges` desligado). Mantida num só lugar. */
export const LEGACY_FEE_PCT = 20
export const LEGACY_CLOSER_SHARE_PCT = 70

export interface FeeBreakdown {
  feePct: number
  closerSharePct: number
  platformSharePct: number
  savingValue: number
  feeValue: number
  closerValue: number
  platformValue: number
  marginAdjusted: boolean
  log: string | null
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 10_000) / 10_000

function build(saving: number, feePct: number, closerSharePct: number, adjusted: boolean, log: string | null): FeeBreakdown {
  const s = Math.max(0, saving)
  const feeValue = r2((s * feePct) / 100)
  const closerValue = r2((feeValue * closerSharePct) / 100)
  return {
    feePct,
    closerSharePct,
    platformSharePct: r4(100 - closerSharePct),
    savingValue: s,
    feeValue,
    closerValue,
    platformValue: r2(feeValue - closerValue),
    marginAdjusted: adjusted,
    log,
  }
}

/** Fee e split do modelo antigo (20% / 70-30). */
export function legacyFee(saving: number): FeeBreakdown {
  return build(saving, LEGACY_FEE_PCT, LEGACY_CLOSER_SHARE_PCT, false, null)
}

/**
 * Fee com badges. O fee da empresa nunca fica abaixo do piso; se a parcela da plataforma
 * (fee x fatia da plataforma) ficar abaixo de `platformMinTakePct` do saving, reduz a parcela do closer.
 */
export function badgeFee(
  saving: number,
  companyTier: BadgeTier,
  closerTier: BadgeTier | null,
  config: BadgeConfig,
): FeeBreakdown {
  const feePct = Math.max(companyTier.feePct ?? LEGACY_FEE_PCT, config.feeFloorPct)
  let closerShare = closerTier?.closerSharePct ?? LEGACY_CLOSER_SHARE_PCT
  let adjusted = false
  let log: string | null = null

  // plataforma retém feePct * (100 - closerShare) / 100 do saving
  const platformTake = (feePct * (100 - closerShare)) / 100
  if (platformTake < config.platformMinTakePct) {
    const maxCloser = r4(100 - (config.platformMinTakePct * 100) / feePct)
    // arredonda para baixo em 4 casas para nunca ficar abaixo do piso
    const safe = Math.floor(maxCloser * 10_000) / 10_000
    log = `Trava de margem: parcela do closer reduzida de ${closerShare}% para ${safe}% para a plataforma reter ao menos ${config.platformMinTakePct}% do saving.`
    closerShare = safe
    adjusted = true
  }
  return build(saving, feePct, closerShare, adjusted, log)
}
