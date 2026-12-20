// Regras do ciclo de vida da mesa (puro, sem banco). Modelo de disputa às cegas:
// qualquer Closer entra na mesa ao enviar proposta; a empresa vê todas e aprova uma.

export type DealStatusName = 'DRAFT' | 'IN_NEGOTIATION' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'COMPLETED'
export type DealAction = 'PUBLISH' | 'PROPOSE' | 'WITHDRAW' | 'APPROVE' | 'COUNTER' | 'CANCEL' | 'SET_DUE' | 'NOTE'
export type Actor = 'EMPRESA' | 'CLOSER'

export const OPEN_STATUSES: DealStatusName[] = ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL']
export const FINAL_STATUSES: DealStatusName[] = ['APPROVED', 'REJECTED', 'COMPLETED']
const EM_DISPUTA: DealStatusName[] = ['IN_NEGOTIATION', 'PENDING_APPROVAL']

const RULES: Record<DealAction, { from: DealStatusName[]; actors: Actor[] }> = {
  PUBLISH:  { from: ['DRAFT'], actors: ['EMPRESA'] },
  PROPOSE:  { from: EM_DISPUTA, actors: ['CLOSER'] },
  WITHDRAW: { from: EM_DISPUTA, actors: ['CLOSER'] },
  APPROVE:  { from: ['PENDING_APPROVAL'], actors: ['EMPRESA'] },
  COUNTER:  { from: ['PENDING_APPROVAL'], actors: ['EMPRESA'] },
  CANCEL:   { from: OPEN_STATUSES, actors: ['EMPRESA'] },
  SET_DUE:  { from: OPEN_STATUSES, actors: ['EMPRESA'] },
  NOTE:     { from: [...OPEN_STATUSES, ...FINAL_STATUSES], actors: ['EMPRESA', 'CLOSER'] },
}

const MSG: Record<DealAction, string> = {
  PUBLISH: 'Só rascunhos podem ser publicados.',
  PROPOSE: 'Esta mesa não está recebendo propostas.',
  WITHDRAW: 'Esta disputa já foi encerrada.',
  APPROVE: 'Só é possível aprovar quando há proposta na mesa.',
  COUNTER: 'Só é possível pedir nova rodada quando há proposta na mesa.',
  CANCEL: 'Esta mesa já foi encerrada.',
  SET_DUE: 'Esta mesa já foi encerrada.',
  NOTE: 'Você não participa desta mesa.',
}

export function canDo(action: DealAction, status: DealStatusName, actor: Actor | null): { ok: true } | { ok: false; error: string } {
  const r = RULES[action]
  if (!actor || !r.actors.includes(actor)) return { ok: false, error: 'Você não tem permissão para esta ação.' }
  if (!r.from.includes(status)) return { ok: false, error: MSG[action] }
  return { ok: true }
}

/** Membro da empresa age como EMPRESA (mesmo sendo closer); closer de fora age como CLOSER. */
export function actorFor(input: { isMember: boolean; isCloser: boolean }): Actor | null {
  if (input.isMember) return 'EMPRESA'
  return input.isCloser ? 'CLOSER' : null
}

/** Status da mesa depois de mudar as propostas ativas: com proposta, aguarda aprovação. */
export function statusAfterProposals(current: DealStatusName, activeCount: number): DealStatusName {
  if (!EM_DISPUTA.includes(current)) return current
  return activeCount > 0 ? 'PENDING_APPROVAL' : 'IN_NEGOTIATION'
}

export interface ProposalCheck { ok: boolean; error?: string; saving: number; savingPct: number }

/** Proposta: preço abaixo do pago hoje e saving mínimo. Valores unitários; saving total pela quantidade. */
export function checkProposal(baselineUnit: number, proposedUnit: number, quantity: number, minSavingPct = 3): ProposalCheck {
  const qty = Math.max(1, Math.floor(quantity || 1))
  if (!Number.isFinite(proposedUnit) || proposedUnit <= 0) return { ok: false, error: 'Informe um valor unitário válido.', saving: 0, savingPct: 0 }
  if (!(baselineUnit > 0)) return { ok: false, error: 'A mesa não tem preço atual definido.', saving: 0, savingPct: 0 }
  if (proposedUnit >= baselineUnit) return { ok: false, error: 'O valor negociado deve ser menor que o valor pago hoje.', saving: 0, savingPct: 0 }
  const saving = Math.round((baselineUnit - proposedUnit) * qty * 100) / 100
  const savingPct = ((baselineUnit - proposedUnit) / baselineUnit) * 100
  if (savingPct < minSavingPct) return { ok: false, error: `O saving de ${savingPct.toFixed(1)}% é menor que o mínimo de ${minSavingPct}%.`, saving, savingPct }
  return { ok: true, saving, savingPct }
}

/** Ranking para a empresa: menor preço primeiro; empate, quem propôs antes. */
export function rankProposals<T extends { unitPrice: number; updatedAt: Date | string }>(list: T[]): (T & { position: number })[] {
  return [...list]
    .sort((a, b) => a.unitPrice - b.unitPrice || new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime())
    .map((p, i) => ({ ...p, position: i + 1 }))
}

/** Situação do prazo: atrasada, vence em até 3 dias, ou ok. */
export function dueState(dueDate: Date | null | undefined, now = new Date()): 'LATE' | 'SOON' | 'OK' | 'NONE' {
  if (!dueDate) return 'NONE'
  const diff = dueDate.getTime() - now.getTime()
  if (diff < 0) return 'LATE'
  if (diff <= 3 * 86_400_000) return 'SOON'
  return 'OK'
}
