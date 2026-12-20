import type { BadgeConfig, BadgeTier } from './types'

/** Valores iniciais. Fee em % do valor do acordo. Métrica padrão: valor fechado (auditável). A fonte de verdade é o banco (badge_config / badge_tiers); isto só alimenta o seed e os testes. */
export const DEFAULT_CONFIG: BadgeConfig = {
  metric: 'CLOSED_VALUE',
  windowMonths: 12,
  graceDays: 30,
  feeFloorPct: 1.5,
  platformMinTakePct: 0.35,
  claimHours: 72,
  holdDays: 45,
  targetVisibleFromLevel: 3,
}

export const DEFAULT_TIERS: BadgeTier[] = [
  { side: 'COMPANY', level: 1, name: 'Bronze',   minSaving: 0,         minClosedValue: 0, minActivityValue: 0, feePct: 3 },
  { side: 'COMPANY', level: 2, name: 'Prata',    minSaving: 250_000,   minClosedValue: 3_000_000, minActivityValue: 1_000_000, feePct: 2.5 },
  { side: 'COMPANY', level: 3, name: 'Ouro',     minSaving: 1_000_000, minClosedValue: 12_000_000, minActivityValue: 4_000_000, feePct: 2 },
  { side: 'COMPANY', level: 4, name: 'Diamante', minSaving: 5_000_000, minClosedValue: 60_000_000, minActivityValue: 20_000_000, feePct: 1.5 },
  { side: 'CLOSER',  level: 1, name: 'Bronze',   minSaving: 0,         minClosedValue: 0, minActivityValue: 0, closerSharePct: 60, maxActiveDeals: 3, advanceFeePct: 3 },
  { side: 'CLOSER',  level: 2, name: 'Prata',    minSaving: 500_000,   minClosedValue: 6_000_000, minActivityValue: 2_000_000, closerSharePct: 65, maxActiveDeals: 5, advanceFeePct: 2.5 },
  { side: 'CLOSER',  level: 3, name: 'Ouro',     minSaving: 2_000_000, minClosedValue: 24_000_000, minActivityValue: 8_000_000, closerSharePct: 70, maxActiveDeals: 8, advanceFeePct: 2 },
  { side: 'CLOSER',  level: 4, name: 'Diamante', minSaving: 8_000_000, minClosedValue: 96_000_000, minActivityValue: 32_000_000, closerSharePct: 75, maxActiveDeals: 12, advanceFeePct: 1.5 },
]
