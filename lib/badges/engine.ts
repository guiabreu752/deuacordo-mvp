import type { ApprovedDeal, BadgeAction, BadgeConfig, BadgeMetric, BadgeState, BadgeTier, Shortfall } from './types'

const DAY_MS = 86_400_000

/** Início da janela móvel de `months` meses terminando em `now`. */
export function windowStart(now: Date, months: number): Date {
  const d = new Date(now.getTime())
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - months)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, lastDay))
  return d
}

/** Soma só as mesas aprovadas dentro da janela (início exclusivo, fim inclusivo). */
export function windowTotals(deals: ApprovedDeal[], now: Date, months: number) {
  const start = windowStart(now, months).getTime()
  const end = now.getTime()
  let saving = 0
  let closedValue = 0
  for (const d of deals) {
    const t = d.approvedAt.getTime()
    if (t > start && t <= end) {
      saving += d.saving
      closedValue += d.closedValue
    }
  }
  return { saving, closedValue }
}

export function metricValue(totals: { saving: number; closedValue: number }, metric: BadgeMetric): number {
  return metric === 'SAVING' ? totals.saving : totals.closedValue
}

export function tierThreshold(tier: BadgeTier, metric: BadgeMetric): number {
  return metric === 'SAVING' ? tier.minSaving : tier.minClosedValue
}

function sorted(tiers: BadgeTier[]): BadgeTier[] {
  return [...tiers].sort((a, b) => a.level - b.level)
}

/** Maior nível cujo limite da métrica foi atingido (ignora atividade). Usado para promoção. */
export function levelByMetric(tiers: BadgeTier[], metric: BadgeMetric, value: number): number {
  let level = sorted(tiers)[0]?.level ?? 1
  for (const t of sorted(tiers)) if (value >= tierThreshold(t, metric)) level = t.level
  return level
}

/** Maior nível que o usuário MANTÉM: atinge a métrica E movimentou a atividade mínima do nível. */
export function sustainableLevel(tiers: BadgeTier[], metric: BadgeMetric, value: number, activity: number): number {
  const ts = sorted(tiers)
  let level = ts[0]?.level ?? 1
  for (const t of ts) {
    if (value >= tierThreshold(t, metric) && activity >= t.minActivityValue) level = t.level
  }
  return level
}

export function shortfallFor(tier: BadgeTier, metric: BadgeMetric, value: number, activity: number): Shortfall {
  return {
    metric: Math.max(0, tierThreshold(tier, metric) - value),
    activity: Math.max(0, tier.minActivityValue - activity),
  }
}

/**
 * Decide o que fazer com o badge neste ciclo.
 * - Promoção: imediata (pode saltar níveis).
 * - Abaixo do nível: inicia carência; só rebaixa quando ela termina, e sempre UM nível por ciclo.
 * - Voltou a cumprir: limpa a carência (renovação).
 */
export function evaluateBadge(
  state: BadgeState,
  tiers: BadgeTier[],
  config: BadgeConfig,
  totals: { saving: number; closedValue: number },
  now: Date,
): BadgeAction {
  const value = metricValue(totals, config.metric)
  const activity = totals.closedValue
  const keep = sustainableLevel(tiers, config.metric, value, activity)

  // Promoção imediata assim que cruza o limite (e cumpre a atividade do nível novo).
  if (keep > state.level) return { type: 'PROMOTE', level: keep }

  if (keep === state.level) {
    return state.graceStartedAt ? { type: 'CLEAR_GRACE' } : { type: 'NONE' }
  }

  // keep < state.level: risco de rebaixamento
  if (!state.graceStartedAt) {
    const tier = sorted(tiers).find(t => t.level === state.level)!
    return {
      type: 'START_GRACE',
      graceStartedAt: now,
      graceEndsAt: new Date(now.getTime() + config.graceDays * DAY_MS),
      shortfall: shortfallFor(tier, config.metric, value, activity),
    }
  }
  const endsAt = state.graceStartedAt.getTime() + config.graceDays * DAY_MS
  if (now.getTime() < endsAt) return { type: 'NONE' }

  const newLevel = Math.max(sorted(tiers)[0].level, state.level - 1)
  return { type: 'DEMOTE', level: newLevel, restartGrace: keep < newLevel }
}
