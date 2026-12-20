'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getBadgeAdmin, runBadgeRecalc, saveBadgeAdmin, setBadgesForOrganization, type BadgeAdminData } from '@/app/actions/badges'
import type { BadgeTier } from '@/lib/badges/types'

const input = 'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15'
const num = (v: string) => (v === '' ? NaN : Number(v.replace(',', '.')))

function TierTable({ side, tiers, onChange }: { side: 'COMPANY' | 'CLOSER'; tiers: BadgeTier[]; onChange: (t: BadgeTier) => void }) {
  const rows = tiers.filter(t => t.side === side).sort((a, b) => a.level - b.level)
  const field = (t: BadgeTier, k: 'minSaving' | 'minClosedValue' | 'minActivityValue' | 'feePct' | 'closerSharePct' | 'maxActiveDeals' | 'advanceFeePct') => (
    <input className={input} inputMode="decimal" value={Number.isNaN(t[k] as number) ? '' : String(t[k] ?? '')} onChange={e => onChange({ ...t, [k]: num(e.target.value) })} />
  )
  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200">
      <table className="w-full min-w-[860px] text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
          <tr>
            <th className="p-3">Nível</th><th className="p-3">Nome</th><th className="p-3">Saving mínimo (R$)</th><th className="p-3">Valor fechado mínimo (R$)</th><th className="p-3">Atividade mínima (R$)</th>
            <th className="p-3">{side === 'COMPANY' ? 'Fee sobre o valor do acordo (%)' : 'Parte do closer no fee (%)'}</th>
            {side === 'CLOSER' && <th className="p-3">Disputas simultâneas</th>}
            {side === 'CLOSER' && <th className="p-3">Taxa de antecipação (%)</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(t => (
            <tr key={t.level} className="border-t border-slate-100">
              <td className="p-3 font-semibold text-slate-700">{t.level}</td>
              <td className="p-3"><input className={input} value={t.name} onChange={e => onChange({ ...t, name: e.target.value })} /></td>
              <td className="p-3">{field(t, 'minSaving')}</td>
              <td className="p-3">{field(t, 'minClosedValue')}</td>
              <td className="p-3">{field(t, 'minActivityValue')}</td>
              <td className="p-3">{side === 'COMPANY' ? field(t, 'feePct') : field(t, 'closerSharePct')}</td>
              {side === 'CLOSER' && <td className="p-3">{field(t, 'maxActiveDeals')}</td>}
              {side === 'CLOSER' && <td className="p-3">{field(t, 'advanceFeePct')}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function AdminBadgesPage() {
  const [data, setData] = useState<BadgeAdminData | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getBadgeAdmin().then(r => (r.success && r.data ? setData(r.data) : setMsg({ ok: false, text: r.error || 'Erro ao carregar.' })))
  }, [])

  if (!data) return <main className="p-10 text-sm text-slate-500">{msg ? msg.text : 'Carregando…'}</main>

  const setTier = (t: BadgeTier) => setData({ ...data, tiers: data.tiers.map(x => (x.side === t.side && x.level === t.level ? t : x)) })
  const cfg = data.config
  const setCfg = (patch: Partial<typeof cfg>) => setData({ ...data, config: { ...cfg, ...patch } })

  async function salvar() {
    setBusy(true); setMsg(null)
    const r = await saveBadgeAdmin({ config: data!.config, tiers: data!.tiers })
    setMsg({ ok: r.success, text: r.success ? 'Configuração salva. Vale para os próximos cálculos; mesas já aprovadas não mudam.' : r.error || 'Erro ao salvar.' })
    setBusy(false)
  }
  async function alternar(id: string, enabled: boolean) {
    const r = await setBadgesForOrganization(id, enabled)
    if (r.success) setData({ ...data!, organizations: data!.organizations.map(o => (o.id === id ? { ...o, enabled } : o)) })
    else setMsg({ ok: false, text: r.error || 'Erro.' })
  }
  async function recalcular() {
    setBusy(true)
    const r = await runBadgeRecalc()
    setMsg({ ok: r.success, text: r.success ? r.summary! : r.error || 'Erro.' })
    setBusy(false)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6 sm:p-10">
      <div>
        <Link href="/dashboard/admin" className="text-sm font-semibold text-emerald-700 hover:underline">← Administração</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Badges de relacionamento</h1>
        <p className="text-sm text-slate-500">Todos os números abaixo são configuráveis. Trocar a métrica muda os níveis sem mexer no código.</p>
      </div>

      {msg && <div className={`rounded-2xl px-4 py-3 text-sm font-medium ring-1 ${msg.ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>{msg.text}</div>}

      <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
        <h2 className="font-bold text-slate-900">Regras gerais</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">Métrica do badge
            <select className={`${input} mt-1`} value={cfg.metric} onChange={e => setCfg({ metric: e.target.value as 'SAVING' | 'CLOSED_VALUE' })}>
              <option value="SAVING">Saving verificado</option>
              <option value="CLOSED_VALUE">Valor total fechado (recomendado, auditável)</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Janela móvel (meses)
            <input className={`${input} mt-1`} inputMode="numeric" value={Number.isNaN(cfg.windowMonths) ? '' : cfg.windowMonths} onChange={e => setCfg({ windowMonths: num(e.target.value) })} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Carência antes de rebaixar (dias)
            <input className={`${input} mt-1`} inputMode="numeric" value={Number.isNaN(cfg.graceDays) ? '' : cfg.graceDays} onChange={e => setCfg({ graceDays: num(e.target.value) })} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Piso do fee (% do valor do acordo)
            <input className={`${input} mt-1`} inputMode="decimal" value={Number.isNaN(cfg.feeFloorPct) ? '' : cfg.feeFloorPct} onChange={e => setCfg({ feeFloorPct: num(e.target.value) })} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Closer vê o alvo da empresa a partir do nível (badge premium)
            <input className={`${input} mt-1`} inputMode="numeric" value={Number.isNaN(cfg.targetVisibleFromLevel) ? '' : cfg.targetVisibleFromLevel} onChange={e => setCfg({ targetVisibleFromLevel: num(e.target.value) })} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Retenção da comissão do Closer (dias)
            <input className={`${input} mt-1`} inputMode="numeric" value={Number.isNaN(cfg.holdDays) ? '' : cfg.holdDays} onChange={e => setCfg({ holdDays: num(e.target.value) })} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Margem mínima da plataforma (% do valor do acordo)
            <input className={`${input} mt-1`} inputMode="decimal" value={Number.isNaN(cfg.platformMinTakePct) ? '' : cfg.platformMinTakePct} onChange={e => setCfg({ platformMinTakePct: num(e.target.value) })} />
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold text-slate-900">Níveis da empresa (comprador)</h2>
        <TierTable side="COMPANY" tiers={data.tiers} onChange={setTier} />
        <h2 className="pt-4 font-bold text-slate-900">Níveis do Closer</h2>
        <TierTable side="CLOSER" tiers={data.tiers} onChange={setTier} />
        <p className="text-xs text-slate-500">Fee cobrado sobre o valor do acordo (preço negociado × quantidade), pago pelo comprador na plataforma. Mudanças valem para as próximas aprovações; mesas aprovadas não mudam.</p>
        <div className="flex gap-3 pt-2">
          <button disabled={busy} onClick={salvar} className="rounded-full bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">Salvar configuração</button>
          <button disabled={busy} onClick={recalcular} className="rounded-full bg-white px-5 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50">Rodar rotina diária agora</button>
        </div>
      </section>

      <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
        <h2 className="font-bold text-slate-900">Módulo por empresa</h2>
        <p className="text-sm text-slate-500">Badges são o modelo padrão de comissão. Desligado para uma empresa, ela paga a taxa fixa de 3% do valor do acordo, com split 70/30.</p>
        <ul className="mt-4 divide-y divide-slate-100">
          {data.organizations.map(o => (
            <li key={o.id} className="flex items-center justify-between py-3 text-sm">
              <span className="font-medium text-slate-800">{o.name}</span>
              <button onClick={() => alternar(o.id, !o.enabled)} className={`rounded-full px-4 py-1.5 text-xs font-semibold ${o.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                {o.enabled ? 'Ligado' : 'Desligado'}
              </button>
            </li>
          ))}
          {data.organizations.length === 0 && <li className="py-3 text-sm text-slate-500">Nenhuma empresa cadastrada.</li>}
        </ul>
      </section>
    </main>
  )
}
