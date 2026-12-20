'use client'

// app/dashboard/empresa/page.tsx
// Deal Desk: mesas de negociação da empresa.
// Toda a lógica (Server Actions, aprovação, criação de mesa) foi preservada; só a interface mudou.

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import {
  getDealsByUser, createDeal, contraproporMesa, cancelarMesa,
  publicarMesa, definirPrazo, registrarNota, getDealRounds, getDealProposals, aprovarProposta,
} from '@/app/actions/deals'
import { BadgeMedal } from '@/app/components/BadgeCard'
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
  rascunho: boolean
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
      return { key, label, saving: doMes.filter(m => m.status === 'APPROVED').reduce((s, m) => s + (m.savingValue ?? 0), 0), count: doMes.length }
    })
  }, [mesas])

  const max = Math.max(...meses.map(m => m.saving), 1)
  const total = meses.reduce((s, m) => s + m.saving, 0)

  return (
    <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">Saving por mês</h2>
          <p className="text-[13px] text-slate-500">Saving confirmado nos últimos 6 meses, pela data de abertura da mesa</p>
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
    requisitosCloser: '', visibilidade: 'PUBLICA', rascunho: false,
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
    const a = parseFloat(form.baseline.replace(',', '.')) || 0
    const b = parseFloat(form.preco_alvo.replace(',', '.')) || 0
    if (a <= 0) { setErroLocal('O preço atual deve ser maior que zero.'); return }
    if (b > 0 && b >= a) { setErroLocal('O preço alvo deve ser menor que o preço atual.'); return }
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
                    <option value="SAVING_20">Fee sobre o valor do acordo, pelo seu badge</option>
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
                  <label className={labelCls}>Preço alvo (R$/un) <span className="font-normal text-slate-400">· visível só para Closers premium</span></label>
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

              <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                <input type="checkbox" checked={form.rascunho}
                  onChange={e => setForm(p => ({ ...p, rascunho: e.target.checked }))}
                  className="mt-1 accent-emerald-700" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Salvar como rascunho</span>
                  <span className="block text-[13px] text-slate-500">A mesa só fica visível para os Closers quando você publicar.</span>
                </span>
              </label>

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
                {salvando ? 'Salvando…' : form.rascunho ? 'Salvar rascunho' : 'Abrir mesa'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// PRAZOS
// ─────────────────────────────────────────────────────────────
const ABERTAS = ['DRAFT', 'IN_NEGOTIATION', 'PENDING_APPROVAL']

function prazoInfo(m: any): { label: string; tone: 'late' | 'soon' | 'ok'; days: number } | null {
  if (!m?.dueDate || !ABERTAS.includes(m.status)) return null
  const days = Math.ceil((new Date(m.dueDate).getTime() - Date.now()) / 86_400_000)
  if (days < 0) return { label: `Atrasada há ${Math.abs(days)} dia${Math.abs(days) > 1 ? 's' : ''}`, tone: 'late', days }
  if (days === 0) return { label: 'Vence hoje', tone: 'soon', days }
  if (days <= 3) return { label: `Vence em ${days} dia${days > 1 ? 's' : ''}`, tone: 'soon', days }
  return { label: `${days} dias`, tone: 'ok', days }
}

function PrazoChip({ mesa }: { mesa: any }) {
  const p = prazoInfo(mesa)
  if (!p) return null
  const cls = p.tone === 'late' ? 'bg-red-50 text-red-700' : p.tone === 'soon' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{p.label}</span>
}

// ─────────────────────────────────────────────────────────────
// MODAL: DETALHE DA MESA
// ─────────────────────────────────────────────────────────────
const ROUND_LABEL: Record<string, string> = {
  ABERTURA: 'Mesa criada',
  PUBLICADA: 'Mesa publicada',
  PROPOSTA: 'Proposta do Closer',
  CONTRAPROPOSTA: 'Contraproposta da empresa',
  NOTA: 'Nota',
  APROVADA: 'Proposta aprovada',
  CANCELADA: 'Mesa cancelada',
}

type Acao = 'contraproposta' | 'cancelar' | null

function ModalDetalhes({ mesa, onClose, onChanged }: {
  mesa: any
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const [rounds, setRounds] = useState<any[]>([])
  const [acao, setAcao] = useState<Acao>(null)
  const [texto, setTexto] = useState('')
  const [preco, setPreco] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')

  const qty = mesa.quantity || 1
  const baselineUnit = mesa.targetValue ?? 0
  const baselineTotal = baselineUnit * qty
  const aberta = ABERTAS.includes(mesa.status)
  const temProposta = mesa.status === 'PENDING_APPROVAL' || mesa.status === 'APPROVED'
  const saving = temProposta ? (mesa.fee?.saving ?? mesa.savingValue ?? 0) : 0
  const fee = temProposta ? (mesa.fee?.feeValue ?? 0) : 0
  const liquido = saving - fee
  const valorAcordo = temProposta ? (mesa.fee?.dealValue ?? 0) : 0
  const totalPagar = temProposta ? (mesa.fee?.totalToPay ?? 0) : 0
  const pctSaving = baselineTotal > 0 ? ((saving / baselineTotal) * 100).toFixed(1) : '0'
  const metaUnit = mesa.currentValue && mesa.currentValue < baselineUnit ? mesa.currentValue : null
  const metaSaving = metaUnit ? (baselineUnit - metaUnit) * qty : 0

  const carregarRounds = useCallback(async () => {
    const r = await getDealRounds(mesa.id)
    if (r.success && r.data) setRounds(r.data)
  }, [mesa.id])

  useEffect(() => {
    let vivo = true
    getDealRounds(mesa.id).then(r => { if (vivo && r.success && r.data) setRounds(r.data) })
    return () => { vivo = false }
  }, [mesa.id])

  async function executar(fn: () => Promise<{ success: boolean; error?: string }>, fechar = false) {
    setOcupado(true); setErro('')
    const r = await fn()
    setOcupado(false)
    if (!r.success) { setErro(r.error || 'Não foi possível concluir.'); return }
    setAcao(null); setTexto(''); setPreco(''); setNota('')
    await onChanged()
    if (fechar) onClose()
    else await carregarRounds()
  }

  const parsePreco = () => parseFloat(preco.replace(',', '.')) || undefined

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
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusPill status={mesa.status} />
                <PrazoChip mesa={mesa} />
              </div>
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
              { label: `Baseline (${qty}×)`, value: brl(baselineTotal), sub: `${brl(baselineUnit)} por un.` },
              temProposta
                ? { label: 'Saving da proposta', value: brl(saving), sub: `${pctSaving}% do baseline`, brand: true }
                : { label: 'Meta de saving', value: metaSaving > 0 ? brl(metaSaving) : '—', sub: metaUnit ? `Alvo ${brl(metaUnit)} por un.` : 'Sem preço alvo', brand: true },
              temProposta
                ? { label: 'Ganho líquido', value: brl(liquido), sub: `Após fee de ${brl(fee)}` }
                : { label: 'Prazo', value: mesa.dueDate ? new Date(mesa.dueDate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '—', sub: prazoInfo(mesa)?.label ?? 'Sem prazo' },
            ].map(c => (
              <div key={c.label} className="rounded-2xl bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">{c.label}</p>
                <p className={`mt-1 text-lg font-bold tracking-tight ${'brand' in c && c.brand ? 'text-emerald-700' : 'text-slate-900'}`}>{c.value}</p>
                <p className="mt-0.5 text-xs text-slate-400">{c.sub}</p>
              </div>
            ))}
          </div>

          {temProposta && (
            <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
              <p className="text-xs font-semibold text-emerald-800">Pagamento pela plataforma</p>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-emerald-900">Valor do acordo ({qty.toLocaleString('pt-BR')} × {brl(mesa.currentValue ?? 0)})</dt><dd className="font-semibold text-emerald-900">{brl(valorAcordo)}</dd></div>
                <div className="flex justify-between"><dt className="text-emerald-800">Fee DeuAcordo ({mesa.fee?.feePct}% do valor){mesa.fee?.companyBadge ? ` · badge ${mesa.fee.companyBadge}` : ''}{mesa.fee?.frozen ? ' · congelado' : ''}</dt><dd className="font-semibold text-emerald-800">+{brl(fee)}</dd></div>
                <div className="flex justify-between border-t border-emerald-200 pt-1.5"><dt className="font-semibold text-emerald-900">Total a pagar na plataforma</dt><dd className="font-bold text-emerald-900">{brl(totalPagar)}</dd></div>
                <div className="flex justify-between pt-2 text-xs"><dt className="text-emerald-800">Você pagava hoje</dt><dd className="text-emerald-800">{brl(baselineTotal)}</dd></div>
                <div className="flex justify-between text-xs"><dt className={liquido >= 0 ? 'font-semibold text-emerald-900' : 'font-semibold text-red-700'}>Economia líquida (já com o fee)</dt><dd className={liquido >= 0 ? 'font-bold text-emerald-900' : 'font-bold text-red-700'}>{brl(liquido)}</dd></div>
              </dl>
              {liquido < 0 && <p className="mt-2 text-xs font-semibold text-red-700">Com o fee, esta proposta sai mais cara que o preço atual. Contraproponha.</p>}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Link href={`/dashboard/mesas/${mesa.id}/zopa`}
              className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-200 transition hover:ring-emerald-600">
              <span>
                <span className="block text-sm font-semibold text-slate-900">ZOPA da mesa</span>
                <span className="block text-[13px] text-slate-500">Faixa de acordo e limite</span>
              </span>
              <span className="text-lg font-bold text-emerald-700" aria-hidden="true">›</span>
            </Link>
            {mesa.costBreakdownId && (
              <Link href="/dashboard/ai-breakdown"
                className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 ring-1 ring-slate-200 transition hover:ring-emerald-600">
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Análise de custo</span>
                  <span className="block text-[13px] text-slate-500">Mesa aberta pelo AI Breakdown</span>
                </span>
                <span className="text-lg font-bold text-emerald-700" aria-hidden="true">›</span>
              </Link>
            )}
          </div>

          {/* Ações */}
          {erro && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700 ring-1 ring-red-200">{erro}</p>}

          {mesa.status === 'DRAFT' && (
            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
              <p className="text-sm font-semibold text-slate-900">Rascunho</p>
              <p className="mt-0.5 text-[13px] text-slate-500">Ainda não visível para os Closers.</p>
              <div className="mt-3">
                <PrimaryButton disabled={ocupado} onClick={() => executar(() => publicarMesa(mesa.id))}>
                  {ocupado ? 'Publicando…' : 'Publicar mesa'}
                </PrimaryButton>
              </div>
            </div>
          )}

          {(mesa.status === 'PENDING_APPROVAL' || mesa.status === 'IN_NEGOTIATION') && acao !== 'contraproposta' && (
            <PainelDisputa
              dealId={mesa.id}
              status={mesa.status}
              baselineTotal={baselineTotal}
              ocupado={ocupado}
              onAprovar={(pid) => executar(() => aprovarProposta(mesa.id, pid), true)}
              onRodada={() => { setAcao('contraproposta'); setErro('') }}
            />
          )}

          {acao === 'contraproposta' && (
            <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-300">
              <p className="text-sm font-semibold text-slate-900">Pedir nova rodada a todos os negociadores</p>
              <p className="text-xs text-slate-500">Cada um recebe o aviso e pode melhorar a própria proposta. Ninguém vê a proposta do outro.</p>
              <div>
                <label className={labelCls}>Preço de referência por unidade (opcional, todos verão)</label>
                <input value={preco} onChange={e => setPreco(e.target.value)} inputMode="decimal" placeholder={`Menor que ${brl(baselineUnit)}`} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Motivo</label>
                <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={3} className={`${inputCls} resize-none`} placeholder="Ex: o prazo de pagamento não atende, buscamos mais 2%." />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAcao(null)} className="rounded-full px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">Voltar</button>
                <PrimaryButton disabled={ocupado} onClick={() => executar(() => contraproporMesa(mesa.id, { note: texto, counterUnitPrice: parsePreco() }))}>
                  {ocupado ? 'Enviando…' : 'Pedir nova rodada'}
                </PrimaryButton>
              </div>
            </div>
          )}

          {mesa.status === 'APPROVED' && (
            <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-center text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
              Saving de {brl(liquido)} confirmado.
            </p>
          )}

          {mesa.status === 'REJECTED' && mesa.closedReason && (
            <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
              <strong>Motivo do cancelamento:</strong> {mesa.closedReason}
            </p>
          )}

          {/* Histórico */}
          {mesa.status === 'APPROVED' && mesa.closerBadge && (
            <div className="flex items-center gap-2 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-900">
              Negociador vencedor <BadgeMedal level={0} name={mesa.closerBadge} />
            </div>
          )}

          <div>
            <h3 className="mb-2 text-sm font-bold text-slate-900">Histórico da mesa</h3>
            {rounds.length === 0 ? (
              <p className="text-[13px] text-slate-400">Sem registros ainda.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                {rounds.map(r => (
                  <li key={r.id} className="relative">
                    <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                      r.kind === 'APROVADA' ? 'bg-emerald-600' : r.kind === 'CANCELADA' ? 'bg-red-500' : r.authorRole === 'CLOSER' ? 'bg-blue-500' : 'bg-slate-400'
                    }`} />
                    <p className="text-sm font-semibold text-slate-900">
                      {ROUND_LABEL[r.kind] ?? r.kind}
                      {r.unitPrice ? <span className="ml-2 font-bold text-emerald-700">{brl(r.unitPrice)}/un.</span> : null}
                    </p>
                    {r.note && <p className="text-[13px] text-slate-600">{r.note}</p>}
                    <p className="text-xs text-slate-400">
                      {new Date(r.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </li>
                ))}
              </ol>
            )}

            {aberta && (
              <div className="mt-4 flex gap-2">
                <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Adicionar nota à mesa" className={inputCls} />
                <button
                  type="button" disabled={ocupado || !nota.trim()}
                  onClick={() => executar(() => registrarNota(mesa.id, nota))}
                  className="rounded-full bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
                >
                  Salvar
                </button>
              </div>
            )}
          </div>

          {/* Gestão da mesa */}
          {aberta && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <button
                type="button" disabled={ocupado}
                onClick={() => executar(() => definirPrazo(mesa.id, 7))}
                className="text-sm font-semibold text-slate-600 hover:text-slate-900"
              >
                Prazo: 7 dias a partir de hoje
              </button>
              {acao === 'cancelar' ? (
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Motivo do cancelamento" className={inputCls} />
                  <button
                    type="button" disabled={ocupado}
                    onClick={() => executar(() => cancelarMesa(mesa.id, texto), true)}
                    className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                  >
                    Cancelar mesa
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => { setAcao('cancelar'); setTexto(''); setErro('') }} className="text-sm font-semibold text-red-600 hover:text-red-700">
                  Cancelar mesa
                </button>
              )}
            </div>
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
  { key: 'DRAFT', label: 'Rascunhos' },
  { key: 'REJECTED', label: 'Canceladas' },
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
      const res = await createDeal({
        title:       form.produto.trim(),
        quantity:    parseInt(form.quantidade) || 1,
        targetValue: parseFloat(form.baseline.replace(',', '.')) || 0,
        currentValue: parseFloat(form.preco_alvo.replace(',', '.')) || 0,
        description: form.requisitosCloser.trim() || undefined,
        dueInDays:   parseInt(form.prazo) || 15,
        draft:       form.rascunho,
      })
      if (!res.success) throw new Error(res.error)
      await buscarDadosEmpresaEMesas(user.id)
      setModalNova(false)
    } catch (err: unknown) {
      setErroFetch(err instanceof Error ? err.message : 'Erro ao criar mesa.')
    } finally { setSalvando(false) }
  }

  async function recarregar() {
    if (user) await buscarDadosEmpresaEMesas(user.id)
    // mantém o detalhe aberto sincronizado com os dados novos
    setMesaDetalhe((atual: any) => atual)
  }

  // ── Métricas ───────────────────────────────────────────────
  // Saving confirmado = só propostas aprovadas. Propostas em aprovação aparecem à parte.
  const aprovadas     = mesas.filter(m => m.status === 'APPROVED')
  const totalSaving   = aprovadas.reduce((s, m) => s + (m.savingValue ?? 0), 0)
  const totalBaseline = aprovadas.reduce((s, m) => s + ((m.targetValue ?? 0) * (m.quantity || 1)), 0)
  const savingEmAprovacao = mesas.filter(m => m.status === 'PENDING_APPROVAL').reduce((s, m) => s + (m.savingValue ?? 0), 0)
  const metaAberta    = mesas.filter(m => m.status === 'IN_NEGOTIATION')
    .reduce((s, m) => s + (m.currentValue && m.currentValue < (m.targetValue ?? 0) ? ((m.targetValue ?? 0) - m.currentValue) * (m.quantity || 1) : 0), 0)
  const mesasAtivas   = mesas.filter(m => m.status === 'IN_NEGOTIATION').length
  const mesasAgAprv   = mesas.filter(m => m.status === 'PENDING_APPROVAL').length
  const mesasConc     = aprovadas.length
  const taxaMedia     = totalBaseline > 0 ? (totalSaving / totalBaseline * 100) : 0
  const liquidoTotal  = aprovadas.reduce((s: number, m: any) => s + (m.fee?.netValue ?? 0), 0)

  // Fila "precisa da sua ação", em ordem de urgência
  const pendencias = mesas
    .map(m => {
      const p = prazoInfo(m)
      if (m.status === 'PENDING_APPROVAL') return { mesa: m, peso: 0, texto: 'Proposta aguardando sua aprovação', tom: 'warn' as const }
      if (p?.tone === 'late') return { mesa: m, peso: 1, texto: p.label, tom: 'late' as const }
      if (p?.tone === 'soon') return { mesa: m, peso: 2, texto: p.label, tom: 'warn' as const }
      if (m.status === 'DRAFT') return { mesa: m, peso: 3, texto: 'Rascunho: publique para os Closers verem', tom: 'info' as const }
      return null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.peso - b.peso)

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

        {pendencias.length > 0 && (
          <section className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight text-slate-900">Precisa da sua ação</h2>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">{pendencias.length}</span>
            </div>
            <ul className="mt-3 divide-y divide-slate-100">
              {pendencias.slice(0, 5).map(({ mesa, texto, tom }) => (
                <li key={mesa.id}>
                  <button
                    type="button" onClick={() => setMesaDetalhe(mesa)}
                    className="flex w-full items-center gap-3 py-3 text-left transition hover:bg-slate-50"
                  >
                    <span className={`h-2 w-2 flex-shrink-0 rounded-full ${tom === 'late' ? 'bg-red-500' : tom === 'warn' ? 'bg-amber-500' : 'bg-slate-400'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{mesa.title}</span>
                      <span className={`block text-xs ${tom === 'late' ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{texto}</span>
                    </span>
                    <span className="text-sm font-semibold text-emerald-700">Abrir ›</span>
                  </button>
                </li>
              ))}
            </ul>
            {pendencias.length > 5 && <p className="mt-1 text-xs text-slate-400">e mais {pendencias.length - 5}…</p>}
          </section>
        )}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            tone="brand" label="Saving confirmado" value={brl(totalSaving)}
            hint={totalSaving > 0 ? `Líquido ${brl(liquidoTotal)} · média ${taxaMedia.toFixed(1)}%` : 'Conta só propostas aprovadas'}
          />
          <Stat label="Em negociação" value={String(mesasAtivas)} hint={metaAberta > 0 ? `Meta de ${brl(metaAberta)}` : 'mesas abertas agora'} />
          <Stat
            tone={mesasAgAprv > 0 ? 'warn' : 'default'} label="Aguardando aprovação" value={String(mesasAgAprv)}
            hint={savingEmAprovacao > 0 ? `${brl(savingEmAprovacao)} em propostas` : 'propostas prontas'}
          />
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
                  Informe o produto e o preço que você paga hoje. Negociadores disputam às cegas o melhor preço. Você escolhe a proposta e só paga um percentual do valor do acordo.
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
                          <p className={`text-sm font-semibold ${saving > 0 && (mesa.status === 'APPROVED' || pendente) ? 'text-emerald-700' : 'text-slate-300'}`}>
                            {saving > 0 && (mesa.status === 'APPROVED' || pendente) ? brl(mesa.fee?.netValue ?? 0) : '—'}
                          </p>
                        </div>
                        <div className="flex w-52 flex-wrap items-center gap-1.5">
                          <StatusPill status={mesa.status} />
                          <PrazoChip mesa={mesa} />
                          {mesa.propostasAtivas > 0 && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                              {mesa.propostasAtivas} {mesa.propostasAtivas === 1 ? 'proposta' : 'propostas'}
                            </span>
                          )}
                        </div>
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
      {mesaDetalhe && (
        <ModalDetalhes
          key={mesaDetalhe.id}
          mesa={mesas.find(m => m.id === mesaDetalhe.id) ?? mesaDetalhe}
          onClose={() => setMesaDetalhe(null)}
          onChanged={recarregar}
        />
      )}
    </AppShell>
  )
}

// Ranking da disputa às cegas: a empresa vê todas as propostas (Closer só pelo badge) e escolhe uma.
function PainelDisputa({ dealId, status, baselineTotal, ocupado, onAprovar, onRodada }: {
  dealId: string; status: string; baselineTotal: number; ocupado: boolean
  onAprovar: (proposalId: string) => void; onRodada: () => void
}) {
  type P = NonNullable<Awaited<ReturnType<typeof getDealProposals>>['data']>[number]
  const [lista, setLista] = useState<P[] | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let alive = true
    getDealProposals(dealId).then(r => {
      if (!alive) return
      if (r.success && r.data) setLista(r.data.filter(p => p.status === 'ATIVA'))
      else setErro(r.error || 'Erro ao carregar propostas.')
    })
    return () => { alive = false }
  }, [dealId, status])

  if (erro) return <p className="text-sm text-red-600">{erro}</p>
  if (!lista) return <div className="flex justify-center py-4"><Spinner /></div>
  if (lista.length === 0) {
    return (
      <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
        <b className="text-slate-900">Aguardando propostas.</b> A mesa está aberta para os negociadores, que disputam às cegas.
      </div>
    )
  }
  return (
    <div className="rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-bold text-slate-900">{lista.length} {lista.length === 1 ? 'proposta' : 'propostas'} na disputa</p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={onRodada} disabled={ocupado} className="text-sm font-semibold text-emerald-700 hover:underline">Pedir nova rodada</button>
          <button type="button" disabled={ocupado || lista[0].netValue < 0}
            onClick={() => { if (confirm(`Encerrar a disputa agora com a melhor proposta (${brl(lista[0].unitPrice)} por unidade)? As outras serão encerradas.`)) onAprovar(lista[0].id) }}
            className="rounded-full bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            Encerrar com a melhor
          </button>
        </div>
      </div>
      <ul className="divide-y divide-slate-100">
        {lista.map(p => (
          <li key={p.id} className={`px-4 py-4 ${p.position === 1 ? 'bg-emerald-50/60' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span className="text-slate-400">#{p.position}</span>
                  {brl(p.unitPrice)} <span className="font-normal text-slate-500">por unidade</span>
                  {p.closerBadge && <BadgeMedal level={0} name={p.closerBadge} />}
                  {p.position === 1 && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">Melhor preço</span>}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Economia de {p.savingPct.toFixed(1)}% · acordo {brl(p.dealValue)} + fee {p.feePct}% ({brl(p.feeValue)}) = <b className="text-slate-800">{brl(p.totalToPay)}</b>
                  {' '}· você pagava {brl(baselineTotal)} · economia líquida <b className={p.netValue >= 0 ? 'text-emerald-700' : 'text-red-700'}>{brl(p.netValue)}</b>
                </p>
                {p.note && <p className="mt-1 text-xs text-slate-600">Condições: {p.note}</p>}
              </div>
              <button type="button" disabled={ocupado || p.netValue < 0} onClick={() => { if (confirm(`Escolher a proposta de ${brl(p.unitPrice)} por unidade? As outras serão encerradas.`)) onAprovar(p.id) }}
                className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                Escolher esta
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
