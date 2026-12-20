'use client'

// Estrutura comum das telas logadas: menu lateral, barra superior e área de conteúdo.
// Mesmo visual da landing: fundo claro, verde da marca, cantos arredondados.

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import Image from 'next/image'

export type ShellKey =
  | 'hub'
  | 'dealdesk'
  | 'closer'
  | 'breakdown'
  | 'pulse'
  | 'academy'
  | 'config'

type IconName =
  | 'home'
  | 'desk'
  | 'target'
  | 'layers'
  | 'activity'
  | 'book'
  | 'settings'
  | 'menu'
  | 'close'

const ICONS: Record<IconName, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  desk: 'M3 7h18v12H3zM8 7V4h8v3M3 13h18',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h.01',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5zM4 21h15',
  settings:
    'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h0a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5h0a1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v0a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
}

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

const MAIN_NAV: { key: ShellKey; label: string; href: string; icon: IconName }[] = [
  { key: 'hub', label: 'Visão geral', href: '/dashboard', icon: 'home' },
  { key: 'dealdesk', label: 'Deal Desk', href: '/dashboard/empresa', icon: 'desk' },
  { key: 'closer', label: 'Cockpit do Closer', href: '/dashboard/closer', icon: 'target' },
]

const MODULE_NAV: { key: ShellKey; label: string; href: string; icon: IconName }[] = [
  { key: 'breakdown', label: 'AI Breakdown', href: '/dashboard/ai-breakdown', icon: 'layers' },
  { key: 'pulse', label: 'Pulse', href: '/pulse', icon: 'activity' },
  { key: 'academy', label: 'Academy', href: '/academy', icon: 'book' },
]

const COMING_SOON = ['Matrix', 'Risk', 'Auction', 'Benchmark', 'Legal', 'Route', 'Club']

function NavItem({
  item,
  active,
  onClick,
  closeMenu,
}: {
  item: { key: ShellKey; label: string; href: string; icon: IconName }
  active: boolean
  onClick?: () => void
  closeMenu: () => void
}) {
  const cls = `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-semibold transition-colors ${
    active
      ? 'bg-emerald-50 text-emerald-800'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`
  const content = (
    <>
      <span className={active ? 'text-emerald-700' : 'text-slate-400'}>
        <Icon name={item.icon} />
      </span>
      <span className="truncate">{item.label}</span>
    </>
  )
  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        onClick={() => {
          closeMenu()
          onClick()
        }}
      >
        {content}
      </button>
    )
  }
  return (
    <Link href={item.href} className={cls} onClick={closeMenu} aria-current={active ? 'page' : undefined}>
      {content}
    </Link>
  )
}

export default function AppShell({
  active,
  userName,
  userEmail,
  orgName,
  onLogout,
  loggingOut,
  overrides,
  title,
  subtitle,
  actions,
  children,
}: {
  active: ShellKey
  userName: string
  userEmail?: string | null
  orgName?: string | null
  onLogout: () => void
  loggingOut?: boolean
  overrides?: Partial<Record<ShellKey, () => void>>
  title: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const closeMenu = () => setOpen(false)
  const initial = (userName || '?').trim().charAt(0).toUpperCase()

  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 flex-shrink-0 items-center px-5">
        <Link href="/dashboard" className="flex items-center gap-2.5" onClick={closeMenu}>
          <Image src="/logo.png" alt="" width={30} height={30} className="object-contain" />
          <span className="text-[17px] font-extrabold tracking-tight text-slate-900">
            DeuAcordo<span className="text-emerald-700">.com</span>
          </span>
        </Link>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-3">
        <div className="space-y-0.5">
          {MAIN_NAV.map((i) => (
            <NavItem key={i.key} item={i} active={active === i.key} onClick={overrides?.[i.key]} closeMenu={closeMenu} />
          ))}
        </div>

        <div>
          <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">Módulos</p>
          <div className="space-y-0.5">
            {MODULE_NAV.map((i) => (
              <NavItem key={i.key} item={i} active={active === i.key} onClick={overrides?.[i.key]} closeMenu={closeMenu} />
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">Em breve</p>
          <div className="flex flex-wrap gap-1.5 px-3">
            {COMING_SOON.map((n) => (
              <span key={n} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                {n}
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-0.5">
          <NavItem
            item={{ key: 'config', label: 'Configurações', href: '/dashboard/empresa/configuracoes', icon: 'settings' }}
            active={active === 'config'}
            onClick={overrides?.config}
            closeMenu={closeMenu}
          />
        </div>
      </nav>

      <div className="flex-shrink-0 border-t border-slate-200 p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-bold text-white">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-900">{userName}</p>
            <p className="truncate text-[11px] text-slate-500">{orgName || userEmail}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
          >
            {loggingOut ? '...' : 'Sair'}
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased selection:bg-emerald-200">
      {/* Menu fixo (telas largas) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-200 lg:block">{sidebar}</aside>

      {/* Menu em gaveta (celular e tablet) */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={closeMenu} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-2xl">{sidebar}</aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-50/85 backdrop-blur-xl">
          <div className="mx-auto flex min-h-16 max-w-6xl items-center gap-3 px-4 py-3 sm:px-8">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-200/70 lg:hidden"
              aria-label="Abrir menu"
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-900 sm:text-xl">{title}</h1>
              {subtitle && <p className="truncate text-[13px] text-slate-500">{subtitle}</p>}
            </div>
            {actions && <div className="flex flex-shrink-0 items-center gap-2">{actions}</div>}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  )
}

// ── Peças reutilizáveis ─────────────────────────────────────────

export const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  DRAFT: { label: 'Rascunho', cls: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
  IN_NEGOTIATION: { label: 'Em negociação', cls: 'bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  PENDING_APPROVAL: { label: 'Aguardando aprovação', cls: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  APPROVED: { label: 'Concluída', cls: 'bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' },
  REJECTED: { label: 'Cancelada', cls: 'bg-red-50 text-red-700', dot: 'bg-red-500' },
}

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  )
}

export function Stat({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'brand' | 'warn'
}) {
  const palette =
    tone === 'brand'
      ? 'bg-emerald-900 text-white'
      : tone === 'warn'
        ? 'bg-amber-50 text-slate-900 ring-1 ring-amber-200'
        : 'bg-white text-slate-900 ring-1 ring-slate-200'
  const sub = tone === 'brand' ? 'text-emerald-200' : 'text-slate-500'
  return (
    <div className={`rounded-3xl p-5 sm:p-6 ${palette}`}>
      <p className={`text-[13px] font-medium ${sub}`}>{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight sm:text-[34px]">{value}</p>
      {hint && <p className={`mt-1 text-xs ${sub}`}>{hint}</p>}
    </div>
  )
}

export function PrimaryButton({
  children,
  onClick,
  href,
  disabled,
  type = 'button',
}: {
  children: ReactNode
  onClick?: () => void
  href?: string
  disabled?: boolean
  type?: 'button' | 'submit'
}) {
  const cls =
    'inline-flex items-center justify-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60'
  if (href) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    )
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cls}>
      {children}
    </button>
  )
}

export function Spinner() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="text-center">
        <div className="relative mx-auto mb-4 h-10 w-10">
          <div className="absolute inset-0 rounded-full border-[3px] border-slate-200" />
          <div className="absolute inset-0 animate-spin rounded-full border-[3px] border-emerald-700 border-t-transparent" />
        </div>
        <p className="text-sm font-medium text-slate-500">Carregando…</p>
      </div>
    </div>
  )
}
