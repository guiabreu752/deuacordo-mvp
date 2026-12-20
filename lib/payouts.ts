// Carteira do Closer (puro): comissão retida por `holdDays` após a aprovação; antecipação com taxa
// proporcional aos dias que faltam. A taxa cheia vem do badge do Closer.

const DAY = 86_400_000
const r2 = (n: number) => Math.round(n * 100) / 100

export function releaseDate(approvedAt: Date, holdDays: number): Date {
  return new Date(approvedAt.getTime() + Math.max(0, holdDays) * DAY)
}

export function daysLeft(availableAt: Date, now = new Date()): number {
  return Math.max(0, Math.ceil((availableAt.getTime() - now.getTime()) / DAY))
}

export interface AdvanceQuote { daysLeft: number; feePct: number; fee: number; net: number }

/**
 * Antecipar R$ `amount` que só seria liberado em `availableAt`.
 * Taxa efetiva = taxa do badge x (dias que faltam / dias de retenção). Já liberado: sem taxa.
 */
export function advanceQuote(amount: number, availableAt: Date, holdDays: number, tierFeePct: number, now = new Date()): AdvanceQuote {
  const left = Math.min(daysLeft(availableAt, now), Math.max(1, holdDays))
  const feePct = holdDays > 0 ? Math.round(tierFeePct * (left / holdDays) * 10_000) / 10_000 : 0
  const fee = r2((Math.max(0, amount) * feePct) / 100)
  return { daysLeft: left, feePct, fee, net: r2(Math.max(0, amount) - fee) }
}
