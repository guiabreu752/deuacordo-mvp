import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getOptionalUser } from '@/lib/auth'
import { getZopaContext } from '@/app/actions/zopa'
import ZopaClient from './ZopaClient'

export const dynamic = 'force-dynamic'

export default async function ZopaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getOptionalUser()
  if (!user) redirect('/login')

  const ctx = await getZopaContext(id)

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <Link href="/dashboard/empresa" className="flex items-center gap-2.5 font-extrabold tracking-tight text-slate-900">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="h-8 w-8 object-contain" />
            <span>DeuAcordo<span className="text-emerald-700">.com</span></span>
          </Link>
          <Link href="/dashboard/empresa" className="text-sm font-semibold text-emerald-700 hover:underline">
            ‹ Voltar às mesas
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-5 py-10">
        {ctx.success ? (
          <ZopaClient
            deal={ctx.deal}
            breakdowns={ctx.breakdowns}
            saved={
              ctx.zopa
                ? {
                    side: ctx.zopa.side,
                    currency: ctx.zopa.currency,
                    reservationPrice: ctx.zopa.reservationPrice,
                    targetPrice: ctx.zopa.targetPrice,
                    batnaPrice: ctx.zopa.batnaPrice,
                    batnaDescription: ctx.zopa.batnaDescription,
                    counterpartEstimate: ctx.zopa.estimateSource === 'MANUAL' ? ctx.zopa.counterpartEstimate : null,
                    costBreakdownId: ctx.zopa.costBreakdownId,
                    minMarginPct: ctx.zopa.minMarginPct,
                  }
                : null
            }
          />
        ) : (
          <div className="rounded-3xl border border-red-200 bg-red-50 p-8 text-red-800">
            <h1 className="text-xl font-bold">Não foi possível abrir a ZOPA</h1>
            <p className="mt-2 text-sm">{ctx.error}</p>
          </div>
        )}
      </div>
    </main>
  )
}
