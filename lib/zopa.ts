// Motor de cálculo da ZOPA (Zona de Acordo Possível). Funções puras, sem banco.
// Todos os preços são unitários e na mesma moeda.

export type Side = 'BUY' | 'SELL'
export type Confidence = 'ALTA' | 'MEDIA' | 'BAIXA'

export interface ZopaInput {
  side: Side
  reservationPrice: number          // BUY: máximo que pagamos. SELL: mínimo que aceitamos.
  targetPrice: number               // Nosso alvo.
  batnaPrice?: number | null        // Melhor alternativa disponível.
  counterpartEstimate?: number | null // BUY: piso do fornecedor. SELL: teto do comprador.
  estimateFromBreakdown?: boolean
  baselinePrice?: number | null     // Preço praticado hoje (para medir o potencial de saving).
  quantity?: number
}

export interface ConcessionStep {
  label: string
  price: number
}

export interface ZopaResult {
  hasZopa: boolean | null           // null quando não há estimativa da outra parte
  zopaLow: number | null
  zopaHigh: number | null
  openingPrice: number
  walkAwayPrice: number
  effectiveTarget: number
  confidence: Confidence
  concessions: ConcessionStep[]
  savingAtTarget: number | null     // BUY: economia total no alvo. SELL: receita adicional no alvo.
  savingAtOpening: number | null
  insights: string[]
}

export class ZopaValidationError extends Error {}

const round2 = (n: number) => Math.round(n * 100) / 100
const positive = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0

export function validateZopaInput(input: ZopaInput) {
  if (!positive(input.reservationPrice)) throw new ZopaValidationError('Informe o preço limite (reserva).')
  if (!positive(input.targetPrice)) throw new ZopaValidationError('Informe o preço-alvo.')
  if (input.side === 'BUY' && input.targetPrice > input.reservationPrice) {
    throw new ZopaValidationError('Na compra, o alvo deve ser menor ou igual ao preço máximo.')
  }
  if (input.side === 'SELL' && input.targetPrice < input.reservationPrice) {
    throw new ZopaValidationError('Na venda, o alvo deve ser maior ou igual ao preço mínimo.')
  }
}

