import { describe, it, expect } from 'vitest'
import { actorFor, canDo, checkProposal, dueState, rankProposals, statusAfterProposals } from '../lib/deal-state'
import { advanceQuote, daysLeft, releaseDate } from '../lib/payouts'

const NOW = new Date('2026-12-20T12:00:00Z')

describe('disputa às cegas', () => {
  it('qualquer closer propõe em mesa aberta, nunca em rascunho', () => {
    expect(canDo('PROPOSE', 'IN_NEGOTIATION', 'CLOSER').ok).toBe(true)
    expect(canDo('PROPOSE', 'PENDING_APPROVAL', 'CLOSER').ok).toBe(true)
    expect(canDo('PROPOSE', 'DRAFT', 'CLOSER').ok).toBe(false)
    expect(canDo('PROPOSE', 'APPROVED', 'CLOSER').ok).toBe(false)
  })
  it('empresa não propõe e closer não aprova', () => {
    expect(canDo('PROPOSE', 'IN_NEGOTIATION', 'EMPRESA').ok).toBe(false)
    expect(canDo('APPROVE', 'PENDING_APPROVAL', 'CLOSER').ok).toBe(false)
  })
  it('membro da empresa é sempre EMPRESA', () => {
    expect(actorFor({ isMember: true, isCloser: true })).toBe('EMPRESA')
    expect(actorFor({ isMember: false, isCloser: true })).toBe('CLOSER')
    expect(actorFor({ isMember: false, isCloser: false })).toBe(null)
  })
  it('mesa aguarda aprovação enquanto houver proposta ativa', () => {
    expect(statusAfterProposals('IN_NEGOTIATION', 1)).toBe('PENDING_APPROVAL')
    expect(statusAfterProposals('PENDING_APPROVAL', 0)).toBe('IN_NEGOTIATION')
    expect(statusAfterProposals('APPROVED', 0)).toBe('APPROVED')
  })
  it('ranking pelo menor preço; empate, quem propôs antes', () => {
    const r = rankProposals([
      { id: 'a', unitPrice: 95, updatedAt: '2026-12-20T10:00:00Z' },
      { id: 'b', unitPrice: 90, updatedAt: '2026-12-20T11:00:00Z' },
      { id: 'c', unitPrice: 90, updatedAt: '2026-12-20T09:00:00Z' },
    ])
    expect(r.map(p => p.id)).toEqual(['c', 'b', 'a'])
    expect(r[0].position).toBe(1)
  })
  it('mesa encerrada não é cancelada', () => {
    expect(canDo('CANCEL', 'APPROVED', 'EMPRESA').ok).toBe(false)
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
    expect(dueState(new Date('2026-12-19T12:00:00Z'), NOW)).toBe('LATE')
    expect(dueState(new Date('2026-12-21T12:00:00Z'), NOW)).toBe('SOON')
    expect(dueState(null, NOW)).toBe('NONE')
  })
})

describe('carteira do closer', () => {
  it('libera 45 dias após a aprovação', () => {
    expect(releaseDate(NOW, 45).toISOString()).toBe('2027-02-03T12:00:00.000Z')
  })
  it('antecipação no dia da aprovação paga a taxa cheia do badge', () => {
    const q = advanceQuote(10_000, releaseDate(NOW, 45), 45, 3, NOW)
    expect(q).toEqual({ daysLeft: 45, feePct: 3, fee: 300, net: 9_700 })
  })
  it('taxa proporcional aos dias que faltam', () => {
    const avail = releaseDate(NOW, 45)
    const mid = new Date(avail.getTime() - 15 * 86_400_000)
    expect(advanceQuote(10_000, avail, 45, 3, mid)).toMatchObject({ daysLeft: 15, feePct: 1, fee: 100, net: 9_900 })
  })
  it('badge maior paga menos para antecipar', () => {
    const avail = releaseDate(NOW, 45)
    expect(advanceQuote(10_000, avail, 45, 1.5, NOW).fee).toBeLessThan(advanceQuote(10_000, avail, 45, 3, NOW).fee)
  })
  it('já liberado: sem taxa', () => {
    expect(daysLeft(new Date('2026-12-01T00:00:00Z'), NOW)).toBe(0)
    expect(advanceQuote(500, new Date('2026-12-01T00:00:00Z'), 45, 3, NOW)).toMatchObject({ fee: 0, net: 500 })
  })
})
