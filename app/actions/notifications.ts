'use server'

import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/auth'

export async function getMyNotifications() {
  try {
    const user = await requireUser()
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, kind: true, title: true, body: true, readAt: true, createdAt: true } }),
      prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ])
    return { success: true, items, unread }
  } catch {
    return { success: false, items: [], unread: 0 }
  }
}

export async function markNotificationsRead() {
  try {
    const user = await requireUser()
    await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } })
    return { success: true }
  } catch {
    return { success: false }
  }
}
