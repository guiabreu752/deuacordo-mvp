// Regras do ciclo de vida da mesa (puro, sem banco). Toda ação do servidor passa por aqui.

export type DealStatusName = 'DRAFT' | 'IN_NEGOTIATION' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'COMPLETED'
export type DealAction = 'PUBLISH' | 'CLAIM' | 'RELEASE' | 'PROPOSE' | 'APPROVE' | 'COUNTER' | 'CANCEL' | 'SET_DUE' | 'NOTE'
export type Actor = 'EMPRESA' | 'CLOSER_ASSIGNED' | 'CLOSER_OTHER' | 'SISTEMA'

export const OPEN_STATUSES: DealStatusName[] = ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL']
export const FINAL_STATUSES: DealStatusName[] = ['APPROVED', 'REJECTED', 'COMPLETED']

const RULES: Record<DealAction, { from: DealStatusName[]; actors: Actor[]; to?: DealStatusName }> = {
  PUBLISH: { from: ['DRAFT'], actors: ['EMPRESA'], to: 'IN_NEGOTIATION' },
  CLAIM:   { from: ['IN_NEGOTIATION'], actors: ['CLOSER_OTHER', 'CLOSER_ASSIGNED'] },
  RELEASE: { from: ['IN_NEGOTIATION', 'PENDING_APPROVAL'], actors: ['EMPRESA', 'CLOSER_ASSIGNED', 'SISTEMA'] },
  PROPOSE: { from: ['IN_NEGOTIATION'], actors: ['CLOSER_ASSIGNED'], to: 'PENDING_APPROVAL' },
  APPROVE: { from: ['PENDING_APPROVAL'], actors: ['EMPRESA'], to: 'APPROVED' },
  COUNTER: { from: ['PENDING_APPROVAL'], actors: ['EMPRESA'], to: 'IN_NEGOTIATION' },
  CANCEL:  { from: ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL'], actors: ['EMPRESA'], to: 'REJECTED' },
  SET_DUE: { from: ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL'], actors: ['EMPRESA'] },
  NOTE:    { from: ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED'], actors: ['EMPRESA', 'CLOSER_ASSIGNED'] },
}

const MSG: Record<DealAction, string> = {
  PUBLISH: 'Só rascunhos podem ser publicados.',
  CLAIM: 'Esta mesa não está disponível para ser assumida.',
  RELEASE: 'Não há negociador para liberar nesta mesa.',
  PROPOSE: 'Esta mesa não está aberta para a sua proposta.',
  APPROVE: 'Só é possível aprovar mesas aguardando aprovação.',
  COUNTER: 'Só é possível contrapropor quando há uma proposta aguardando aprovação.',
  CANCEL: 'Esta mesa já foi encerrada.',
  SET_DUE: 'Esta mesa já foi encerrada.',
  NOTE: 'Você não participa desta mesa.',
}

export function canDo(action: DealAction, status: DealStatusName, actor: Actor): { ok: true; to?: DealStatusName } | { ok: false; error: string } {
  const r = RULES[action]
  if (!r.actors.includes(actor)) {
    if (action === 'PROPOSE' && actor === 'CLOSER_OTHER') return { ok: false, error: 'Assuma a mesa antes de enviar proposta. Outro negociador pode estar com ela.' }
    return { ok: false, error: actor === 'EMPRESA' || action === 'NOTE' ? MSG[action] : 'Você não tem permissão para esta ação.' }
  }
  if (!r.from.includes(status)) return { ok: false, error: MSG[action] }
  return { ok: true, to: r.to }
}

/** Uma reserva (claim) só vale enquanto não expirou. */
export function claimActive(claimExpiresAt: Date | null | undefined, now = new Date()): boolean {
  return !!claimExpiresAt && claimExpiresAt.getTime() > now.getTime()
}

/** Papel de quem age sobre a mesa. */
export function actorFor(input: { isMember: boolean; isCloser: boolean; userId: string; closerId: string | null; claimExpiresAt: Date | null; status: DealStatusName }, now = new Date()): Actor | null {
  if (input.isMember) return 'EMPRESA'
  if (!input.isCloser) return null
  const holds = input.closerId === input.userId
  // Na aprovação pendente a reserva não expira: a proposta já é dele.
  if (holds && (input.status === 'PENDING_APPROVAL' || FINAL_STATUSES.includes(input.status) || claimActive(input.claimExpiresAt, now))) return 'CLOSER_ASSIGNED'
  return 'CLOSER_OTHER'
}

/** Pode outro closer assumir agora? Livre se ninguém tem reserva ativa. */
export function claimAvailable(deal: { status: DealStatusName; closerId: string | null; claimExpiresAt: Date | null }, userId: string, now = new Date()) {
  if (deal.status !== 'IN_NEGOTIATION') return false
  if (!deal.closerId || deal.closerId === userId) return true
  return !claimActive(deal.claimExpiresAt, now)
}

export interface ProposalCheck { ok: boolean; error?: string; saving: number; savingPct: number }

/** Proposta: preço abaixo do atual e saving mínimo. Valores unitários; saving total pela quantidade. */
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

/** Situação do prazo: atrasada, vence em até 3 dias, ou ok. */
export function dueState(dueDate: Date | null | undefined, now = new Date()): 'LATE' | 'SOON' | 'OK' | 'NONE' {
  if (!dueDate) return 'NONE'
  const diff = dueDate.getTime() - now.getTime()
  if (diff < 0) return 'LATE'
  if (diff <= 3 * 86_400_000) return 'SOON'
  return 'OK'
}
