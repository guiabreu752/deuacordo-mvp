import { describe, it, expect } from 'vitest'
import { actorFor, canDo, checkProposal, claimAvailable, dueState } from '../lib/deal-state'

const NOW = new Date('2026-12-20T12:00:00Z')
const later = new Date('2026-12-21T12:00:00Z')
const earlier = new Date('2026-12-19T12:00:00Z')

describe('transições', () => {
  it('closer não propõe em rascunho', () => {
    expect(canDo('PROPOSE', 'DRAFT', 'CLOSER_ASSIGNED').ok).toBe(false)
  })
  it('só o closer da mesa propõe', () => {
    expect(canDo('PROPOSE', 'IN_NEGOTIATION', 'CLOSER_ASSIGNED')).toEqual({ ok: true, to: 'PENDING_APPROVAL' })
    const r = canDo('PROPOSE', 'IN_NEGOTIATION', 'CLOSER_OTHER')
    expect(r.ok).toBe(false)
  })
  it('empresa aprova só com proposta pendente', () => {
    expect(canDo('APPROVE', 'PENDING_APPROVAL', 'EMPRESA').ok).toBe(true)
    expect(canDo('APPROVE', 'IN_NEGOTIATION', 'EMPRESA').ok).toBe(false)
    expect(canDo('APPROVE', 'PENDING_APPROVAL', 'CLOSER_ASSIGNED').ok).toBe(false)
  })
  it('mesa encerrada não é cancelada nem tem prazo alterado', () => {
    for (const s of ['APPROVED', 'REJECTED', 'COMPLETED'] as const) {
      expect(canDo('CANCEL', s, 'EMPRESA').ok).toBe(false)
      expect(canDo('SET_DUE', s, 'EMPRESA').ok).toBe(false)
    }
  })
  it('closer de fora não escreve notas', () => {
    expect(canDo('NOTE', 'IN_NEGOTIATION', 'CLOSER_OTHER').ok).toBe(false)
    expect(canDo('NOTE', 'IN_NEGOTIATION', 'CLOSER_ASSIGNED').ok).toBe(true)
  })
})

describe('reserva do closer', () => {
  const base = { isMember: false, isCloser: true, userId: 'c1', status: 'IN_NEGOTIATION' as const }
  it('reserva ativa faz dele o closer da mesa', () => {
    expect(actorFor({ ...base, closerId: 'c1', claimExpiresAt: later }, NOW)).toBe('CLOSER_ASSIGNED')
  })
  it('reserva vencida volta a ser de fora', () => {
    expect(actorFor({ ...base, closerId: 'c1', claimExpiresAt: earlier }, NOW)).toBe('CLOSER_OTHER')
  })
  it('com proposta pendente a reserva não expira', () => {
    expect(actorFor({ ...base, status: 'PENDING_APPROVAL', closerId: 'c1', claimExpiresAt: earlier }, NOW)).toBe('CLOSER_ASSIGNED')
  })
  it('outro closer só assume se a reserva venceu', () => {
    expect(claimAvailable({ status: 'IN_NEGOTIATION', closerId: 'c1', claimExpiresAt: later }, 'c2', NOW)).toBe(false)
    expect(claimAvailable({ status: 'IN_NEGOTIATION', closerId: 'c1', claimExpiresAt: earlier }, 'c2', NOW)).toBe(true)
    expect(claimAvailable({ status: 'IN_NEGOTIATION', closerId: null, claimExpiresAt: null }, 'c2', NOW)).toBe(true)
    expect(claimAvailable({ status: 'PENDING_APPROVAL', closerId: null, claimExpiresAt: null }, 'c2', NOW)).toBe(false)
  })
  it('membro da empresa é sempre EMPRESA', () => {
    expect(actorFor({ ...base, isMember: true, closerId: null, claimExpiresAt: null }, NOW)).toBe('EMPRESA')
  })
})

describe('proposta', () => {
  it('saving total pela quantidade', () => {
    expect(checkProposal(100, 90, 10)).toMatchObject({ ok: true, saving: 100 })
  })
  it('recusa saving abaixo do mínimo e preço maior', () => {
    expect(checkProposal(100, 98, 1).ok).toBe(false)
    expect(checkProposal(100, 100, 1).ok).toBe(false)
    expect(checkProposal(100, 0, 1).ok).toBe(false)
  })
})

describe('prazo', () => {
  it('classifica', () => {
    expect(dueState(earlier, NOW)).toBe('LATE')
    expect(dueState(later, NOW)).toBe('SOON')
    expect(dueState(new Date('2027-01-20T00:00:00Z'), NOW)).toBe('OK')
    expect(dueState(null, NOW)).toBe('NONE')
  })
})
