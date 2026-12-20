'use client'

// Cockpit do Closer: disputa às cegas (cada um vê só a própria proposta), resultados e carteira de comissões.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import AppShell, { Spinner, Stat, brl } from '@/app/components/AppShell'
import { BadgeMedal } from '@/app/components/BadgeCard'
import { getAllDeals, getDealRounds, registrarNota, retirarProposta, submeterProposta } from '@/app/actions/deals'
import { antecipar, getMyWallet } from '@/app/actions/payouts'
import { activateCloserProfileOnDemand } from '@/app/actions/user'

type PoolResult = Awaited<ReturnType<typeof getAllDeals>>
type Mesa = NonNullable<PoolResult['data']>[number]
type Capacity = NonNullable<PoolResult['capacity']>
type Wallet = Awaited<ReturnType<typeof getMyWallet>>
type WalletItem = Wallet['items'][number]

const MIN_SAVING_PCT = 3
const inputCls = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15'
const dataBr = (d: string | Date) => new Date(d).toLocaleDateString('pt-BR')
const dataHora = (d: string | Date) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

type Aba = 'abertas' | 'propostas' | 'resultados' | 'carteira'

const RESULTADO: Record<string, { label: string; cls: string }> = {
  ATIVA: { label: 'Proposta enviada', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  VENCEU: { label: 'Você venceu', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  NAO_ESCOLHIDA: { label: 'Não escolhida', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  RETIRADA: { label: 'Retirada', cls: 'bg-slate-100 text-slate-500 ring-slate-200' },
}

const PAYOUT: Record<string, { label: string; cls: string }> = {
  RETIDA: { label: 'Retida', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  ANTECIPACAO_SOLICITADA: { label: 'Antecipação solicitada', cls: 'bg-blue-50 text-blue-800 ring-blue-200' },
  DISPONIVEL: { label: 'Liberada, aguardando pagamento', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  PAGA: { label: 'Paga', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
}

export default function CloserCockpitPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [mesas, setMesas] = useState<Mesa[]>([])
  const [cap, setCap] = useState<Capacity | null>(null)
  const [alvoInfo, setAlvoInfo] = useState<{ visivel: boolean; aPartirDe: string } | null>(null)
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [loading, setLoading] = useState(true)
  const [aviso, setAviso] = useState<{ ok: boolean; text: string } | null>(null)
  const [aba, setAba] = useState<Aba>('abertas')
  const [busca, setBusca] = useState('')
  const [proposta, setProposta] = useState<Mesa | null>(null)
  const [detalhe, setDetalhe] = useState<Mesa | null>(null)
  const [antecipando, setAntecipando] = useState<WalletItem | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const [res, w] = await Promise.all([getAllDeals(), getMyWallet()])
    if (res.success && res.data) { setMesas(res.data); setCap(res.capacity ?? null); setAlvoInfo(res.alvo ?? null) }
    else setAviso({ ok: false, text: res.error || 'Erro ao carregar as mesas.' })
    setWallet(w)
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

  async function retirar(m: Mesa) {
    if (!confirm('Retirar sua proposta desta disputa?')) return
    setBusy(m.id); setAviso(null)
    const r = await retirarProposta(m.id)
    setAviso({ ok: r.success, text: r.success ? 'Proposta retirada.' : r.error || 'Erro.' })
    await carregar(); setBusy(null)
  }

  const aberta = (m: Mesa) => m.status === 'IN_NEGOTIATION' || m.status === 'PENDING_APPROVAL'
  const abertas = mesas.filter(m => aberta(m) && (m.resultado === 'SEM_PROPOSTA' || m.resultado === 'RETIRADA'))
  const minhas = mesas.filter(m => aberta(m) && m.resultado === 'ATIVA')
  const resultados = mesas.filter(m => !aberta(m) && m.resultado !== 'SEM_PROPOSTA')
  const cheio = !!cap && cap.used >= cap.max

  const filtrar = (l: Mesa[]) => {
    const q = busca.trim().toLowerCase()
    return q ? l.filter(m => `${m.title} ${m.organization.segmentoEmpresa ?? ''} ${m.organization.categoriasPraticadas ?? ''}`.toLowerCase().includes(q)) : l
  }
  const lista = filtrar(aba === 'abertas' ? abertas : aba === 'propostas' ? minhas : resultados)
  const venceu = resultados.filter(m => m.resultado === 'VENCEU').length

  return (
    <AppShell
      active="closer" userName={user?.email?.split('@')[0] ?? ''} userEmail={user?.email} orgName={null} onLogout={sair}
      title="Cockpit do Closer" subtitle="Dispute mesas às cegas: o melhor preço vence"
    >
      {loading ? (
        <div className="flex justify-center py-20"><Spinner /></div>
      ) : (
        <div className="space-y-8">
          {aviso && <div className={`rounded-2xl px-4 py-3 text-sm font-medium ring-1 ${aviso.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>{aviso.text}</div>}

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Comissão retida" value={brl(wallet?.totals.retido ?? 0)} hint={`libera em ${wallet?.holdDays ?? 45} dias, ou antecipe`} tone="warn" />
            <Stat label="A receber" value={brl(wallet?.totals.aPagar ?? 0)} hint="liberada ou antecipada" tone="brand" />
            <Stat label="Disputas abertas" value={cap ? `${cap.used} de ${cap.max}` : String(minhas.length)} hint={cap ? `limite do badge ${cap.tierName}` : undefined} />
            <Stat label="Disputas vencidas" value={String(venceu)} hint={`${resultados.length} encerradas`} />
          </section>

          <div className="rounded-2xl bg-slate-900 px-5 py-4 text-sm text-slate-200">
            <b className="text-white">Disputa às cegas.</b> Outros negociadores podem estar propondo na mesma mesa. Você não vê as propostas deles.{' '}
            {alvoInfo?.visivel ? 'Seu badge premium mostra o alvo da empresa.' : `O alvo da empresa aparece a partir do badge ${alvoInfo?.aPartirDe ?? 'premium'}.`} Ofereça o seu melhor preço: a empresa pode encerrar a disputa a qualquer momento com a melhor proposta.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {([['abertas', `Mesas abertas (${abertas.length})`], ['propostas', `Minhas propostas (${minhas.length})`], ['resultados', `Resultados (${resultados.length})`], ['carteira', 'Carteira']] as [Aba, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setAba(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${aba === k ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>{l}</button>
            ))}
            {aba !== 'carteira' && <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar produto, segmento ou categoria" className={`${inputCls} ml-auto max-w-xs`} />}
          </div>

          {aba === 'carteira' ? (
            <Carteira wallet={wallet} onAntecipar={setAntecipando} />
          ) : (
            <section className="space-y-3">
              {aba === 'abertas' && cheio && (
                <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                  Você está no limite de {cap!.max} disputas do badge {cap!.tierName}. Aguarde um resultado ou retire uma proposta. Subir de badge aumenta o limite.
                </div>
              )}
              {lista.length === 0 && (
                <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-200">
                  {aba === 'abertas' ? 'Nenhuma mesa nova no momento.' : aba === 'propostas' ? 'Você não tem propostas em disputa.' : 'Nenhuma disputa encerrada ainda.'}
                </div>
              )}
              {lista.map(m => {
                const qty = m.quantity || 1
                const res = RESULTADO[m.resultado]
                const podePropor = aberta(m) && m.resultado !== 'VENCEU'
                return (
                  <article key={m.id} className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-base font-bold text-slate-900">{m.title}</h3>
                          {res && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${res.cls}`}>{res.label}</span>}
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
                          {m.fee.frozen ? 'Sua comissão' : m.minhaProposta ? 'Comissão se vencer' : 'Comissão no preço de hoje'}
                        </p>
                        <p className="text-lg font-bold text-emerald-700">{brl(m.fee.closerValue)}</p>
                        <p className="text-[11px] text-slate-400">{m.fee.closerSharePct}% do fee de {m.fee.feePct}% sobre o valor</p>
                      </div>
                    </div>

                    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                      <div><dt className="text-[11px] text-slate-400">Quantidade</dt><dd className="font-semibold text-slate-800">{qty.toLocaleString('pt-BR')}</dd></div>
                      <div><dt className="text-[11px] text-slate-400">Preço pago hoje</dt><dd className="font-semibold text-slate-800">{brl(m.targetValue ?? 0)}</dd></div>
                      <div>
                        <dt className="text-[11px] text-slate-400">Alvo da empresa</dt>
                        <dd className="font-semibold text-slate-800">
                          {m.alvo ? brl(m.alvo) : alvoInfo && !alvoInfo.visivel && aberta(m)
                            ? <span className="text-xs font-semibold text-slate-400" title={`Visível a partir do badge ${alvoInfo.aPartirDe}`}>🔒 Badge {alvoInfo.aPartirDe}+</span>
                            : '—'}
                        </dd>
                      </div>
                      <div><dt className="text-[11px] text-slate-400">Sua proposta</dt><dd className="font-semibold text-slate-800">{m.minhaProposta && m.minhaProposta.status !== 'RETIRADA' ? brl(m.minhaProposta.unitPrice) : '—'}</dd></div>
                      <div><dt className="text-[11px] text-slate-400">Prazo da empresa</dt><dd className="font-semibold text-slate-800">{m.dueDate ? dataBr(m.dueDate) : 'Sem prazo'}</dd></div>
                    </dl>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {podePropor && (
                        <button disabled={m.resultado !== 'ATIVA' && cheio} onClick={() => setProposta(m)}
                          className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                          {m.resultado === 'ATIVA' ? 'Melhorar proposta' : 'Enviar proposta'}
                        </button>
                      )}
                      {aberta(m) && m.resultado === 'ATIVA' && (
                        <button disabled={busy === m.id} onClick={() => retirar(m)} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50">Retirar</button>
                      )}
                      <button onClick={() => setDetalhe(m)} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Histórico</button>
                    </div>
                  </article>
                )
              })}
            </section>
          )}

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
            if (r.success) { setProposta(null); setAviso({ ok: true, text: 'Proposta registrada. A empresa foi avisada.' }); setAba('propostas'); await carregar() }
            return r
          }}
        />
      )}
      {detalhe && <ModalHistorico mesa={detalhe} onClose={() => setDetalhe(null)} />}
      {antecipando && (
        <ModalAntecipar
          item={antecipando}
          onClose={() => setAntecipando(null)}
          onConfirm={async () => {
            const r = await antecipar(antecipando.id)
            if (r.success) { setAntecipando(null); setAviso({ ok: true, text: 'Antecipação solicitada. O pagamento sai pela DeuAcordo.' }); await carregar() }
            return r
          }}
        />
      )}
    </AppShell>
  )
}

