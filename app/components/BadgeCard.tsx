'use client'

// Card do badge de relacionamento (Hub) e linha do tempo (página de histórico).
import Link from 'next/link'
import type { BadgeOverview } from '@/lib/badges/server'

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')

const TONE: Record<number, { ring: string; bg: string; text: string }> = {
  1: { ring: 'ring-amber-200', bg: 'bg-amber-50', text: 'text-amber-800' },
  2: { ring: 'ring-slate-300', bg: 'bg-slate-100', text: 'text-slate-700' },
  3: { ring: 'ring-yellow-300', bg: 'bg-yellow-50', text: 'text-yellow-800' },
  4: { ring: 'ring-emerald-300', bg: 'bg-emerald-50', text: 'text-emerald-800' },
}
const tone = (level: number) => TONE[Math.min(Math.max(level, 1), 4)]

export const REASON_LABEL: Record<string, string> = {
  INICIAL: 'Início',
  PROMOCAO: 'Promoção',
  REBAIXAMENTO: 'Rebaixamento',
  RENOVACAO: 'Renovação',
}

const NAME_LEVEL: Record<string, number> = { Bronze: 1, Prata: 2, Ouro: 3, Diamante: 4 }

/** level 0 = descobrir a cor pelo nome (quando só o rótulo é conhecido, como no Duplo-Cego). */
export function BadgeMedal({ level, name }: { level: number; name: string }) {
  const t = tone(level || NAME_LEVEL[name] || 1)
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ring-1 ${t.bg} ${t.text} ${t.ring}`}>
      <span aria-hidden="true">◆</span>
      {name}
    </span>
  )
}

export default function BadgeCard({ o, title, showLink = true }: { o: BadgeOverview; title: string; showLink?: boolean }) {
  const metricLabel = o.metric === 'SAVING' ? 'de saving' : 'em acordos fechados'
  const progress = o.nextThreshold && o.nextThreshold > 0 ? Math.min(100, Math.round((o.value / o.nextThreshold) * 100)) : 100
  const reward = o.side === 'COMPANY' ? `Fee: ${o.rewardPct}% do valor do acordo` : `Sua parcela do fee: ${o.rewardPct}%`

  return (
    <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-emerald-700">{title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <BadgeMedal level={o.level} name={o.name} />
            <span className="text-sm text-slate-500">{reward}</span>
          </div>
        </div>
        {showLink && (
          <Link href="/dashboard/badges" className="text-sm font-semibold text-emerald-700 hover:underline">
            Ver histórico
          </Link>
        )}
      </div>

      {o.nextName && o.remaining !== null ? (
        <div className="mt-6">
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="font-medium text-slate-700">
              Faltam <b className="text-slate-900">{brl(o.remaining)}</b> {metricLabel} para o {o.nextName}
            </span>
            <span className="text-slate-400">{progress}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-400">Janela móvel de {o.windowMonths} meses, só mesas aprovadas.</p>
        </div>
      ) : (
        <p className="mt-6 text-sm font-medium text-emerald-700">Você está no nível máximo.</p>
      )}

      {o.graceEndsAt && o.shortfall && (
        <div className="mt-5 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <b>Seu badge {o.name} está em risco.</b> Para manter o nível até {dataBr(o.graceEndsAt)}, faltam{' '}
          {[o.shortfall.metric > 0 ? `${brl(o.shortfall.metric)} ${metricLabel}` : '', o.shortfall.activity > 0 ? `${brl(o.shortfall.activity)} em operações aprovadas` : '']
            .filter(Boolean)
            .join(' e ') || 'movimentação'}
          .
        </div>
      )}

      {o.maxLevelYear && o.maxLevel > 1 && (
        <p className="mt-4 text-xs text-slate-500">Nível máximo já atingido: {o.maxLevelName} em {o.maxLevelYear}.</p>
      )}
    </section>
  )
}
