// Cálculos puros do AI Breakdown (sem banco), usados no servidor e na tela.

export interface CalcSubItem { totalCost?: number }
export interface CalcBlock {
  currentCost?: number
  targetCost?: number
  subItems?: CalcSubItem[]
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Custo atual do bloco: soma dos itens, ou o valor digitado quando não há itens. */
export function blockCurrent(b: CalcBlock): number {
  if (b.subItems && b.subItems.length > 0) {
    return b.subItems.reduce((s, i) => s + num(i.totalCost), 0)
  }
  return num(b.currentCost)
}

/** Custo alvo do bloco. Sem alvo informado (0), o alvo é o próprio custo atual. */
export function blockTarget(b: CalcBlock): number {
  const t = num(b.targetCost)
  return t > 0 ? t : blockCurrent(b)
}

export function totalCurrent(blocks: CalcBlock[]): number {
  return blocks.reduce((s, b) => s + blockCurrent(b), 0)
}

export function totalTarget(blocks: CalcBlock[]): number {
  return blocks.reduce((s, b) => s + blockTarget(b), 0)
}

export interface TargetPriceInput {
  sellingPrice: number
  blocks: CalcBlock[]
  /** Margem mínima que o fornecedor mantém sobre o custo alvo, em %. */
  minMarginPct?: number
}

export interface TargetPriceResult {
  currentCost: number
  targetCost: number
  /** Redução de custo identificada por unidade. */
  potential: number
  /** Preço unitário a buscar na mesa; null quando não há espaço. */
  targetPrice: number | null
  savingPct: number
  reason?: string
}

/**
 * Preço alvo para a mesa: o preço de venda menos a redução de custo identificada,
 * sem ficar abaixo do custo alvo mais a margem mínima do fornecedor.
 */
export function suggestTargetPrice({ sellingPrice, blocks, minMarginPct = 5 }: TargetPriceInput): TargetPriceResult {
  const currentCost = totalCurrent(blocks)
  const targetCost = totalTarget(blocks)
  const potential = Math.max(0, currentCost - targetCost)

  if (!(sellingPrice > 0)) {
    return { currentCost, targetCost, potential, targetPrice: null, savingPct: 0, reason: 'Informe o preço de venda.' }
  }
  if (potential <= 0) {
    return {
      currentCost, targetCost, potential, targetPrice: null, savingPct: 0,
      reason: 'Defina o custo alvo em pelo menos um bloco para identificar a economia.',
    }
  }
  const floor = targetCost * (1 + Math.max(0, minMarginPct) / 100)
  const raw = sellingPrice - potential
  const targetPrice = Math.round(Math.max(raw, floor) * 100) / 100
  if (targetPrice >= sellingPrice) {
    return { currentCost, targetCost, potential, targetPrice: null, savingPct: 0, reason: 'O preço atual já está no limite do custo alvo.' }
  }
  return { currentCost, targetCost, potential, targetPrice, savingPct: ((sellingPrice - targetPrice) / sellingPrice) * 100 }
}
