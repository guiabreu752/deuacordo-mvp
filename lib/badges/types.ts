export type BadgeSide = 'COMPANY' | 'CLOSER'
export type BadgeMetric = 'SAVING' | 'CLOSED_VALUE'

export interface BadgeConfig {
  metric: BadgeMetric
  windowMonths: number
  graceDays: number
  feeFloorPct: number          // piso do fee da empresa (0-100)
  platformMinTakePct: number   // % mínimo do saving que a plataforma retém (0-100)
  claimHours: number           // (legado) horas de exclusividade
  holdDays: number             // dias de retenção da comissão
  targetVisibleFromLevel: number // closers a partir deste nível veem o alvo da empresa
}

export interface BadgeTier {
  side: BadgeSide
  level: number                // 1 = entrada
  name: string
  minSaving: number
  minClosedValue: number
  minActivityValue: number
  feePct?: number | null       // COMPANY
  closerSharePct?: number | null // CLOSER
  maxActiveDeals?: number        // CLOSER: disputas abertas ao mesmo tempo
  advanceFeePct?: number | null  // CLOSER: taxa de antecipação (para os dias de retenção completos)
}

/** Mesa APPROVED já auditada, usada no cálculo da janela. */
export interface ApprovedDeal {
  approvedAt: Date
  saving: number
  closedValue: number
}

export interface BadgeState {
  level: number
  graceStartedAt: Date | null
}

export type BadgeAction =
  | { type: 'NONE' }
  | { type: 'PROMOTE'; level: number }
  | { type: 'START_GRACE'; graceStartedAt: Date; graceEndsAt: Date; shortfall: Shortfall }
  | { type: 'CLEAR_GRACE' }
  | { type: 'DEMOTE'; level: number; restartGrace: boolean }

export interface Shortfall {
  metric: number    // quanto falta da métrica para manter o nível atual
  activity: number  // quanto falta de movimentação aprovada para manter o nível atual
}
