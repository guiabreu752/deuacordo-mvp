import { describe, it, expect } from 'vitest'
import { DEFAULT_CONFIG, DEFAULT_TIERS } from '../lib/badges/defaults'
import { evaluateBadge, levelByMetric, metricValue, sustainableLevel, windowStart, windowTotals } from '../lib/badges/engine'
import { badgeFee, dealValueOf, legacyFee } from '../lib/badges/fees'
import { buildSnapshot } from '../lib/badges/snapshot'
import type { ApprovedDeal, BadgeConfig } from '../lib/badges/types'

const company = DEFAULT_TIERS.filter(t => t.side === 'COMPANY')
const closer = DEFAULT_TIERS.filter(t => t.side === 'CLOSER')
const d = (s: string) => new Date(s)
const NOW = d('2026-12-20T12:00:00Z')

describe('cálculo de nível', () => {
  it('SAVING: respeita os limites do lado empresa', () => {
    expect(levelByMetric(company, 'SAVING', 0)).toBe(1)
    expect(levelByMetric(company, 'SAVING', 249_999)).toBe(1)
    expect(levelByMetric(company, 'SAVING', 250_000)).toBe(2)
    expect(levelByMetric(company, 'SAVING', 1_000_000)).toBe(3)
    expect(levelByMetric(company, 'SAVING', 9_000_000)).toBe(4)
  })
  it('trocar a métrica muda o nível sem mudar código', () => {
    const totals = { saving: 300_000, closedValue: 13_000_000 }
    expect(levelByMetric(company, 'SAVING', metricValue(totals, 'SAVING'))).toBe(2)
    expect(levelByMetric(company, 'CLOSED_VALUE', metricValue(totals, 'CLOSED_VALUE'))).toBe(3)
  })
  it('lado closer usa limites próprios', () => {
    expect(levelByMetric(closer, 'SAVING', 499_999)).toBe(1)
    expect(levelByMetric(closer, 'SAVING', 8_000_000)).toBe(4)
  })
  it('manter exige atividade mínima', () => {
    // saving de Ouro, mas pouca movimentação: cai para o nível sustentável
    expect(sustainableLevel(company, 'SAVING', 1_200_000, 5_000_000)).toBe(3)
    expect(sustainableLevel(company, 'SAVING', 1_200_000, 1_500_000)).toBe(2)
    expect(sustainableLevel(company, 'SAVING', 1_200_000, 0)).toBe(1)
  })
})

describe('janela móvel', () => {
  const deals: ApprovedDeal[] = [
    { approvedAt: d('2025-12-19T00:00:00Z'), saving: 1000, closedValue: 10_000 }, // fora (12m + 1 dia)
    { approvedAt: d('2025-12-21T00:00:00Z'), saving: 200, closedValue: 2_000 },
    { approvedAt: d('2026-06-01T00:00:00Z'), saving: 300, closedValue: 3_000 },
    { approvedAt: d('2026-12-21T00:00:00Z'), saving: 999, closedValue: 9_999 }, // futuro
  ]
  it('conta só o que está dentro dos últimos 12 meses', () => {
    expect(windowTotals(deals, NOW, 12)).toEqual({ saving: 500, closedValue: 5_000 })
  })
  it('windowMonths é configurável', () => {
    expect(windowTotals(deals, NOW, 3)).toEqual({ saving: 0, closedValue: 0 })
    expect(windowTotals(deals, NOW, 24).saving).toBe(1500)
  })
  it('início da janela lida com fim de mês', () => {
    expect(windowStart(d('2026-03-31T00:00:00Z'), 1).toISOString()).toBe('2026-02-28T00:00:00.000Z')
  })
})

describe('promoção, carência e rebaixamento', () => {
  const cfg: BadgeConfig = { ...DEFAULT_CONFIG, metric: 'SAVING' }
  const rich = { saving: 1_200_000, closedValue: 15_000_000 }
  const poor = { saving: 10_000, closedValue: 50_000 }

  it('promove imediatamente ao cruzar o limite (pode saltar níveis)', () => {
    expect(evaluateBadge({ level: 1, graceStartedAt: null }, company, cfg, rich, NOW)).toEqual({ type: 'PROMOTE', level: 3 })
  })
  it('não faz nada se o nível está mantido', () => {
    expect(evaluateBadge({ level: 3, graceStartedAt: null }, company, cfg, rich, NOW)).toEqual({ type: 'NONE' })
  })
  it('inicia a carência (com quanto falta) em vez de rebaixar na hora', () => {
    const a = evaluateBadge({ level: 3, graceStartedAt: null }, company, cfg, { saving: 900_000, closedValue: 9_000_000 }, NOW)
    expect(a.type).toBe('START_GRACE')
    if (a.type === 'START_GRACE') {
      expect(a.shortfall.metric).toBe(100_000)
      expect(a.shortfall.activity).toBe(0)
      expect(a.graceEndsAt.getTime() - NOW.getTime()).toBe(30 * 86_400_000)
    }
  })
  it('durante a carência não rebaixa', () => {
    const start = d('2026-12-01T00:00:00Z')
    expect(evaluateBadge({ level: 3, graceStartedAt: start }, company, cfg, poor, NOW)).toEqual({ type: 'NONE' })
  })
  it('após a carência rebaixa só UM nível por ciclo', () => {
    const start = d('2026-11-01T00:00:00Z')
    const a = evaluateBadge({ level: 4, graceStartedAt: start }, company, cfg, poor, NOW)
    expect(a).toEqual({ type: 'DEMOTE', level: 3, restartGrace: true })
  })
  it('se o nível de baixo já é sustentável, a carência não reinicia', () => {
    const start = d('2026-11-01T00:00:00Z')
    const a = evaluateBadge({ level: 4, graceStartedAt: start }, company, cfg, { saving: 1_500_000, closedValue: 15_000_000 }, NOW)
    expect(a).toEqual({ type: 'DEMOTE', level: 3, restartGrace: false })
  })
  it('recuperar o nível limpa a carência (renovação)', () => {
    expect(evaluateBadge({ level: 3, graceStartedAt: d('2026-12-10T00:00:00Z') }, company, cfg, rich, NOW)).toEqual({ type: 'CLEAR_GRACE' })
  })
  it('nunca rebaixa abaixo do nível de entrada', () => {
    const a = evaluateBadge({ level: 1, graceStartedAt: null }, company, cfg, poor, NOW)
    expect(a).toEqual({ type: 'NONE' })
  })
})

