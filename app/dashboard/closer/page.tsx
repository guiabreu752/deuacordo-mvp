'use client'

// Cockpit do Closer: pool de mesas (Duplo-Cego), reserva com exclusividade, propostas e comissão pelo badge.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import AppShell, { PrimaryButton, Spinner, Stat, StatusPill, brl } from '@/app/components/AppShell'
import { BadgeMedal } from '@/app/components/BadgeCard'
import { assumirMesa, getAllDeals, getDealRounds, liberarMesa, registrarNota, submeterProposta } from '@/app/actions/deals'
import { activateCloserProfileOnDemand } from '@/app/actions/user'

type PoolResult = Awaited<ReturnType<typeof getAllDeals>>
type Mesa = NonNullable<PoolResult['data']>[number]
type Capacity = NonNullable<PoolResult['capacity']>

const MIN_SAVING_PCT = 3
const inputCls = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15'
const dataHora = (d: string | Date) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

function tempoRestante(iso: string | Date | null) {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 0) return 'vencida'
  const h = Math.floor(ms / 3_600_000)
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}min`
}

type Aba = 'pool' | 'minhas' | 'concluidas'

export default function CloserCockpitPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [mesas, setMesas] = useState<Mesa[]>([])
  const [cap, setCap] = useState<Capacity | null>(null)
  const [loading, setLoading] = useState(true)
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null)
  const [aba, setAba] = useState<Aba>('pool')
  const [busca, setBusca] = useState('')
  const [proposta, setProposta] = useState<Mesa | null>(null)
  const [detalhe, setDetalhe] = useState<Mesa | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const res = await getAllDeals()
    if (res.success && res.data) {
      setMesas(res.data)
      setCap(res.capacity ?? null)
    } else setAviso({ ok: false, text: res.error || 'Erro ao carregar o pool.' })
  }, [])

  useEffect(() => {
    let alive = true
    supabase.auth.getUser().then(async ({ data: { user: u } }) => {
      if (!alive) return
      if (!u) { router.replace('/login'); return }
      await activateCloserProfileOnDemand(u.id)
      setUser(u)
      await carregar()
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [router, carregar])

  async function sair() {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  async function acao(id: string, fn: () => Promise<{ success: boolean; error?: string }>, ok: string) {
    setBusy(id); setAviso(null)
    const r = await fn()
    setAviso({ ok: r.success, text: r.success ? ok : r.error || 'Não foi possível concluir.' })
    await carregar()
    setBusy(null)
  }

  const minhas = mesas.filter(m => m.reserva === 'SUA')
  const ativas = minhas.filter(m => m.status === 'IN_NEGOTIATION' || m.status === 'PENDING_APPROVAL')
  const concluidas = minhas.filter(m => m.status === 'APPROVED' || m.status === 'REJECTED' || m.status === 'COMPLETED')
  const pool = mesas.filter(m => m.reserva === 'LIVRE' && m.status === 'IN_NEGOTIATION')

  const comissaoConfirmada = concluidas.filter(m => m.status === 'APPROVED').reduce((s, m) => s + m.fee.closerValue, 0)
  const comissaoEmAprovacao = ativas.filter(m => m.status === 'PENDING_APPROVAL').reduce((s, m) => s + m.fee.closerValue, 0)

  const lista = (() => {
    const base = aba === 'pool' ? pool : aba === 'minhas' ? ativas : concluidas
    const q = busca.trim().toLowerCase()
    return q ? base.filter(m => `${m.title} ${m.organization.segmentoEmpresa ?? ''} ${m.organization.categoriasPraticadas ?? ''}`.toLowerCase().includes(q)) : base
  })()

  const cheio = !!cap && cap.used >= cap.max

  return (
    <AppShell
      active="closer"
      userName={user?.email?.split('@')[0] ?? ''}
      userEmail={user?.email}
      orgName={null}
      onLogout={sair}
      title="Cockpit do Closer"
      subtitle="Assuma mesas, negocie e receba sua parte do fee conforme o seu badge"
      actions={<PrimaryButton href="/dashboard/badges">Meu badge</PrimaryButton>}
    >
      {loading ? (
        <div className="flex justify-center py-20"><Spinner /></div>
      ) : (
        <div className="space-y-8">
          {aviso && (
            <div className={`rounded-2xl px-4 py-3 text-sm font-medium ring-1 ${aviso.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>{aviso.text}</div>
          )}

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Comissão confirmada" value={brl(comissaoConfirmada)} hint="mesas aprovadas, valor congelado" tone="brand" />
            <Stat label="Em aprovação" value={brl(comissaoEmAprovacao)} hint="estimativa das propostas enviadas" tone="warn" />
            <Stat label="Mesas ativas" value={cap ? `${cap.used} de ${cap.max}` : String(ativas.length)} hint={cap ? `limite do badge ${cap.tierName}` : undefined} />
            <Stat label="No pool agora" value={String(pool.length)} hint={cap ? `exclusividade de ${cap.claimHours}h ao assumir` : undefined} />
          </section>

          <div className="flex flex-wrap items-center gap-2">
            {([['pool', `Pool (${pool.length})`], ['minhas', `Minhas mesas (${ativas.length})`], ['concluidas', `Concluídas (${concluidas.length})`]] as [Aba, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setAba(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${aba === k ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>{l}</button>
            ))}
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar produto, segmento ou categoria" className={`${inputCls} ml-auto max-w-xs`} />
          </div>

          {aba === 'pool' && cheio && (
            <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
              Você está no limite de {cap!.max} mesas do badge {cap!.tierName}. Conclua ou libere uma mesa para assumir outra. Subir de badge aumenta o limite.
            </div>
          )}

          <section className="space-y-3">
            {lista.length === 0 && (
              <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-200">
                {aba === 'pool' ? 'Nenhuma mesa livre no momento. Novas demandas aparecem aqui.' : aba === 'minhas' ? 'Você não tem mesas ativas. Assuma uma no pool.' : 'Nenhuma mesa concluída ainda.'}
              </div>
            )}
            {lista.map(m => {
              const qty = m.quantity || 1
              const base = m.targetValue ?? 0
              const alvo = m.currentValue && m.currentValue < base ? m.currentValue : null
              const restante = tempoRestante(m.claimExpiresAt)
              const noAlvo = m.status === 'IN_NEGOTIATION' && alvo ? (base - alvo) * qty * (m.fee.feePct / 100) * (m.fee.closerSharePct / 100) : 0
              return (
                <article key={m.id} className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-bold text-slate-900">{m.title}</h3>
                        <StatusPill status={m.status} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">{m.organization.segmentoEmpresa || 'Empresa B2B'}</span>
                        {m.organization.escopoMercado && <span>Mercado {m.organization.escopoMercado.toLowerCase()}</span>}
                        {m.organization.faturamentoAnual && <span>· {m.organization.faturamentoAnual}</span>}
                        {m.companyBadge && <BadgeMedal level={0} name={m.companyBadge} />}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-400">
                        {m.fee.frozen ? 'Sua comissão' : m.status === 'PENDING_APPROVAL' ? 'Comissão estimada' : noAlvo > 0 ? 'Comissão se fechar no alvo' : 'Sua parte do fee'}
                      </p>
                      <p className="text-lg font-bold text-emerald-700">
                        {m.fee.closerValue > 0 ? brl(m.fee.closerValue) : noAlvo > 0 ? brl(noAlvo) : `${m.fee.closerSharePct}%`}
                      </p>
                      <p className="text-[11px] text-slate-400">fee de {m.fee.feePct}% sobre o saving</p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    <div><dt className="text-[11px] text-slate-400">Quantidade</dt><dd className="font-semibold text-slate-800">{qty.toLocaleString('pt-BR')}</dd></div>
                    <div><dt className="text-[11px] text-slate-400">Preço pago hoje</dt><dd className="font-semibold text-slate-800">{brl(base)}</dd></div>
                    <div><dt className="text-[11px] text-slate-400">{m.status === 'PENDING_APPROVAL' || m.status === 'APPROVED' ? 'Sua proposta' : 'Alvo da empresa'}</dt><dd className="font-semibold text-slate-800">{alvo ? brl(alvo) : '—'}</dd></div>
                    <div><dt className="text-[11px] text-slate-400">Prazo</dt><dd className="font-semibold text-slate-800">{m.dueDate ? new Date(m.dueDate).toLocaleDateString('pt-BR') : 'Sem prazo'}</dd></div>
                  </dl>

                  {m.reserva === 'SUA' && m.status === 'IN_NEGOTIATION' && restante && (
                    <p className={`mt-3 text-xs font-semibold ${restante === 'vencida' ? 'text-red-600' : 'text-amber-700'}`}>
                      {restante === 'vencida' ? 'Sua exclusividade venceu: outro Closer pode assumir.' : `Exclusividade sua por mais ${restante}.`}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {m.reserva === 'LIVRE' && m.status === 'IN_NEGOTIATION' && (
                      <button disabled={busy === m.id || cheio} onClick={() => acao(m.id, () => assumirMesa(m.id), 'Mesa assumida. Ela está reservada para você.')}
                        className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                        Assumir mesa
                      </button>
                    )}
                    {m.reserva === 'SUA' && m.status === 'IN_NEGOTIATION' && (
                      <>
                        <button onClick={() => setProposta(m)} className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Enviar proposta</button>
                        {restante && (
                          <button disabled={busy === m.id} onClick={() => acao(m.id, () => assumirMesa(m.id), 'Exclusividade renovada.')}
                            className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Renovar exclusividade</button>
                        )}
                        <button disabled={busy === m.id} onClick={() => { if (confirm('Liberar esta mesa de volta para o pool?')) acao(m.id, () => liberarMesa(m.id), 'Mesa liberada.') }}
                          className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50">Liberar</button>
                      </>
                    )}
                    <button onClick={() => setDetalhe(m)} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Histórico</button>
                  </div>
                </article>
              )
            })}
          </section>

          <p className="text-xs text-slate-400">
            Duplo-Cego: você vê o perfil e o badge da empresa, nunca o nome. A empresa vê o seu badge, nunca quem você é.{' '}
            <Link href="/dashboard/badges" className="font-semibold text-emerald-700 hover:underline">Como subir de badge</Link>
          </p>
        </div>
      )}

      {proposta && (
        <ModalProposta
          mesa={proposta}
          onClose={() => setProposta(null)}
          onEnviar={async (preco, nota) => {
            const r = await submeterProposta(proposta.id, preco, nota)
            if (r.success) { setProposta(null); setAviso({ ok: true, text: 'Proposta enviada. A empresa foi avisada.' }); await carregar() }
            return r
          }}
        />
      )}
      {detalhe && <ModalHistorico mesa={detalhe} onClose={() => setDetalhe(null)} />}
    </AppShell>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-xl sm:p-8">
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function ModalProposta({ mesa, onClose, onEnviar }: { mesa: Mesa; onClose: () => void; onEnviar: (preco: number, nota: string) => Promise<{ success: boolean; error?: string }> }) {
  const [preco, setPreco] = useState('')
  const [nota, setNota] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const qty = mesa.quantity || 1
  const base = mesa.targetValue ?? 0
  const p = Number(preco.replace(/\./g, '').replace(',', '.'))
  const valido = p > 0 && p < base
  const saving = valido ? (base - p) * qty : 0
  const pct = valido ? ((base - p) / base) * 100 : 0
  const fee = saving * (mesa.fee.feePct / 100)
  const comissao = fee * (mesa.fee.closerSharePct / 100)

  async function enviar() {
    if (!valido) { setErro('O preço deve ser maior que zero e menor que o preço pago hoje.'); return }
    if (pct < MIN_SAVING_PCT) { setErro(`O saving mínimo é de ${MIN_SAVING_PCT}%.`); return }
    setEnviando(true); setErro('')
    const r = await onEnviar(p, nota)
    if (!r.success) setErro(r.error || 'Erro ao enviar.')
    setEnviando(false)
  }

  return (
    <Modal title={`Proposta para "${mesa.title}"`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">Preço pago hoje: <b className="text-slate-800">{brl(base)}</b> por unidade, {qty.toLocaleString('pt-BR')} unidades.</p>
        <label className="block text-xs font-semibold text-slate-600">Preço unitário negociado
          <input autoFocus inputMode="decimal" value={preco} onChange={e => setPreco(e.target.value)} placeholder="0,00" className={`${inputCls} mt-1.5`} />
        </label>
        <label className="block text-xs font-semibold text-slate-600">Condições da proposta (opcional)
          <textarea value={nota} onChange={e => setNota(e.target.value)} rows={3} placeholder="Prazo de pagamento, entrega, validade..." className={`${inputCls} mt-1.5`} />
        </label>
        <dl className="space-y-1.5 rounded-2xl bg-emerald-50 p-4 text-sm ring-1 ring-emerald-200">
          <div className="flex justify-between"><dt className="text-emerald-900">Saving total</dt><dd className="font-semibold text-emerald-900">{brl(saving)} ({pct.toFixed(1)}%)</dd></div>
          <div className="flex justify-between"><dt className="text-emerald-800">Fee da plataforma ({mesa.fee.feePct}%)</dt><dd className="text-emerald-800">{brl(fee)}</dd></div>
          <div className="flex justify-between border-t border-emerald-200 pt-1.5"><dt className="font-semibold text-emerald-900">Sua comissão estimada ({mesa.fee.closerSharePct}%)</dt><dd className="font-bold text-emerald-900">{brl(comissao)}</dd></div>
        </dl>
        <p className="text-[11px] text-slate-400">O valor final é congelado na aprovação, com os badges vigentes naquele momento.</p>
        {erro && <p className="text-sm font-medium text-red-600">{erro}</p>}
        <button disabled={enviando} onClick={enviar} className="w-full rounded-full bg-emerald-700 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          {enviando ? 'Enviando…' : 'Enviar proposta'}
        </button>
      </div>
    </Modal>
  )
}

const KIND_LABEL: Record<string, string> = {
  ABERTURA: 'Mesa aberta', PUBLICADA: 'Publicada', PROPOSTA: 'Proposta', CONTRAPROPOSTA: 'Contraproposta',
  NOTA: 'Nota', APROVADA: 'Aprovada', CANCELADA: 'Cancelada',
}
const ROLE_LABEL: Record<string, string> = { EMPRESA: 'Empresa', CLOSER: 'Closer', SISTEMA: 'Sistema' }

function ModalHistorico({ mesa, onClose }: { mesa: Mesa; onClose: () => void }) {
  type Round = { id: string; kind: string; authorRole: string; unitPrice: number | null; note: string | null; createdAt: Date }
  const [rounds, setRounds] = useState<Round[] | null>(null)
  const [nota, setNota] = useState('')
  const [erro, setErro] = useState('')
  const podeNotar = mesa.reserva === 'SUA'

  const load = useCallback(() => {
    getDealRounds(mesa.id).then(r => {
      if (r.success && r.data) setRounds(r.data as Round[])
      else setErro(r.error || 'Erro ao carregar.')
    })
  }, [mesa.id])
  useEffect(load, [load])

  async function salvar() {
    const r = await registrarNota(mesa.id, nota)
    if (r.success) { setNota(''); load() } else setErro(r.error || 'Erro.')
  }

  return (
    <Modal title={mesa.title} onClose={onClose}>
      {!rounds ? <div className="flex justify-center py-8"><Spinner /></div> : (
        <ol className="space-y-3 border-l-2 border-slate-200 pl-4">
          {rounds.map(r => (
            <li key={r.id}>
              <p className="text-sm font-semibold text-slate-900">
                {KIND_LABEL[r.kind] ?? r.kind} · <span className="font-normal text-slate-500">{ROLE_LABEL[r.authorRole] ?? r.authorRole}</span>
                {r.unitPrice ? <span className="text-emerald-700"> · {brl(r.unitPrice)}/un</span> : null}
              </p>
              {r.note && <p className="text-sm text-slate-600">{r.note}</p>}
              <p className="text-[11px] text-slate-400">{dataHora(r.createdAt)}</p>
            </li>
          ))}
          {rounds.length === 0 && <li className="text-sm text-slate-500">Sem registros.</li>}
        </ol>
      )}
      {podeNotar && (
        <div className="mt-5 flex gap-2">
          <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Escreva uma nota para a empresa" className={inputCls} />
          <button onClick={salvar} disabled={!nota.trim()} className="rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">Enviar</button>
        </div>
      )}
      {erro && <p className="mt-3 text-sm text-red-600">{erro}</p>}
    </Modal>
  )
}