function Carteira({ wallet, onAntecipar }: { wallet: Wallet | null; onAntecipar: (i: WalletItem) => void }) {
  if (!wallet) return null
  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-500">
        Cada comissão fica retida por {wallet.holdDays ?? 45} dias após a aprovação. Para receber antes, antecipe: no badge {wallet.tierName}, a taxa é de até {wallet.advancePct}%,
        proporcional aos dias que faltam. Badges maiores pagam menos.
      </p>
      {wallet.items.length === 0 && <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-200">Você ainda não tem comissões. Vença uma disputa para começar.</div>}
      {wallet.items.map(i => {
        const st = PAYOUT[i.status]
        return (
          <div key={i.id} className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-white p-5 ring-1 ring-slate-200">
            <div>
              <p className="font-bold text-slate-900">{i.title}</p>
              <p className="text-xs text-slate-500">
                {i.status === 'RETIDA' ? `Libera em ${dataBr(i.availableAt)} (${i.daysLeft} dias)` : i.status === 'PAGA' && i.paidAt ? `Paga em ${dataBr(i.paidAt)}` : `Liberação: ${dataBr(i.availableAt)}`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${st?.cls ?? ''}`}>{st?.label ?? i.status}</span>
              <div className="text-right">
                <p className="text-lg font-bold text-slate-900">{brl(i.netAmount ?? i.amount)}</p>
                {i.advanceFee ? <p className="text-[11px] text-slate-400">bruto {brl(i.amount)} · taxa {brl(i.advanceFee)}</p> : null}
              </div>
              {i.status === 'RETIDA' && i.quote && i.quote.daysLeft > 0 && (
                <button onClick={() => onAntecipar(i)} className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Antecipar</button>
              )}
            </div>
          </div>
        )
      })}
    </section>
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

function ModalAntecipar({ item, onClose, onConfirm }: { item: WalletItem; onClose: () => void; onConfirm: () => Promise<{ success: boolean; error?: string }> }) {
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const q = item.quote!
  return (
    <Modal title="Antecipar comissão" onClose={onClose}>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between"><dt className="text-slate-500">Comissão</dt><dd className="font-semibold">{brl(item.amount)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Dias até a liberação</dt><dd className="font-semibold">{q.daysLeft}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Taxa de antecipação ({q.feePct}%)</dt><dd className="font-semibold text-red-700">−{brl(q.fee)}</dd></div>
        <div className="flex justify-between border-t border-slate-200 pt-2"><dt className="font-bold">Você recebe</dt><dd className="text-lg font-bold text-emerald-700">{brl(q.net)}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-slate-400">A taxa fica gravada no pedido. O pagamento é feito pela DeuAcordo.</p>
      {erro && <p className="mt-3 text-sm text-red-600">{erro}</p>}
      <button disabled={enviando} onClick={async () => { setEnviando(true); const r = await onConfirm(); if (!r.success) setErro(r.error || 'Erro.'); setEnviando(false) }}
        className="mt-5 w-full rounded-full bg-emerald-700 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
        {enviando ? 'Enviando…' : `Antecipar e receber ${brl(q.net)}`}
      </button>
    </Modal>
  )
}

function ModalProposta({ mesa, onClose, onEnviar }: { mesa: Mesa; onClose: () => void; onEnviar: (preco: number, nota: string) => Promise<{ success: boolean; error?: string }> }) {
  const atual = mesa.minhaProposta && mesa.minhaProposta.status === 'ATIVA' ? mesa.minhaProposta : null
  const [preco, setPreco] = useState(atual ? String(atual.unitPrice).replace('.', ',') : '')
  const [nota, setNota] = useState(atual?.note ?? '')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const qty = mesa.quantity || 1
  const base = mesa.targetValue ?? 0
  const p = Number(preco.replace(/\./g, '').replace(',', '.'))
  const valido = p > 0 && p < base
  const pct = valido ? ((base - p) / base) * 100 : 0
  const valorAcordo = valido ? p * qty : 0
  const fee = valorAcordo * (mesa.fee.feePct / 100)
  const comissao = fee * (mesa.fee.closerSharePct / 100)

  async function enviar() {
    if (!valido) { setErro('O preço deve ser maior que zero e menor que o preço pago hoje.'); return }
    if (pct < MIN_SAVING_PCT) { setErro(`A economia mínima para a empresa é de ${MIN_SAVING_PCT}%.`); return }
    setEnviando(true); setErro('')
    const r = await onEnviar(p, nota)
    if (!r.success) setErro(r.error || 'Erro ao enviar.')
    setEnviando(false)
  }

  return (
    <Modal title={atual ? 'Melhorar proposta' : 'Enviar proposta'} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">{mesa.title}: a empresa paga hoje <b className="text-slate-800">{brl(base)}</b> por unidade, {qty.toLocaleString('pt-BR')} unidades.</p>
        <label className="block text-xs font-semibold text-slate-600">Preço unitário que você consegue
          <input autoFocus inputMode="decimal" value={preco} onChange={e => setPreco(e.target.value)} placeholder="0,00" className={`${inputCls} mt-1.5`} />
        </label>
        <label className="block text-xs font-semibold text-slate-600">Condições (opcional, só a empresa vê)
          <textarea value={nota} onChange={e => setNota(e.target.value)} rows={3} placeholder="Prazo de pagamento, entrega, validade..." className={`${inputCls} mt-1.5`} />
        </label>
        <dl className="space-y-1.5 rounded-2xl bg-emerald-50 p-4 text-sm ring-1 ring-emerald-200">
          <div className="flex justify-between"><dt className="text-emerald-900">Economia para a empresa</dt><dd className="font-semibold text-emerald-900">{pct.toFixed(1)}%</dd></div>
          <div className="flex justify-between"><dt className="text-emerald-800">Valor do acordo</dt><dd className="text-emerald-800">{brl(valorAcordo)}</dd></div>
          <div className="flex justify-between border-t border-emerald-200 pt-1.5"><dt className="font-semibold text-emerald-900">Sua comissão se vencer</dt><dd className="font-bold text-emerald-900">{brl(comissao)}</dd></div>
        </dl>
        <p className="text-[11px] text-slate-400">Você não sabe se tem a melhor oferta: preço alto demais pode perder a disputa. A comissão é congelada na aprovação e fica retida por 45 dias.</p>
        {erro && <p className="text-sm font-medium text-red-600">{erro}</p>}
        <button disabled={enviando} onClick={enviar} className="w-full rounded-full bg-emerald-700 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          {enviando ? 'Enviando…' : atual ? 'Atualizar proposta' : 'Enviar proposta'}
        </button>
      </div>
    </Modal>
  )
}

const KIND_LABEL: Record<string, string> = {
  PUBLICADA: 'Mesa aberta', PROPOSTA: 'Sua proposta', CONTRAPROPOSTA: 'Nova rodada pedida pela empresa',
  APROVADA: 'Sua proposta venceu', CANCELADA: 'Mesa cancelada',
}

function ModalHistorico({ mesa, onClose }: { mesa: Mesa; onClose: () => void }) {
  type Round = { id: string; kind: string; authorRole: string; unitPrice: number | null; note: string | null; createdAt: Date }
  const [rounds, setRounds] = useState<Round[] | null>(null)
  const [nota, setNota] = useState('')
  const [erro, setErro] = useState('')
  const podeNotar = !!mesa.minhaProposta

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
                {r.kind === 'NOTA' ? (r.authorRole === 'EMPRESA' ? 'Nota da empresa' : 'Sua nota') : KIND_LABEL[r.kind] ?? r.kind}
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
          <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Pergunta ou nota para a empresa" className={inputCls} />
          <button onClick={salvar} disabled={!nota.trim()} className="rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">Enviar</button>
        </div>
      )}
      {erro && <p className="mt-3 text-sm text-red-600">{erro}</p>}
    </Modal>
  )
}
