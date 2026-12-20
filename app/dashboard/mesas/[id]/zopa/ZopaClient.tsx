'use client'

import { useMemo, useState, useTransition } from 'react'
import { saveDealZopa } from '@/app/actions/zopa'
import { calculateZopa, floorFromBreakdown, type Side, type ZopaResult } from '@/lib/zopa'

interface DealInfo {
  id: string
  title: string
  quantity: number
  baselinePrice: number | null
  status: string
}

interface BreakdownOption {
  id: string
  productName: string
  totalCurrentCost: number
  sellingPrice: number
}

interface SavedZopa {
  side: Side
  currency: string
  reservationPrice: number
  targetPrice: number
  batnaPrice: number | null
  batnaDescription: string | null
  counterpartEstimate: number | null
  costBreakdownId: string | null
  minMarginPct: number | null
}

const CONFIDENCE_LABEL = { ALTA: 'Confiança alta', MEDIA: 'Confiança média', BAIXA: 'Confiança baixa' } as const
const CONFIDENCE_STYLE = {
  ALTA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  MEDIA: 'bg-amber-50 text-amber-800 border-amber-200',
  BAIXA: 'bg-slate-100 text-slate-700 border-slate-200',
} as const

const toNum = (v: string) => {
  const n = parseFloat(v.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}
const toInput = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : String(n).replace('.', ',')

function Field({
  id, label, hint, value, onChange, placeholder,
}: {
  id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-800">{label}</label>
      <input
        id={id}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15"
      />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export default function ZopaClient({
  deal, breakdowns, saved,
}: {
  deal: DealInfo
  breakdowns: BreakdownOption[]
  saved: SavedZopa | null
}) {
  const [side, setSide] = useState<Side>(saved?.side ?? 'BUY')
  const [currency, setCurrency] = useState(saved?.currency ?? 'BRL')
  const [reservation, setReservation] = useState(toInput(saved?.reservationPrice ?? deal.baselinePrice))
  const [target, setTarget] = useState(toInput(saved?.targetPrice))
  const [batna, setBatna] = useState(toInput(saved?.batnaPrice))
  const [batnaDesc, setBatnaDesc] = useState(saved?.batnaDescription ?? '')
  const [estimateMode, setEstimateMode] = useState<'BREAKDOWN' | 'MANUAL'>(
    saved?.costBreakdownId ? 'BREAKDOWN' : breakdowns.length > 0 && !saved?.counterpartEstimate ? 'BREAKDOWN' : 'MANUAL',
  )
  const [breakdownId, setBreakdownId] = useState(saved?.costBreakdownId ?? breakdowns[0]?.id ?? '')
  const [minMargin, setMinMargin] = useState(toInput(saved?.minMarginPct ?? 8))
  const [manualEstimate, setManualEstimate] = useState(toInput(saved?.counterpartEstimate))
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const fmt = useMemo(() => {
    try {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency })
    } catch {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    }
  }, [currency])
  const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : fmt.format(n))

  const useBreakdown = side === 'BUY' && estimateMode === 'BREAKDOWN' && Boolean(breakdownId)
  const selectedBreakdown = breakdowns.find(b => b.id === breakdownId)
  const estimate = useBreakdown && selectedBreakdown
    ? floorFromBreakdown(selectedBreakdown.totalCurrentCost, toNum(minMargin) || 0)
    : toNum(manualEstimate)

  const preview = useMemo((): { result: ZopaResult | null; error: string | null } => {
    const r = toNum(reservation)
    const t = toNum(target)
    if (!Number.isFinite(r) || !Number.isFinite(t)) return { result: null, error: null }
    try {
      return {
        result: calculateZopa({
          side,
          reservationPrice: r,
          targetPrice: t,
          batnaPrice: Number.isFinite(toNum(batna)) ? toNum(batna) : null,
          counterpartEstimate: Number.isFinite(estimate) ? estimate : null,
          estimateFromBreakdown: useBreakdown,
          baselinePrice: deal.baselinePrice,
          quantity: deal.quantity,
        }),
        error: null,
      }
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : 'Dados inválidos.' }
    }
  }, [side, reservation, target, batna, estimate, useBreakdown, deal.baselinePrice, deal.quantity])

  function save() {
    setMessage(null)
    startTransition(async () => {
      const res = await saveDealZopa({
        dealId: deal.id,
        side,
        currency,
        reservationPrice: toNum(reservation),
        targetPrice: toNum(target),
        batnaPrice: Number.isFinite(toNum(batna)) ? toNum(batna) : null,
        batnaDescription: batnaDesc || null,
        counterpartEstimate: !useBreakdown && Number.isFinite(toNum(manualEstimate)) ? toNum(manualEstimate) : null,
        costBreakdownId: useBreakdown ? breakdownId : null,
        minMarginPct: useBreakdown ? toNum(minMargin) : null,
      })
      setMessage(res.success
        ? { kind: 'ok', text: 'ZOPA salva na mesa.' }
        : { kind: 'error', text: res.error ?? 'Erro ao salvar.' })
    })
  }

  const buy = side === 'BUY'
  const result = preview.result

  return (
    <div>
      <p className="text-sm font-semibold text-emerald-700">Deal Desk · ZOPA</p>
      <h1 className="mt-1 text-4xl font-bold tracking-tight md:text-5xl">{deal.title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-slate-600">
        Descubra a faixa em que o acordo é possível, por onde abrir e quando sair da mesa.
        {deal.baselinePrice ? <> Preço praticado hoje: <strong className="text-slate-900">{money(deal.baselinePrice)}</strong> por unidade, {deal.quantity} un.</> : null}
      </p>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Entradas */}
        <section className="space-y-6 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-8">
          <div>
            <p className="text-sm font-semibold text-slate-800">Lado da negociação</p>
            <div className="mt-2 inline-flex rounded-full bg-slate-100 p-1" role="group" aria-label="Lado da negociação">
              {(['BUY', 'SELL'] as const).map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  aria-pressed={side === s}
                  className={`min-h-11 rounded-full px-5 text-sm font-semibold transition ${side === s ? 'bg-emerald-700 text-white shadow' : 'text-slate-700 hover:text-slate-900'}`}
                >
                  {s === 'BUY' ? 'Compra' : 'Venda'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="reserva" label={buy ? 'Máximo que pagamos' : 'Mínimo que aceitamos'} hint="Preço de reserva, por unidade." value={reservation} onChange={setReservation} />
            <Field id="alvo" label="Preço-alvo" hint="Onde queremos fechar." value={target} onChange={setTarget} />
            <Field id="batna" label="BATNA (melhor alternativa)" hint={buy ? 'Ex.: outra cotação recebida.' : 'Ex.: oferta de outro cliente.'} value={batna} onChange={setBatna} />
            <div>
              <label htmlFor="moeda" className="block text-sm font-semibold text-slate-800">Moeda</label>
              <select id="moeda" value={currency} onChange={e => setCurrency(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15">
                {['BRL', 'USD', 'EUR', 'CNY'].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="batnaDesc" className="block text-sm font-semibold text-slate-800">De onde vem a BATNA? <span className="font-normal text-slate-500">(opcional)</span></label>
            <input id="batnaDesc" value={batnaDesc} onChange={e => setBatnaDesc(e.target.value)} placeholder="Fornecedor B, cotação de 12/12"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15" />
          </div>

          <div className="border-t border-slate-200 pt-6">
            <p className="text-sm font-semibold text-slate-800">{buy ? 'Piso estimado do fornecedor' : 'Teto estimado do comprador'}</p>
            {buy && (
              <div className="mt-2 inline-flex rounded-full bg-slate-100 p-1" role="group" aria-label="Origem da estimativa">
                {(['BREAKDOWN', 'MANUAL'] as const).map(m => (
                  <button key={m} type="button" onClick={() => setEstimateMode(m)} aria-pressed={estimateMode === m}
                    className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${estimateMode === m ? 'bg-white text-slate-900 shadow' : 'text-slate-600'}`}>
                    {m === 'BREAKDOWN' ? 'Pelo AI Breakdown' : 'Informar valor'}
                  </button>
                ))}
              </div>
            )}

            {buy && estimateMode === 'BREAKDOWN' ? (
              breakdowns.length === 0 ? (
                <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
                  Nenhuma análise de custo nesta empresa ainda. Monte uma no{' '}
                  <a href="/dashboard/ai-breakdown" className="font-semibold text-emerald-700 hover:underline">AI Breakdown</a>{' '}
                  ou informe o valor manualmente.
                </p>
              ) : (
                <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <div>
                    <label htmlFor="bd" className="block text-sm font-semibold text-slate-800">Análise de custo</label>
                    <select id="bd" value={breakdownId} onChange={e => setBreakdownId(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15">
                      {breakdowns.map(b => <option key={b.id} value={b.id}>{b.productName} · custo {money(b.totalCurrentCost)}</option>)}
                    </select>
                  </div>
                  <Field id="margem" label="Margem mínima (%)" value={minMargin} onChange={setMinMargin} />
                  <p className="text-xs text-slate-500 sm:col-span-2">
                    Piso = custo do Breakdown + margem mínima: <strong className="text-slate-800">{money(Number.isFinite(estimate) ? estimate : null)}</strong>
                  </p>
                </div>
              )
            ) : (
              <div className="mt-3">
                <Field id="estimativa" label={buy ? 'Piso do fornecedor' : 'Teto do comprador'} hint={buy ? 'Quanto você acha que ele aceita, no mínimo.' : 'Pesquisa de mercado ou histórico do cliente.'} value={manualEstimate} onChange={setManualEstimate} placeholder="Opcional" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-6">
            <button type="button" onClick={save} disabled={pending || !result}
              className="min-h-12 rounded-full bg-emerald-700 px-7 text-base font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
              {pending ? 'Salvando…' : 'Salvar ZOPA na mesa'}
            </button>
            {message && (
              <p role="status" className={`text-sm font-medium ${message.kind === 'ok' ? 'text-emerald-800' : 'text-red-700'}`}>{message.text}</p>
            )}
          </div>
        </section>

        {/* Resultado */}
        <section className="space-y-6">
          {preview.error && (
            <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-amber-900">{preview.error}</div>
          )}
          {!result && !preview.error && (
            <div className="rounded-3xl bg-white p-8 text-slate-600 shadow-sm ring-1 ring-slate-200">
              Preencha o preço limite e o alvo para ver a ZOPA.
            </div>
          )}
          {result && (
            <>
              <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-2xl font-bold tracking-tight">
                    {result.hasZopa === false ? 'Sem zona de acordo' : result.hasZopa ? 'Existe acordo possível' : 'ZOPA parcial'}
                  </h2>
                  <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${CONFIDENCE_STYLE[result.confidence]}`}>
                    {CONFIDENCE_LABEL[result.confidence]}
                  </span>
                </div>
                <ZopaBar result={result} side={side} estimate={Number.isFinite(estimate) ? estimate : null} baseline={deal.baselinePrice} money={money} />
                <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {[
                    { t: 'Abrir em', v: money(result.openingPrice), c: 'text-emerald-800' },
                    { t: 'Alvo', v: money(result.effectiveTarget), c: 'text-slate-900' },
                    { t: 'Sair da mesa', v: money(result.walkAwayPrice), c: 'text-red-700' },
                    { t: 'ZOPA', v: result.zopaLow !== null ? `${money(result.zopaLow)} a ${money(result.zopaHigh)}` : '—', c: 'text-slate-900' },
                  ].map(k => (
                    <div key={k.t}>
                      <dt className="text-xs font-medium text-slate-500">{k.t}</dt>
                      <dd className={`mt-1 text-lg font-bold tracking-tight ${k.c}`}>{k.v}</dd>
                    </div>
                  ))}
                </dl>
                {result.savingAtTarget !== null && (
                  <p className="mt-6 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">
                    {buy ? 'Saving' : 'Receita adicional'} no alvo: <strong>{money(result.savingAtTarget)}</strong>
                    {' '}· na abertura: <strong>{money(result.savingAtOpening)}</strong> (total da mesa, frente ao preço de hoje).
                  </p>
                )}
              </div>

              <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 md:p-8">
                <h3 className="text-lg font-bold">Plano de concessões</h3>
                <p className="mt-1 text-sm text-slate-600">Concessões cada vez menores mostram à outra parte que você está chegando ao limite.</p>
                <ol className="mt-4 divide-y divide-slate-100">
                  {result.concessions.map((c, i) => (
                    <li key={c.label} className="flex items-center justify-between gap-4 py-3">
                      <span className="flex items-center gap-3 text-sm font-medium text-slate-700">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i === result.concessions.length - 1 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>{i + 1}</span>
                        {c.label}
                      </span>
                      <span className="font-semibold tabular-nums">{money(c.price)}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {result.insights.length > 0 && (
                <ul className="space-y-2 rounded-3xl bg-slate-100 p-6 text-sm text-slate-700">
                  {result.insights.map(t => <li key={t} className="flex gap-2"><span aria-hidden="true" className="text-emerald-700">•</span>{t}</li>)}
                </ul>
              )}
              <p className="text-xs text-slate-500">A ZOPA é confidencial: só pessoas da sua empresa veem estes valores.</p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function ZopaBar({
  result, side, estimate, baseline, money,
}: {
  result: ZopaResult; side: Side; estimate: number | null; baseline: number | null; money: (n: number | null) => string
}) {
  const points = [result.openingPrice, result.effectiveTarget, result.walkAwayPrice, estimate, baseline]
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  const min = Math.min(...points)
  const max = Math.max(...points)
  const pad = (max - min) * 0.08 || max * 0.05 || 1
  const lo = min - pad
  const hi = max + pad
  const pos = (n: number) => `${((n - lo) / (hi - lo)) * 100}%`

  const markers = [
    { v: result.openingPrice, label: 'Abertura', color: 'bg-emerald-700' },
    { v: result.effectiveTarget, label: 'Alvo', color: 'bg-slate-900' },
    { v: result.walkAwayPrice, label: 'Limite', color: 'bg-red-600' },
    ...(estimate !== null ? [{ v: estimate, label: side === 'BUY' ? 'Piso fornecedor' : 'Teto comprador', color: 'bg-amber-500' }] : []),
    ...(baseline ? [{ v: baseline, label: 'Hoje', color: 'bg-slate-400' }] : []),
  ]

  return (
    <div className="mt-8" aria-label="Faixa de negociação">
      <div className="relative h-3 rounded-full bg-slate-100">
        {result.zopaLow !== null && result.zopaHigh !== null && (
          <div className="absolute inset-y-0 rounded-full bg-emerald-200" style={{ left: pos(result.zopaLow), width: `calc(${pos(result.zopaHigh)} - ${pos(result.zopaLow)})` }} />
        )}
        {markers.map(m => (
          <span key={m.label} title={`${m.label}: ${money(m.v)}`} className={`absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${m.color}`} style={{ left: pos(m.v) }} />
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
        {markers.map(m => (
          <li key={m.label} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${m.color}`} aria-hidden="true" />
            {m.label}: <strong className="text-slate-900">{money(m.v)}</strong>
          </li>
        ))}
        {result.zopaLow !== null && (
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-full bg-emerald-200" aria-hidden="true" />Zona de acordo</li>
        )}
      </ul>
    </div>
  )
}