describe('fee sobre o valor do acordo', () => {
  it('percentual por nível da empresa e nunca abaixo do piso', () => {
    expect(badgeFee(100_000, company[0], closer[0], DEFAULT_CONFIG)).toMatchObject({ feePct: 3, feeValue: 3_000, dealValue: 100_000 })
    expect(badgeFee(100_000, company[3], closer[0], DEFAULT_CONFIG).feePct).toBe(1.5)
    const cfg: BadgeConfig = { ...DEFAULT_CONFIG, feeFloorPct: 2 }
    expect(badgeFee(100_000, company[3], closer[0], cfg).feePct).toBe(2)
  })
  it('valor do acordo = preço negociado x quantidade', () => {
    expect(dealValueOf(12.5, 40)).toBe(500)
    expect(dealValueOf(100, 0)).toBe(100)
  })
  it('parte do closer pelo badge dele', () => {
    const f = badgeFee(1_000_000, company[0], closer[2], DEFAULT_CONFIG) // 3% => 30.000; closer 70%
    expect(f).toMatchObject({ feeValue: 30_000, closerValue: 21_000, platformValue: 9_000 })
  })
})

describe('piso de margem da plataforma', () => {
  it('combinação padrão não precisa de ajuste', () => {
    const f = badgeFee(1_000_000, company[3], closer[3], DEFAULT_CONFIG) // 1,5% e closer 75% => plataforma 0,375%
    expect(f.marginAdjusted).toBe(false)
    expect(f.platformValue / f.dealValue).toBeGreaterThanOrEqual(0.0035)
  })
  it('reduz a parte do closer e registra no log quando viola o piso', () => {
    const cfg: BadgeConfig = { ...DEFAULT_CONFIG, platformMinTakePct: 0.5 }
    const f = badgeFee(1_000_000, company[3], closer[3], cfg)
    expect(f.marginAdjusted).toBe(true)
    expect(f.closerSharePct).toBeLessThan(75)
    expect(f.platformValue / f.dealValue).toBeGreaterThanOrEqual(0.005 - 1e-9)
    expect(f.log).toMatch(/Trava de margem/)
  })
  it('a plataforma nunca fica abaixo do piso em nenhuma combinação', () => {
    for (const floor of [0.35, 0.5, 0.8, 1]) {
      for (const c of company) for (const k of closer) {
        const f = badgeFee(1_000_000, c, k, { ...DEFAULT_CONFIG, platformMinTakePct: floor })
        expect(f.platformValue / f.dealValue).toBeGreaterThanOrEqual(floor / 100 - 1e-6)
      }
    }
  })
})

describe('módulo desligado', () => {
  it('taxa fixa sobre o valor e 70/30', () => {
    expect(legacyFee(10_000)).toMatchObject({ feePct: 3, closerSharePct: 70, platformSharePct: 30, feeValue: 300, closerValue: 210, platformValue: 90 })
  })
})

describe('snapshot imutável', () => {
  it('congela badges, fee, split, valor do acordo e saving', () => {
    const fee = badgeFee(500_000, company[1], closer[2], DEFAULT_CONFIG)
    const snap = buildSnapshot({ badgesApplied: true, company: company[1], closer: closer[2], fee, savingValue: 40_000 })
    expect(snap).toMatchObject({ companyLevel: 2, companyBadge: 'Prata', closerLevel: 3, closerBadge: 'Ouro', feePct: 2.5, closerSharePct: 70, dealValue: 500_000, savingValue: 40_000, feeBase: 'DEAL_VALUE' })
    expect(Object.isFrozen(snap)).toBe(true)
    expect(() => { (snap as { feePct: number }).feePct = 1 }).toThrow()
  })
  it('mudanças futuras de tier/config não alteram um snapshot já criado', () => {
    const tier = { ...company[1] }
    const fee = badgeFee(100_000, tier, closer[0], DEFAULT_CONFIG)
    const snap = buildSnapshot({ badgesApplied: true, company: tier, closer: closer[0], fee, savingValue: 0 })
    tier.feePct = 0.1; tier.name = 'Mudou'
    expect(snap.feePct).toBe(2.5)
    expect(snap.companyBadge).toBe('Prata')
  })
  it('sem o módulo, o snapshot registra a taxa fixa', () => {
    const snap = buildSnapshot({ badgesApplied: false, company: null, closer: null, fee: legacyFee(1000), savingValue: 10 })
    expect(snap).toMatchObject({ badgesApplied: false, companyLevel: null, feePct: 3, closerSharePct: 70 })
  })
})
