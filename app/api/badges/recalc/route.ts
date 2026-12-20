import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { ADMIN_COOKIE, isAdminSession } from '@/lib/admin-session'
import { recalcAllBadges } from '@/lib/badges/server'

export const dynamic = 'force-dynamic'

// Rotina diária (Vercel Cron envia "Authorization: Bearer <CRON_SECRET>") ou sessão de administrador.
// Sem CRON_SECRET configurado, só o administrador consegue disparar.
async function isAuthorized(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`) return true
  return isAdminSession(request.cookies.get(ADMIN_COOKIE)?.value)
}

export async function GET(request: NextRequest) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ success: false, error: 'Não autorizado.' }, { status: 401 })
  }
  try {
    const result = await recalcAllBadges()
    return NextResponse.json({ success: true, ...result })
  } catch (e) {
    console.error('Badges: erro no recálculo diário', e)
    return NextResponse.json({ success: false, error: 'Erro ao recalcular badges.' }, { status: 500 })
  }
}