export function calculateZopa(input: ZopaInput): ZopaResult {
  validateZopaInput(input)
  const buy = input.side === 'BUY'
  const insights: string[] = []
  const qty = input.quantity && input.quantity > 0 ? input.quantity : 1
  const estimate = positive(input.counterpartEstimate) ? input.counterpartEstimate : null
  const batna = positive(input.batnaPrice) ? input.batnaPrice : null

  // 1. Limite real: a BATNA aperta o preço de reserva quando é melhor que ele.
  let walkAway = input.reservationPrice
  if (batna !== null) {
    const batnaIsBetter = buy ? batna < walkAway : batna > walkAway
    if (batnaIsBetter) {
      walkAway = batna
      insights.push(
        buy
          ? 'Sua alternativa (BATNA) é mais barata que o seu máximo: não pague acima dela.'
          : 'Sua alternativa (BATNA) paga mais que o seu mínimo: não aceite abaixo dela.',
      )
    }
  } else {
    insights.push('Sem uma alternativa registrada (BATNA), seu poder de barganha fica menor. Busque outra cotação.')
  }

  // 2. Faixa da ZOPA: entre o limite da outra parte e o nosso.
  let hasZopa: boolean | null = null
  let zopaLow: number | null = null
  let zopaHigh: number | null = null
  if (estimate !== null) {
    hasZopa = buy ? estimate <= walkAway : estimate >= walkAway
    if (hasZopa) {
      zopaLow = buy ? estimate : walkAway
      zopaHigh = buy ? walkAway : estimate
    } else {
      insights.push(
        buy
          ? 'O piso estimado do fornecedor está acima do seu limite: não há ZOPA. Reveja especificação, volume ou fornecedor antes de negociar.'
          : 'O teto estimado do comprador está abaixo do seu mínimo: não há ZOPA. Reveja escopo, prazo ou cliente antes de negociar.',
      )
    }
  } else {
    insights.push(
      buy
        ? 'Sem estimativa do piso do fornecedor. Use um AI Breakdown para calcular o custo dele.'
        : 'Sem estimativa do teto do comprador. Pesquise preços de mercado para calibrar.',
    )
  }

  // 3. Alvo realista: dentro da ZOPA quando ela existe.
  let effectiveTarget = Math.min(Math.max(input.targetPrice, buy ? -Infinity : walkAway), buy ? walkAway : Infinity)
  if (hasZopa && zopaLow !== null && zopaHigh !== null) {
    const width = zopaHigh - zopaLow
    if (buy && effectiveTarget < zopaLow) {
      effectiveTarget = zopaLow + width * 0.1
      insights.push('Seu alvo está abaixo do piso estimado do fornecedor. Ajustamos para perto do piso, que é o realista.')
    }
    if (!buy && effectiveTarget > zopaHigh) {
      effectiveTarget = zopaHigh - width * 0.1
      insights.push('Seu alvo está acima do teto estimado do comprador. Ajustamos para perto do teto, que é o realista.')
    }
  }

  // 4. Âncora (primeira oferta): agressiva, mas justificável.
  const gap = Math.abs(walkAway - effectiveTarget)
  let opening: number
  if (estimate !== null && hasZopa) {
    // Logo além do limite estimado da outra parte.
    opening = buy ? Math.min(effectiveTarget, estimate * 0.97) : Math.max(effectiveTarget, estimate * 1.03)
  } else {
    opening = buy ? effectiveTarget - gap * 0.5 : effectiveTarget + gap * 0.5
  }
  if (buy) opening = Math.max(opening, effectiveTarget * 0.85)
  else opening = Math.min(opening, effectiveTarget * 1.15)
  if (opening === effectiveTarget) {
    opening = buy ? effectiveTarget * 0.95 : effectiveTarget * 1.05
  }

  // 5. Plano de concessões decrescentes (50% → 30% → 20%): sinaliza que o limite está perto.
  const d = effectiveTarget - opening
  const concessions: ConcessionStep[] = [
    { label: 'Abertura (âncora)', price: round2(opening) },
    { label: '1ª concessão', price: round2(opening + d * 0.5) },
    { label: '2ª concessão', price: round2(opening + d * 0.8) },
    { label: 'Alvo', price: round2(effectiveTarget) },
    { label: 'Limite: sair da mesa', price: round2(walkAway) },
  ]

  // 6. Potencial financeiro frente ao preço praticado hoje.
  const baseline = positive(input.baselinePrice) ? input.baselinePrice : null
  const delta = (price: number) =>
    baseline === null ? null : round2(Math.max(0, buy ? baseline - price : price - baseline) * qty)

  // 7. Confiança: quanto da ZOPA veio de dados, e não de chute.
  const score = (estimate !== null ? (input.estimateFromBreakdown ? 2 : 1) : 0) + (batna !== null ? 1 : 0)
  const confidence: Confidence = score >= 3 ? 'ALTA' : score >= 1 ? 'MEDIA' : 'BAIXA'

  return {
    hasZopa,
    zopaLow: zopaLow === null ? null : round2(zopaLow),
    zopaHigh: zopaHigh === null ? null : round2(zopaHigh),
    openingPrice: round2(opening),
    walkAwayPrice: round2(walkAway),
    effectiveTarget: round2(effectiveTarget),
    confidence,
    concessions,
    savingAtTarget: delta(effectiveTarget),
    savingAtOpening: delta(opening),
    insights,
  }
}

/** Piso estimado do fornecedor a partir do custo do Breakdown + margem mínima. */
export function floorFromBreakdown(unitCost: number, minMarginPct: number) {
  return round2(unitCost * (1 + Math.max(0, minMarginPct) / 100))
}
