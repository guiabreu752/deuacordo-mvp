'use client'

// app/dashboard/empresa/page.tsx
// Deal Desk: mesas de negociação da empresa.
// Toda a lógica (Server Actions, aprovação, criação de mesa) foi preservada; só a interface mudou.

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import { getDealsByUser, createDeal, aprovarSaving } from '@/app/actions/deals'
import { registerCompanyOnDemand, getCompanyData } from '@/app/actions/user'
import AppShell, { Spinner, Stat, StatusPill, PrimaryButton, brl } from '@/app/components/AppShell'

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15'
const labelCls = 'mb-1.5 block text-xs font-semibold text-slate-600'

const LISTA_CATEGORIAS_B2B = [
  'Aço, Ferro e Metalurgia',
  'Alimentos e Bebidas (Atacado)',
  'Automação Industrial e Robótica',
  'Automotivo e Peças de Frota',
  'Embalagens de Papelão e Ondulados',
  'Embalagens Plásticas e Flexíveis',
  'Logística, Fretes e Armazenagem',
  'Software, SaaS e Licenciamento de TI',
  'Telecomunicações e Nuvem',
  'Outras Categorias',
]


interface FormNovaMesa {
  produto: string
  quantidade: string
  unidade: string
  baseline: string
  preco_alvo: string
  prazo: string
  modeloAcordo: 'SAVING_20' | 'OPERACAO_1_5'
  categoria: string
  requisitosCloser: string
  visibilidade: 'PUBLICA' | 'PRIVADA'
}

// ─────────────────────────────────────────────────────────────
// ETAPAS DA MESA
// ─────────────────────────────────────────────────────────────
const ETAPAS = [
  { key: 'IN_NEGOTIATION', label: 'Negociação' },
  { key: 'PENDING_APPROVAL', label: 'Aprovação' },
  { key: 'APPROVED', label: 'Concluída' },
]

