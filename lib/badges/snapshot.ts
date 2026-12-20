import type { FeeBreakdown } from './fees'
import type { BadgeTier } from './types'

export interface FeeSnapshotData {
  badgesApplied: boolean
  companyLevel: number | null
  companyBadge: string | null
  closerLevel: number | null
  closerBadge: string | null
  savingValue: number
  dealValue: number
  feeBase: 'DEAL_VALUE' | 'SAVING'
  feePct: number
  closerSharePct: number
  platformSharePct: number
  feeValue: number
  closerValue: number
  platformValue: number
  marginAdjusted: boolean
  log: string | null
}

/** Monta o registro congelado da mesa. Copia valores (sem referências) e devolve o objeto imutável. */
export function buildSnapshot(input: {
  badgesApplied: boolean
  company: BadgeTier | null
  closer: BadgeTier | null
  fee: FeeBreakdown
  savingValue: number
}): Readonly<FeeSnapshotData> {
  const { fee } = input
  return Object.freeze({
    badgesApplied: input.badgesApplied,
    companyLevel: input.company?.level ?? null,
    companyBadge: input.company?.name ?? null,
    closerLevel: input.closer?.level ?? null,
    closerBadge: input.closer?.name ?? null,
    savingValue: Math.max(0, input.savingValue),
    dealValue: fee.dealValue,
    feeBase: 'DEAL_VALUE',
    feePct: fee.feePct,
    closerSharePct: fee.closerSharePct,
    platformSharePct: fee.platformSharePct,
    feeValue: fee.feeValue,
    closerValue: fee.closerValue,
    platformValue: fee.platformValue,
    marginAdjusted: fee.marginAdjusted,
    log: fee.log,
  })
}
