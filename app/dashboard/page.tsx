'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import { getDealsByUser } from '@/app/actions/deals'
import { getMyBadges } from '@/app/actions/badges'
import BadgeCard from '@/app/components/BadgeCard'
import type { BadgeOverview } from '@/lib/badges/server'
import { registerCompanyOnDemand, activateCloserProfileOnDemand, getUserProfileState } from '@/app/actions/user'
import AppShell, { Spinner, Stat, StatusPill, PrimaryButton, brl } from '@/app/components/AppShell'

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15'
const labelCls = 'mb-1.5 block text-xs font-semibold text-slate-600'

export default function DashboardHubPage() {
  const router = useRouter()
  const [user, setUser]               = useState<User | null>(null)
  const [deals, setDeals]             = useState<any[]>([])
  const [carregando, setCarregando]   = useState(true)
  const [erroFetch, setErroFetch]     = useState('')
  const [saindo, setSaindo]           = useState(false)

  const [hasCompany, setHasCompany]   = useState(false)
  const [orgData, setOrgData]         = useState<any>(null)
  const [isCloser, setIsCloser]       = useState(false)
  const [badges, setBadges]           = useState<{ company: BadgeOverview | null; closer: BadgeOverview | null }>({ company: null, closer: null })

  const [showCompanyModal, setShowCompanyModal] = useState(false)
  const [showCloserModal, setShowCloserModal]   = useState(false)
  const [submittingOnboarding, setSubmittingOnboarding] = useState(false)

  const [formCompany, setFormCompany] = useState({
    companyName: '',
    cnpj: '',
    faturamentoAnual: 'R$ 4.8Mi a R$ 50Mi (Média)',
    gastoComprasAno: 'R$ 500k a R$ 2Mi/ano',
    segmentoEmpresa: 'COMERCIO',
    escopoMercado: 'NACIONAL',
    categoriasPraticadas: 'Embalagens, Insumos, Matéria Prima',
    moedasUtilizadas: 'BRL',
  })

  const initHub = useCallback(async (uid: string) => {
    setErroFetch('')
    try {
      const [dealsRes, profileRes, badgesRes] = await Promise.all([
        getDealsByUser(uid),
        getUserProfileState(uid),
        getMyBadges(),
      ])
      if (badgesRes.success) setBadges({ company: badgesRes.company, closer: badgesRes.closer })

      if (dealsRes.success && dealsRes.data) {
        setDeals(dealsRes.data)
      } else {
        setErroFetch(dealsRes.error || 'Erro ao sincronizar mesas de negociação.')
      }

      if (profileRes.success) {
        setHasCompany(profileRes.hasCompany)
        setIsCloser(profileRes.isCloser)
        if (profileRes.organization || profileRes.company) {
          setOrgData(profileRes.organization || profileRes.company)
        }
      }
    } catch (err: unknown) {
      setErroFetch(err instanceof Error ? err.message : 'Falha ao carregar dados do Hub.')
    }
  }, [])

  useEffect(() => {
    let mounted = true
    async function checkUser() {
      const { data: { user: u } } = await supabase.auth.getUser()
      if (!mounted) return

      if (!u) {
        router.replace('/login')
        return
      }

      setUser(u)
      await initHub(u.id)
      if (mounted) setCarregando(false)
    }

    checkUser()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') router.replace('/login')
    })
    return () => { mounted = false; subscription.unsubscribe() }
  }, [router, initHub])

  async function sair() {
    setSaindo(true)
    await supabase.auth.signOut()
    router.replace('/login')
  }

  const handleAcessarEmpresa = (e?: React.MouseEvent) => {
    if (e) e.preventDefault()
    if (!hasCompany) {
      setShowCompanyModal(true)
    } else {
      router.push('/dashboard/empresa')
    }
  }

  const handleAcessarCloser = (e?: React.MouseEvent) => {
    if (e) e.preventDefault()
    if (!isCloser) {
      setShowCloserModal(true)
    } else {
      router.push('/dashboard/closer')
    }
  }

  const handleCadastrarEmpresa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !formCompany.companyName.trim()) return
    setSubmittingOnboarding(true)

    const res = await registerCompanyOnDemand({
      userId: user.id,
      companyName: formCompany.companyName.trim(),
      cnpj: formCompany.cnpj.trim(),
      faturamentoAnual: formCompany.faturamentoAnual,
      gastoComprasAno: formCompany.gastoComprasAno,
      segmentoEmpresa: formCompany.segmentoEmpresa,
      escopoMercado: formCompany.escopoMercado,
      categoriasPraticadas: formCompany.categoriasPraticadas.split(',').map(c => c.trim()),
      moedasUtilizadas: formCompany.moedasUtilizadas.split(',').map(m => m.trim()),
    })

    setSubmittingOnboarding(false)
    if (res.success) {
      setHasCompany(true)
      setOrgData(res.organization)
      setShowCompanyModal(false)
      router.push('/dashboard/empresa')
    } else {
      alert(res.error || 'Erro ao cadastrar empresa.')
    }
  }

  const handleAtivarCloser = async () => {
    if (!user) return
    setSubmittingOnboarding(true)

    const res = await activateCloserProfileOnDemand(user.id)

    setSubmittingOnboarding(false)
    if (res.success) {
      setIsCloser(true)
      setShowCloserModal(false)
      router.push('/dashboard/closer')
    } else {
      alert(res.error || 'Erro ao ativar perfil de Closer.')
    }
  }

  const totalSavingGeral = deals.filter(d => d.status === 'APPROVED').reduce((acc, d) => acc + (d.savingValue || 0), 0)
  const savingEmAprovacao = deals.filter(d => d.status === 'PENDING_APPROVAL').reduce((acc, d) => acc + (d.savingValue || 0), 0)
  const totalMesasAtivas = deals.filter(d => d.status === 'IN_NEGOTIATION').length
  const totalConcluidas  = deals.filter(d => d.status === 'APPROVED').length

  const nomeUsuario = (user?.user_metadata?.nome_completo as string | undefined)?.split(' ')[0]
    ?? user?.email?.split('@')[0]
    ?? 'Usuário'

  if (carregando) return <Spinner />

  const pendentes = deals.filter(d => d.status === 'PENDING_APPROVAL').length
  const recentes = deals.slice(0, 5)

  return (
    <AppShell
      active="hub"
      userName={nomeUsuario}
      userEmail={user?.email}
      orgName={hasCompany && orgData ? orgData.name : null}
      onLogout={sair}
      loggingOut={saindo}
      overrides={{ closer: handleAcessarCloser, dealdesk: handleAcessarEmpresa }}
      title={`Olá, ${nomeUsuario}`}
      subtitle="Resumo das suas negociações"
      actions={
        <PrimaryButton onClick={() => handleAcessarEmpresa()}>
          {hasCompany ? 'Abrir mesa' : 'Cadastrar empresa'}
        </PrimaryButton>
      }
    >
      <div className="space-y-8">
        {erroFetch && (
          <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ring-1 ring-red-200">
            {erroFetch}
          </div>
        )}

        {pendentes > 0 && (
          <Link
            href="/dashboard/empresa"
            className="flex items-center justify-between gap-4 rounded-2xl bg-amber-50 px-5 py-4 ring-1 ring-amber-200 transition hover:bg-amber-100/70"
          >
            <div>
              <p className="text-sm font-semibold text-amber-900">
                {pendentes} {pendentes > 1 ? 'propostas aguardam' : 'proposta aguarda'} a sua aprovação
              </p>
              <p className="text-xs text-amber-800">Revise e confirme o saving no Deal Desk.</p>
            </div>
            <span className="text-sm font-semibold text-amber-900">Revisar ›</span>
          </Link>
        )}

        {/* Números principais */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat tone="brand" label="Saving confirmado" value={brl(totalSavingGeral)} hint="Só propostas aprovadas" />
          <Stat label="Em negociação" value={String(totalMesasAtivas)} hint="mesas abertas agora" />
          <Stat
            tone={pendentes > 0 ? 'warn' : 'default'}
            label="Aguardando aprovação"
            value={String(pendentes)}
            hint={savingEmAprovacao > 0 ? `${brl(savingEmAprovacao)} em propostas` : 'propostas prontas'}
          />
          <Stat label="Concluídas" value={String(totalConcluidas)} hint="acordos fechados" />
        </section>

        {(badges.company || badges.closer) && (
          <div className="grid gap-6 lg:grid-cols-2">
            {badges.company && <BadgeCard o={badges.company} title="Seu badge como empresa" />}
            {badges.closer && <BadgeCard o={badges.closer} title="Seu badge como Closer" />}
          </div>
        )}

        {/* Próximo passo */}
        {(!hasCompany || deals.length === 0) && (
          <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 sm:p-8">
            <p className="text-sm font-semibold text-emerald-700">Próximo passo</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {!hasCompany ? 'Cadastre sua empresa para começar' : 'Abra sua primeira mesa de negociação'}
            </h2>
            <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-slate-600">
              {!hasCompany
                ? 'Leva menos de um minuto. A razão social fica protegida: quem negocia atua em nome da DeuAcordo.'
                : 'Informe o produto, o preço que você paga hoje e o preço que quer pagar. Negociadores disputam às cegas o melhor preço e você só paga um percentual do valor quando o acordo fecha, com taxa menor a cada badge.'}
            </p>
            <div className="mt-5">
              <PrimaryButton onClick={() => handleAcessarEmpresa()}>
                {!hasCompany ? 'Cadastrar minha empresa' : 'Ir para o Deal Desk'}
              </PrimaryButton>
            </div>
          </section>
        )}

        {/* Mesas recentes */}
        <section>
          <div className="mb-3 flex items-end justify-between">
            <h2 className="text-lg font-bold tracking-tight text-slate-900">Mesas recentes</h2>
            {deals.length > 0 && (
              <Link href="/dashboard/empresa" className="text-sm font-semibold text-emerald-700 hover:underline">
                Ver todas no Deal Desk ›
              </Link>
            )}
          </div>
          <div className="overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200">
            {recentes.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500">
                Nenhuma mesa ainda. Quando você abrir a primeira, ela aparece aqui.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentes.map(deal => {
                  const qty = deal.quantity || 1
                  return (
                    <li key={deal.id}>
                      <Link
                        href="/dashboard/empresa"
                        className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition hover:bg-slate-50 sm:px-6"
                      >
                        <div className="min-w-0 flex-1 basis-48">
                          <p className="truncate text-[15px] font-semibold text-slate-900">{deal.title}</p>
                          <p className="text-xs text-slate-500">
                            #{deal.id.slice(0, 8).toUpperCase()} · {qty} un.
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-slate-900">{brl((deal.targetValue || 0) * qty)}</p>
                          <p className={`text-xs ${(deal.savingValue || 0) > 0 && (deal.status === 'APPROVED' || deal.status === 'PENDING_APPROVAL') ? 'font-semibold text-emerald-700' : 'text-slate-400'}`}>
                            {(deal.savingValue || 0) > 0 && (deal.status === 'APPROVED' || deal.status === 'PENDING_APPROVAL')
                              ? `Saving ${brl(deal.savingValue)}`
                              : 'Sem saving ainda'}
                          </p>
                        </div>
                        <StatusPill status={deal.status} />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Fluxo */}
        <section>
          <h2 className="mb-3 text-lg font-bold tracking-tight text-slate-900">Como usar</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Link href="/dashboard/ai-breakdown" className="group rounded-3xl bg-white p-6 ring-1 ring-slate-200 transition hover:ring-emerald-600/40">
              <p className="text-sm font-semibold text-emerald-700">1. AI Breakdown</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">Descubra quanto o produto custa de verdade</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Monte a ficha de custos, defina o custo alvo de cada bloco e veja o preço que vale buscar.
              </p>
              <p className="mt-4 text-sm font-semibold text-emerald-700 group-hover:underline">Abrir AI Breakdown ›</p>
            </Link>
            <Link href="/dashboard/empresa" className="group rounded-3xl bg-white p-6 ring-1 ring-slate-200 transition hover:ring-emerald-600/40">
              <p className="text-sm font-semibold text-emerald-700">2. Deal Desk</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">Negocie com prazo, histórico e aprovação</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Abra a mesa direto da análise, acompanhe propostas e contrapropostas e aprove o saving.
              </p>
              <p className="mt-4 text-sm font-semibold text-emerald-700 group-hover:underline">Abrir Deal Desk ›</p>
            </Link>
          </div>
        </section>

        {/* Closer */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-emerald-900 p-6 text-white sm:p-8">
          <div className="max-w-xl">
            <p className="text-sm font-semibold text-emerald-300">Rede de Closers</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
              {isCloser ? 'Seu cockpit de negociador' : 'Negocia bem? Ganhe a maior parte do fee.'}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-emerald-100">
              {isCloser
                ? 'Veja as mesas abertas, envie propostas e acompanhe seus ganhos.'
                : 'Dispute mesas abertas às cegas: o melhor preço vence e você recebe a maior parte do fee. Sua parte sobe a cada badge.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleAcessarCloser()}
            className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50"
          >
            {isCloser ? 'Abrir cockpit' : 'Quero ser Closer'}
          </button>
        </section>
      </div>

      {/* Modal: cadastro de empresa */}
      {showCompanyModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <h3 className="text-xl font-bold tracking-tight text-slate-900">Cadastre sua empresa</h3>
            <p className="mt-1 text-sm text-slate-500">
              Usamos estes dados para escolher o Closer certo. A razão social não é exibida a ele.
            </p>

            <form onSubmit={handleCadastrarEmpresa} className="mt-6 space-y-4">
              <div>
                <label className={labelCls}>Nome da empresa *</label>
                <input
                  type="text" required placeholder="Ex: Distribuidora de Bebidas Brasil LTDA"
                  value={formCompany.companyName} onChange={e => setFormCompany({ ...formCompany, companyName: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>CNPJ *</label>
                  <input
                    type="text" required placeholder="00.000.000/0001-00"
                    value={formCompany.cnpj} onChange={e => setFormCompany({ ...formCompany, cnpj: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Segmento *</label>
                  <select
                    value={formCompany.segmentoEmpresa} onChange={e => setFormCompany({ ...formCompany, segmentoEmpresa: e.target.value })}
                    className={inputCls}
                  >
                    <option value="INDUSTRIA">Indústria</option>
                    <option value="COMERCIO">Comércio</option>
                    <option value="DISTRIBUIDORA">Distribuidora</option>
                    <option value="SERVICOS">Prestadora de serviços</option>
                    <option value="PESSOA_FISICA">Produtor / PF</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Faturamento anual *</label>
                  <select
                    value={formCompany.faturamentoAnual} onChange={e => setFormCompany({ ...formCompany, faturamentoAnual: e.target.value })}
                    className={inputCls}
                  >
                    <option>Até R$ 360k (Micro)</option>
                    <option>R$ 360k a R$ 4.8Mi (Pequena)</option>
                    <option>R$ 4.8Mi a R$ 50Mi (Média)</option>
                    <option>Acima de R$ 50Mi (Grande)</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Compras por ano *</label>
                  <select
                    value={formCompany.gastoComprasAno} onChange={e => setFormCompany({ ...formCompany, gastoComprasAno: e.target.value })}
                    className={inputCls}
                  >
                    <option>Até R$ 100k/ano</option>
                    <option>R$ 100k a R$ 500k/ano</option>
                    <option>R$ 500k a R$ 2Mi/ano</option>
                    <option>Acima de R$ 2Mi/ano</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>Categorias principais *</label>
                <input
                  type="text" required placeholder="Ex: Embalagens, Papelão, Aço, Insumos hospitalares"
                  value={formCompany.categoriasPraticadas} onChange={e => setFormCompany({ ...formCompany, categoriasPraticadas: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button" onClick={() => setShowCompanyModal(false)}
                  className="rounded-full px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <PrimaryButton type="submit" disabled={submittingOnboarding}>
                  {submittingOnboarding ? 'Cadastrando…' : 'Salvar e continuar'}
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: ativar perfil de Closer */}
      {showCloserModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <h3 className="text-xl font-bold tracking-tight text-slate-900">Ativar perfil de Closer</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Entre na rede de negociadores da DeuAcordo e receba <strong>a maior parte do fee</strong> de cada acordo que fechar. Quanto mais você fecha, maior o seu badge e a sua parte.
            </p>
            <div className="mt-5 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
              <p className="text-sm font-semibold text-emerald-900">Sem mensalidade e sem taxa de adesão</p>
              <p className="mt-0.5 text-sm text-emerald-800">Você ganha quando o acordo é aprovado pela empresa.</p>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button" onClick={() => setShowCloserModal(false)}
                className="rounded-full px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
              >
                Voltar
              </button>
              <PrimaryButton onClick={handleAtivarCloser} disabled={submittingOnboarding}>
                {submittingOnboarding ? 'Ativando…' : 'Ativar perfil'}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
