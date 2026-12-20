'use client'

import { useEffect, useRef, useState } from 'react'
import { getMyNotifications, markNotificationsRead } from '@/app/actions/notifications'

type Item = Awaited<ReturnType<typeof getMyNotifications>>['items'][number]

const tempo = (d: Date | string) => {
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  return new Date(d).toLocaleDateString('pt-BR')
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [unread, setUnread] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    const load = () => getMyNotifications().then(r => { if (alive && r.success) { setItems(r.items); setUnread(r.unread) } })
    load()
    const t = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && unread > 0) {
      setUnread(0)
      await markNotificationsRead()
    }
  }

  return (
    <div ref={box} className="relative">
      <button onClick={toggle} aria-label={`Avisos${unread ? ` (${unread} novos)` : ''}`}
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-200">
          <p className="border-b border-slate-100 px-4 py-3 text-sm font-bold text-slate-900">Avisos</p>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {items.map(n => (
              <li key={n.id} className={`px-4 py-3 ${n.readAt ? '' : 'bg-emerald-50/50'}`}>
                <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                <p className="text-[13px] leading-snug text-slate-600">{n.body}</p>
                <p className="mt-1 text-[11px] text-slate-400">{tempo(n.createdAt)}</p>
              </li>
            ))}
            {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Nenhum aviso por enquanto.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