function Etapas({ status }: { status: string }) {
  if (status === 'REJECTED') {
    return <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">Mesa cancelada</p>
  }
  const atual = status === 'DRAFT' ? -1 : ETAPAS.findIndex(e => e.key === status)
  return (
    <ol className="flex items-center gap-2">
      {ETAPAS.map((e, i) => {
        const feito = i < atual
        const agora = i === atual
        return (
          <li key={e.key} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                feito || (agora && status === 'APPROVED')
                  ? 'bg-emerald-700 text-white'
                  : agora
                    ? 'bg-emerald-100 text-emerald-800 ring-2 ring-emerald-700'
                    : 'bg-slate-100 text-slate-400'
              }`}
            >
              {feito || (agora && status === 'APPROVED') ? '✓' : i + 1}
            </span>
            <span className={`text-xs font-semibold ${agora || feito ? 'text-slate-900' : 'text-slate-400'}`}>{e.label}</span>
            {i < ETAPAS.length - 1 && <span className={`h-px flex-1 ${feito ? 'bg-emerald-700' : 'bg-slate-200'}`} />}
          </li>
        )
      })}
    </ol>
  )
}

// ─────────────────────────────────────────────────────────────
// SAVINGS POR MÊS
// ─────────────────────────────────────────────────────────────
function GraficoTemporal({ mesas }: { mesas: any[] }) {
  const meses = useMemo(() => {
    const hoje = new Date()
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - (5 - i), 1)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const label = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')
      const doMes = mesas.filter(m => {
        const md = new Date(m.createdAt)
        return `${md.getFullYear()}-${String(md.getMonth() + 1).padStart(2, '0')}` === key
      })
      return { key, label, saving: doMes.reduce((s, m) => s + (m.savingValue ?? 0), 0), count: doMes.length }
    })
  }, [mesas])

  const max = Math.max(...meses.map(m => m.saving), 1)
  const total = meses.reduce((s, m) => s + m.saving, 0)

  return (
    <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">Saving por mês</h2>
          <p className="text-[13px] text-slate-500">Últimos 6 meses, pela data de abertura da mesa</p>
        </div>
        {total > 0 && <p className="text-lg font-bold text-emerald-700">{brl(total)}</p>}
      </div>
      <div className="mt-5 flex h-32 items-end gap-3">
        {meses.map(m => {
          const pct = (m.saving / max) * 100
          return (
            <div key={m.key} className="group flex h-full flex-1 flex-col items-center justify-end gap-2">
              <div className="relative flex w-full flex-1 items-end">
                <div
                  className={`w-full rounded-t-lg transition-all ${m.saving > 0 ? 'bg-emerald-600' : 'bg-slate-100'}`}
                  style={{ height: `${Math.max(m.saving > 0 ? pct : 4, 4)}%` }}
                />
                {m.saving > 0 && (
                  <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                    {brl(m.saving)}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium capitalize text-slate-400">{m.label}</span>
            </div>
          )
        })}
      </div>
      {total === 0 && <p className="mt-3 text-center text-[13px] text-slate-400">O gráfico preenche quando houver saving aprovado.</p>}
    </section>
  )
}

// ─────────────────────────────────────────────────────────────
// MODAL: NOVA MESA
// ─────────────────────────────────────────────────────────────
function ModalNovaMesa({ onClose, onSalvar, salvando }: {
  onClose: () => void
  onSalvar: (f: FormNovaMesa) => Promise<void>
  salvando: boolean
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [form, setForm] = useState<FormNovaMesa>({
    produto: '', quantidade: '1', unidade: 'un', baseline: '', preco_alvo: '', prazo: '15',
    modeloAcordo: 'SAVING_20', categoria: 'Embalagens de Papelão e Ondulados',
    requisitosCloser: '', visibilidade: 'PUBLICA',
  })
  const [erroLocal, setErroLocal] = useState('')
  const set = (k: keyof FormNovaMesa) => (v: string) => setForm(p => ({ ...p, [k]: v }))

  const preview = useMemo(() => {
    const a = parseFloat(form.baseline.replace(',', '.')) || 0
    const b = parseFloat(form.preco_alvo.replace(',', '.')) || 0
    const qty = parseInt(form.quantidade) || 1
    if (!a || !b || b >= a) return null
    return { valor: (a - b) * qty, pct: (((a - b) / a) * 100).toFixed(1) }
  }, [form.baseline, form.preco_alvo, form.quantidade])

  async function submit() {
    if (!form.produto.trim()) { setErroLocal('Informe o produto ou insumo.'); return }
    if (!form.baseline) { setErroLocal('Informe o preço atual pago por unidade.'); return }
    setErroLocal('')
    await onSalvar(form)
  }

  function avancar() {
    if (!form.produto.trim()) { setErroLocal('Informe o produto.'); return }
    if (!form.baseline) { setErroLocal('Informe o preço atual.'); return }
    setErroLocal('')
    setStep(2)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-[560px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex-shrink-0 border-b border-slate-100 px-6 pb-4 pt-6 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700">Passo {step} de 2</p>
              <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900">Abrir mesa de negociação</h2>
              <p className="mt-0.5 text-[13px] text-slate-500">Sua identidade fica protegida: os Closers operam pela DeuAcordo.</p>
            </div>
            <button
              type="button" onClick={onClose} aria-label="Fechar"
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              ✕
            </button>
          </div>
          <div className="mt-4 flex gap-1.5">
            <span className="h-1 flex-1 rounded-full bg-emerald-700" />
            <span className={`h-1 flex-1 rounded-full ${step === 2 ? 'bg-emerald-700' : 'bg-slate-200'}`} />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-7">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className={labelCls}>Produto ou insumo *</label>
                <input value={form.produto} placeholder="Ex: Caixas de papelão ondulado 30x20x15cm"
                  onChange={e => set('produto')(e.target.value)} className={inputCls} />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Categoria *</label>
                  <select value={form.categoria} onChange={e => set('categoria')(e.target.value)} className={inputCls}>
                    {LISTA_CATEGORIAS_B2B.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Modelo de acordo *</label>
                  <select value={form.modeloAcordo} onChange={e => set('modeloAcordo')(e.target.value)} className={inputCls}>
                    <option value="SAVING_20">Success fee: 20% do saving</option>
                    <option value="OPERACAO_1_5">Taxa fixa: 1,5% do volume</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelCls}>Quantidade *</label>
                  <input type="number" value={form.quantidade} placeholder="1"
                    onChange={e => set('quantidade')(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Preço atual (R$/un) *</label>
                  <input value={form.baseline} placeholder="Ex: 3,50" inputMode="decimal"
                    onChange={e => set('baseline')(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Preço alvo (R$/un)</label>
                  <input value={form.preco_alvo} placeholder="Ex: 2,80" inputMode="decimal"
                    onChange={e => set('preco_alvo')(e.target.value)} className={inputCls} />
                </div>
              </div>

              <div>
                <label className={labelCls}>Prazo para resultado</label>
                <select value={form.prazo} onChange={e => set('prazo')(e.target.value)} className={inputCls}>
                  <option value="7">7 dias (urgente)</option>
                  <option value="15">15 dias (padrão)</option>
                  <option value="30">30 dias (sem pressa)</option>
                </select>
              </div>

              {preview && (
                <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
                  <p className="text-xs font-semibold text-emerald-800">Economia estimada se atingir o preço alvo</p>
                  <div className="mt-1 flex items-baseline gap-3">
                    <p className="text-2xl font-bold tracking-tight text-emerald-800">{brl(preview.valor)}</p>
                    <span className="text-sm font-semibold text-emerald-700">{preview.pct}% a menos</span>
                  </div>
                  <p className="mt-1 text-xs text-emerald-700">Valor bruto, antes do fee da plataforma.</p>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label className={labelCls}>Perfil desejado para o negociador (opcional)</label>
                <textarea value={form.requisitosCloser}
                  placeholder="Ex: experiência em negociação industrial de alto volume e conhecimento do setor."
                  onChange={e => set('requisitosCloser')(e.target.value)}
                  className={`${inputCls} resize-none`} rows={4} />
              </div>

              <fieldset>
                <legend className={labelCls}>Quem pode ver a mesa</legend>
                <div className="space-y-2">
                  {[
                    { value: 'PUBLICA', title: 'Pública', desc: 'Qualquer Closer da rede DeuAcordo pode ver e disputar.' },
                    { value: 'PRIVADA', title: 'Privada', desc: 'Só Closers homologados no seu segmento.' },
                  ].map(op => (
                    <label key={op.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl p-4 ring-1 transition ${
                        form.visibilidade === op.value ? 'bg-emerald-50 ring-emerald-600' : 'bg-white ring-slate-200 hover:bg-slate-50'
                      }`}>
                      <input type="radio" name="visibilidade" value={op.value}
                        checked={form.visibilidade === op.value}
                        onChange={() => set('visibilidade')(op.value)}
                        className="mt-1 accent-emerald-700" />
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{op.title}</span>
                        <span className="block text-[13px] text-slate-500">{op.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                <p className="text-sm font-semibold text-slate-900">Protocolo duplo-cego</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
                  A negociação é conduzida em nome da DeuAcordo.com. O Closer nunca vê o nome da sua empresa nem o do seu fornecedor atual.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex-shrink-0 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:px-7">
          {erroLocal && (
            <p className="mb-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 ring-1 ring-red-200">{erroLocal}</p>
          )}
          <div className="flex gap-3">
            <button
              type="button" onClick={step === 1 ? onClose : () => setStep(1)}
              className="flex-1 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50"
            >
              {step === 1 ? 'Cancelar' : 'Voltar'}
            </button>
            {step === 1 ? (
              <button
                type="button" onClick={avancar}
                className="flex-[2] rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
              >
                Continuar
              </button>
            ) : (
              <button
                type="button" onClick={submit} disabled={salvando}
                className="flex-[2] rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
              >
                {salvando ? 'Abrindo mesa…' : 'Abrir mesa'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// MODAL: DETALHE DA MESA
// ─────────────────────────────────────────────────────────────
function ModalDetalhes({ mesa, onClose, onAprovar, aprovando }: {
  mesa: any; onClose: () => void
  onAprovar: (id: string) => Promise<void>
  aprovando: boolean
}) {
  const qty = mesa.quantity || 1
  const targetUnit = mesa.targetValue ?? 0
  const targetTotal = targetUnit * qty
  const saving = mesa.savingValue ?? 0
  const fee = saving * 0.2
  const liquido = saving - fee
  const pctSaving = targetTotal > 0 ? ((saving / targetTotal) * 100).toFixed(1) : '0'

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex-shrink-0 border-b border-slate-100 px-6 pb-5 pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold tracking-wider text-slate-400">#{mesa.id.slice(0, 8).toUpperCase()}</p>
              <h2 className="mt-1 text-xl font-bold leading-snug tracking-tight text-slate-900">{mesa.title}</h2>
              <div className="mt-2"><StatusPill status={mesa.status} /></div>
            </div>
            <button
              type="button" onClick={onClose} aria-label="Fechar"
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              ✕
            </button>
          </div>
          <div className="mt-5"><Etapas status={mesa.status} /></div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: `Baseline (${qty}×)`, value: brl(targetTotal), sub: `${brl(targetUnit)} por un.` },
              { label: 'Saving gerado', value: saving > 0 ? brl(saving) : '—', sub: saving > 0 ? `${pctSaving}% do baseline` : 'Em negociação', brand: true },
              { label: 'Ganho líquido', value: saving > 0 ? brl(liquido) : '—', sub: saving > 0 ? `Após fee de ${brl(fee)}` : '—' },
            ].map(c => (
              <div key={c.label} className="rounded-2xl bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">{c.label}</p>
                <p className={`mt-1 text-lg font-bold tracking-tight ${c.brand ? 'text-emerald-700' : 'text-slate-900'}`}>{c.value}</p>
                <p className="mt-0.5 text-xs text-slate-400">{c.sub}</p>
              </div>
            ))}
          </div>

          {saving > 0 && (
            <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
              <p className="text-xs font-semibold text-emerald-800">Divisão do saving</p>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-emerald-900">Saving bruto</dt><dd className="font-semibold text-emerald-900">{brl(saving)}</dd></div>
                <div className="flex justify-between"><dt className="text-emerald-800">Fee DeuAcordo (20%)</dt><dd className="font-semibold text-emerald-800">−{brl(fee)}</dd></div>
                <div className="flex justify-between border-t border-emerald-200 pt-1.5"><dt className="font-semibold text-emerald-900">Ganho líquido da empresa</dt><dd className="font-bold text-emerald-900">{brl(liquido)}</dd></div>
              </dl>
            </div>
          )}

          <dl className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
            {[
              { label: 'Aberta em', value: new Date(mesa.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) },
              { label: 'Quantidade', value: `${qty} unidade(s)` },
              mesa.categoria ? { label: 'Categoria', value: mesa.categoria } : null,
            ].filter(Boolean).map(row => row && (
              <div key={row.label} className="flex justify-between gap-4 px-4 py-3 text-sm">
                <dt className="text-slate-500">{row.label}</dt>
                <dd className="text-right font-semibold text-slate-900">{row.value}</dd>
              </div>
            ))}
          </dl>

          <Link href={`/dashboard/mesas/${mesa.id}/zopa`}
            className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-200 transition hover:ring-emerald-600">
            <span>
              <span className="block text-sm font-semibold text-slate-900">Calcular a ZOPA da mesa</span>
              <span className="block text-[13px] text-slate-500">Faixa de acordo, preço de abertura e limite para sair</span>
            </span>
            <span className="text-lg font-bold text-emerald-700" aria-hidden="true">›</span>
          </Link>

          {mesa.status === 'PENDING_APPROVAL' && (
            <div className="rounded-2xl bg-emerald-900 p-5 text-white">
              <p className="text-base font-bold">Proposta pronta para aprovação</p>
              <p className="mt-1 text-sm text-emerald-100">
                Economia de <strong>{pctSaving}%</strong>. Ganho líquido depois do fee: <strong>{brl(liquido)}</strong>.
              </p>
              <button
                type="button" onClick={() => onAprovar(mesa.id)} disabled={aprovando}
                className="mt-4 w-full rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50 disabled:opacity-60"
              >
                {aprovando ? 'Confirmando…' : 'Aprovar e confirmar saving'}
              </button>
            </div>
          )}

          {mesa.status === 'APPROVED' && (
            <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-center text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
              Saving de {brl(liquido)} confirmado.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// PÁGINA
// ─────────────────────────────────────────────────────────────
const FILTROS: { key: string; label: string }[] = [
  { key: 'ALL', label: 'Todas' },
  { key: 'IN_NEGOTIATION', label: 'Em negociação' },
  { key: 'PENDING_APPROVAL', label: 'Aguardando aprovação' },
  { key: 'APPROVED', label: 'Concluídas' },
]

export default function DashboardEmpresaPage() {
  const router = useRouter()

  const [user, setUser]               = useState<User | null>(null)
  const [empresaNome, setEmpresaNome] = useState('Minha Empresa B2B')
  const [mesas, setMesas]             = useState<any[]>([])
  const [carregando, setCarregando]   = useState(true)
  const [erroFetch, setErroFetch]     = useState('')
  const [modalNova, setModalNova]     = useState(false)
  const [salvando, setSalvando]       = useState(false)
  const [mesaDetalhe, setMesaDetalhe] = useState<any | null>(null)
  const [aprovando, setAprovando]     = useState(false)
  const [saindo, setSaindo]           = useState(false)
  const [filtro, setFiltro]           = useState('ALL')
  const [busca, setBusca]             = useState('')

  // ── Data Fetching ──────────────────────────────────────────
  const buscarDadosEmpresaEMesas = useCallback(async (userId: string) => {
    setErroFetch('')
    const [dealsRes, compRes] = await Promise.all([
      getDealsByUser(userId),
      getCompanyData(userId),
    ])
    if (dealsRes.success && dealsRes.data)  setMesas(dealsRes.data)
    else                                     setErroFetch(dealsRes.error || 'Erro ao carregar mesas.')
    if (compRes.success && compRes.organization?.name) setEmpresaNome(compRes.organization.name)
  }, [])

  useEffect(() => {
    let mounted = true
    async function init() {
      const { data: { user: u } } = await supabase.auth.getUser()
      if (!mounted) return
      if (!u) { router.replace('/login'); return }
      setUser(u)
      let orgId = u.user_metadata?.organizationId
      if (!orgId) {
        const companyName = u.user_metadata?.nome_completo
          ? `Empresa de ${u.user_metadata.nome_completo}`
          : 'Minha Empresa'
        const regRes = await registerCompanyOnDemand({ userId: u.id, companyName })
        if (regRes.success && regRes.organization?.id) orgId = regRes.organization.id
      }
      await buscarDadosEmpresaEMesas(u.id)
      if (mounted) setCarregando(false)
    }
    init()
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') router.replace('/login')
    })
    return () => { mounted = false; subscription.unsubscribe() }
  }, [router, buscarDadosEmpresaEMesas])

  async function sair() {
    setSaindo(true)
    await supabase.auth.signOut()
    router.replace('/login')
  }

  async function criarMesa(form: FormNovaMesa) {
    if (!user) return
    setSalvando(true)
    try {
      const orgId = user.user_metadata?.organizationId || 'default-org-id'
      const res   = await createDeal({
        title:          form.produto.trim(),
        quantity:       parseInt(form.quantidade) || 1,
        targetValue:    parseFloat(form.baseline.replace(',', '.')) || 0,
        currentValue:   parseFloat(form.preco_alvo.replace(',', '.')) || 0,
        organizationId: orgId,
        createdById:    user.id,
      })
      if (!res.success) throw new Error(res.error)
      await buscarDadosEmpresaEMesas(user.id)
      setModalNova(false)
    } catch (err: unknown) {
      setErroFetch(err instanceof Error ? err.message : 'Erro ao criar mesa.')
    } finally { setSalvando(false) }
  }

  async function handleAprovarMesa(mesaId: string) {
    if (!user) return
    setAprovando(true)
    try {
      const res = await aprovarSaving(mesaId)
      if (!res.success) throw new Error(res.error)
      await buscarDadosEmpresaEMesas(user.id)
      setMesaDetalhe(null)
    } catch (err: unknown) {
      setErroFetch(err instanceof Error ? err.message : 'Erro ao aprovar mesa.')
    } finally { setAprovando(false) }
  }

  // ── Métricas ───────────────────────────────────────────────
  const totalSaving   = mesas.reduce((s, m) => s + (m.savingValue ?? 0), 0)
  const totalBaseline = mesas.reduce((s, m) => s + ((m.targetValue ?? 0) * (m.quantity || 1)), 0)
  const mesasAtivas   = mesas.filter(m => m.status === 'IN_NEGOTIATION').length
  const mesasAgAprv   = mesas.filter(m => m.status === 'PENDING_APPROVAL').length
  const mesasConc     = mesas.filter(m => m.status === 'APPROVED').length
  const taxaMedia     = totalBaseline > 0 ? (totalSaving / totalBaseline * 100) : 0
  const liquidoTotal  = totalSaving * 0.80

  if (carregando) return <Spinner />

  const nomeUsuario = (user?.user_metadata?.nome_completo as string | undefined)?.split(' ')[0]
    ?? user?.email?.split('@')[0]
    ?? 'Usuário'

  const contagem = (k: string) => (k === 'ALL' ? mesas.length : mesas.filter(m => m.status === k).length)
  const visiveis = mesas.filter(m => {
    if (filtro !== 'ALL' && m.status !== filtro) return false
    const q = busca.trim().toLowerCase()
    if (!q) return true
    return String(m.title ?? '').toLowerCase().includes(q) || String(m.id).toLowerCase().startsWith(q.replace('#', ''))
  })

  return (
    <AppShell
      active="dealdesk"
      userName={nomeUsuario}
      userEmail={user?.email}
      orgName={empresaNome}
      onLogout={sair}
      loggingOut={saindo}
      title="Deal Desk"
      subtitle={empresaNome}
      actions={<PrimaryButton onClick={() => setModalNova(true)}>+ Abrir mesa</PrimaryButton>}
    >
      <div className="space-y-6">
        {erroFetch && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ring-1 ring-red-200">
            <span>{erroFetch}</span>
            <button type="button" onClick={() => user && buscarDadosEmpresaEMesas(user.id)} className="ml-auto font-semibold underline hover:no-underline">
              Tentar de novo
            </button>
          </div>
        )}

        {mesasAgAprv > 0 && (
          <button
            type="button" onClick={() => setFiltro('PENDING_APPROVAL')}
            className="flex w-full items-center justify-between gap-4 rounded-2xl bg-amber-50 px-5 py-4 text-left ring-1 ring-amber-200 transition hover:bg-amber-100/70"
          >
            <span>
              <span className="block text-sm font-semibold text-amber-900">
                {mesasAgAprv} {mesasAgAprv > 1 ? 'propostas aguardam' : 'proposta aguarda'} a sua aprovação
              </span>
              <span className="block text-xs text-amber-800">Abra a mesa, confira o saving e confirme.</span>
            </span>
            <span className="text-sm font-semibold text-amber-900">Ver ›</span>
          </button>
        )}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            tone="brand" label="Saving acumulado" value={brl(totalSaving)}
            hint={totalSaving > 0 ? `Líquido ${brl(liquidoTotal)} · média ${taxaMedia.toFixed(1)}%` : 'Aparece quando uma mesa for aprovada'}
          />
          <Stat label="Em negociação" value={String(mesasAtivas)} hint="mesas abertas agora" />
          <Stat tone={mesasAgAprv > 0 ? 'warn' : 'default'} label="Aguardando aprovação" value={String(mesasAgAprv)} hint="propostas prontas" />
          <Stat label="Concluídas" value={String(mesasConc)} hint="savings confirmados" />
        </section>

        <GraficoTemporal mesas={mesas} />

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold tracking-tight text-slate-900">Mesas de negociação</h2>
            <input
              value={busca} onChange={e => setBusca(e.target.value)}
              placeholder="Buscar por produto ou código"
              className="w-full rounded-full border border-slate-200 bg-white px-4 py-2 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 sm:w-72"
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            {FILTROS.map(f => (
              <button
                key={f.key} type="button" onClick={() => setFiltro(f.key)}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
                  filtro === f.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label} <span className={filtro === f.key ? 'text-slate-300' : 'text-slate-400'}>{contagem(f.key)}</span>
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200">
            {mesas.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <h3 className="text-lg font-bold text-slate-900">Nenhuma mesa ainda</h3>
                <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                  Informe o produto e o preço que você paga hoje. Um Closer assume a negociação e você só paga sobre o saving.
                </p>
                <div className="mt-5"><PrimaryButton onClick={() => setModalNova(true)}>Abrir a primeira mesa</PrimaryButton></div>
              </div>
            ) : visiveis.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-slate-500">Nenhuma mesa nesse filtro.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visiveis.map(mesa => {
                  const qty = mesa.quantity || 1
                  const saving = mesa.savingValue ?? 0
                  const pendente = mesa.status === 'PENDING_APPROVAL'
                  return (
                    <li key={mesa.id}>
                      <button
                        type="button" onClick={() => setMesaDetalhe(mesa)}
                        className={`flex w-full flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 text-left transition sm:px-6 ${
                          pendente ? 'bg-amber-50/50 hover:bg-amber-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1 basis-52">
                          <p className="truncate text-[15px] font-semibold text-slate-900">{mesa.title}</p>
                          <p className="text-xs text-slate-500">
                            #{mesa.id.slice(0, 8).toUpperCase()} · {qty} un. ·{' '}
                            {new Date(mesa.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                          </p>
                        </div>
                        <div className="w-32 text-right">
                          <p className="text-[11px] text-slate-400">Baseline</p>
                          <p className="text-sm font-semibold text-slate-900">{brl((mesa.targetValue ?? 0) * qty)}</p>
                        </div>
                        <div className="w-32 text-right">
                          <p className="text-[11px] text-slate-400">Ganho líquido</p>
                          <p className={`text-sm font-semibold ${saving > 0 ? 'text-emerald-700' : 'text-slate-300'}`}>
                            {saving > 0 ? brl(saving * 0.8) : '—'}
                          </p>
                        </div>
                        <div className="w-44"><StatusPill status={mesa.status} /></div>
                        <span className="hidden text-lg text-slate-300 sm:block" aria-hidden="true">›</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      {modalNova && <ModalNovaMesa onClose={() => setModalNova(false)} onSalvar={criarMesa} salvando={salvando} />}
      {mesaDetalhe && <ModalDetalhes mesa={mesaDetalhe} onClose={() => setMesaDetalhe(null)} onAprovar={handleAprovarMesa} aprovando={aprovando} />}
    </AppShell>
  )
}
