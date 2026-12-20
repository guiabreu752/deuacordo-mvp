'use client'

// Painel de administração: visão da operação e atalhos para taxas, badges e rotina diária.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { logoutAdmin } from '@/app/actions/admin-auth'
import { getAdminOverview, runBadgeRecalc } from '@/app/actions/badges'
import { getPayoutQueue, marcarPago } from '@/app/actions/payouts'

type Overview = NonNullable<Awaited<ReturnType<typeof getAdminOverview>>['data']>
type Queue = Awaited<ReturnType<typeof getPayoutQueue>>
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>}
    </div>
  )
}

export default function AdminPage() {
  const router = useRouter()
  const [data, setData] = useState<Overview | null>(null)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [rodando, setRodando] = useState(false)
  const [fila, setFila] = useState<Queue | null>(null)

  async function carregarFila() { setFila(await getPayoutQueue()) }

  useEffect(() => {
    getAdminOverview().then(r => (r.success && r.data ? setData(r.data) : setErro(r.error || 'Erro ao carregar.')))
    getPayoutQueue().then(setFila)
  }, [])

  async function pagar(id: string, valor: number, quem: string) {
    if (!confirm(`Confirmar que ${brl(valor)} já foi pago a ${quem}?`)) return
    const r = await marcarPago(id)
    if (!r.success) setMsg(r.error || 'Erro.')
    await carregarFila()
  }

  async function sair() {
    await logoutAdmin()
    router.push('/admin/login')
    router.refresh()
  }

  async function rotina() {
    setRodando(true); setMsg('')
    const r = await runBadgeRecalc()
    setMsg(r.success ? r.summary! : r.error || 'Erro.')
    setRodando(false)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6 sm:p-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-emerald-700">DEUACORDO · ADMINISTRAÇÃO</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Visão da operação</h1>
        </div>
        <button onClick={sair} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50">Sair</button>
      </header>

      {erro && <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}

      {data && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="Empresas" value={String(data.orgs)} hint={`${data.users} usuários`} />
            <Card label="Mesas abertas" value={String(data.abertas)} hint={`${data.aguardando} aguardando aprovação`} />
            <Card label="Acordos aprovados" value={String(data.aprovadas)} hint={`${brl(data.valorAcordos)} em valor`} />
            <Card label="Fee congelado" value={brl(data.feeTotal)} hint={`${brl(data.plataforma)} plataforma · ${brl(data.closers)} closers`} />
            <Card label="Comissões retidas" value={brl(data.retido)} hint="caixa disponível para aplicar até a liberação" />
            <Card label="Taxas de antecipação" value={brl(data.taxasAntecipacao)} hint="receita de antecipações pedidas" />
          </section>
        </>
      )}

      <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">Pagamentos a Closers</h2>
          {fila && <p className="text-xs text-slate-500">{fila.retido.qtd} retidas somando {brl(fila.retido.valor)}</p>}
        </div>
        <p className="mt-1 text-sm text-slate-500">Comissões liberadas após a retenção e antecipações pedidas. Pague fora do sistema e registre aqui.</p>
        <ul className="mt-4 divide-y divide-slate-100">
          {fila?.fila.map(f => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-semibold text-slate-900">{f.closer} <span className="font-normal text-slate-500">· {f.email}</span></p>
                <p className="text-xs text-slate-500">
                  {f.title} · {f.status === 'ANTECIPACAO_SOLICITADA' ? `antecipação pedida, taxa ${brl(f.advanceFee ?? 0)}` : 'liberada'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-base font-bold text-slate-900">{brl(f.netAmount)}</span>
                <button onClick={() => pagar(f.id, f.netAmount, f.closer)} className="rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">Registrar pagamento</button>
              </div>
            </li>
          ))}
          {fila && fila.fila.length === 0 && <li className="py-3 text-sm text-slate-500">Nada para pagar agora.</li>}
        </ul>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Link href="/dashboard/admin/badges" className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 transition hover:ring-emerald-600">
          <p className="text-lg font-bold text-slate-900">◆ Taxas e badges</p>
          <p className="mt-1 text-sm text-slate-500">Fee por nível (% do valor do acordo), parte do closer, disputas simultâneas, retenção e antecipação, e módulo por empresa.</p>
        </Link>
        <div className="rounded-3xl bg-white p-6 ring-1 ring-slate-200">
          <p className="text-lg font-bold text-slate-900">Rotina diária</p>
          <p className="mt-1 text-sm text-slate-500">Roda sozinha todo dia. Libera comissões retidas, avisa prazos e recalcula badges.</p>
          <button onClick={rotina} disabled={rodando} className="mt-4 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            {rodando ? 'Rodando…' : 'Rodar agora'}
          </button>
          {msg && <p className="mt-3 text-sm text-slate-600">{msg}</p>}
        </div>
      </section>
    </main>
  )
}
