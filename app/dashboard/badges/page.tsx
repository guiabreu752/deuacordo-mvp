'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import AppShell, { Spinner } from '@/app/components/AppShell'
import BadgeCard, { BadgeMedal, REASON_LABEL } from '@/app/components/BadgeCard'
import { getMyBadges } from '@/app/actions/badges'
import type { BadgeOverview } from '@/lib/badges/server'

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

function Timeline({ o, title }: { o: BadgeOverview; title: string }) {
  const metricLabel = o.metric === 'SAVING' ? 'saving' : 'valor fechado'
  return (
    <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 sm:p-8">
      <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>

      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        {o.ladder.map(t => (
          <div key={t.level} className={`rounded-2xl p-4 ring-1 ${t.level === o.level ? 'bg-emerald-50 ring-emerald-300' : 'bg-slate-50 ring-slate-200'}`}>
            <BadgeMedal level={t.level} name={t.name} />
            <p className="mt-2 text-xs text-slate-500">{t.threshold > 0 ? `A partir de ${brl(t.threshold)}` : 'Entrada'}</p>
            <p className="text-xs font-semibold text-slate-700">{o.side === 'COMPANY' ? `Fee ${t.rewardPct}% do valor` : `${t.rewardPct}% do fee`}</p>
          </div>
        ))}
      </div>

      <ol className="mt-8 space-y-4 border-l-2 border-slate-200 pl-5">
        {o.history.map(h => (
          <li key={h.id} className="relative">
            <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full bg-emerald-600 ring-4 ring-white" />
            <p className="text-sm font-semibold text-slate-900">
              {REASON_LABEL[h.reason] ?? h.reason}
              {h.fromName && h.fromName !== h.toName ? `: ${h.fromName} → ${h.toName}` : `: ${h.toName}`}
            </p>
            <p className="text-xs text-slate-500">
              {new Date(h.date).toLocaleDateString('pt-BR')} · {metricLabel} na janela: {brl(h.metricValue)}
            </p>
          </li>
        ))}
        {o.history.length === 0 && <li className="text-sm text-slate-500">Nenhuma mudança de nível ainda.</li>}
      </ol>
    </section>
  )
}

export default function BadgesPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<Awaited<ReturnType<typeof getMyBadges>> | null>(null)

  useEffect(() => {
    let alive = true
    supabase.auth.getUser().then(async ({ data: { user: u } }) => {
      if (!alive) return
      if (!u) { router.replace('/login'); return }
      setUser(u)
      const res = await getMyBadges()
      if (alive) { setData(res); setLoading(false) }
    })
    return () => { alive = false }
  }, [router])

  async function sair() {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  return (
    <AppShell active="badges" userName={user?.email?.split('@')[0] ?? ''} userEmail={user?.email} orgName={null} onLogout={sair} title="Badges de relacionamento" subtitle="Quanto mais você fecha pela plataforma, menor a sua taxa">
      {loading ? (
        <div className="flex justify-center py-20"><Spinner /></div>
      ) : !data?.enabled ? (
        <div className="rounded-3xl bg-white p-8 ring-1 ring-slate-200">
          <p className="font-semibold text-slate-900">Badges ainda não estão ativos para a sua conta.</p>
          <p className="mt-1 text-sm text-slate-500">Quando forem liberados, seu nível, o progresso e o histórico aparecem aqui.</p>
          <Link href="/dashboard" className="mt-4 inline-block text-sm font-semibold text-emerald-700 hover:underline">Voltar ao início</Link>
        </div>
      ) : (
        <div className="space-y-8">
          {data.company && (<><BadgeCard o={data.company} title="Seu badge como empresa" showLink={false} /><Timeline o={data.company} title="Histórico da empresa" /></>)}
          {data.closer && (<><BadgeCard o={data.closer} title="Seu badge como Closer" showLink={false} /><Timeline o={data.closer} title="Histórico como Closer" /></>)}
        </div>
      )}
    </AppShell>
  )
}
