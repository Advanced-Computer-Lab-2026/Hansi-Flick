import { useCallback, useEffect, useState } from 'react'
import api from '@/lib/api'
import { useAuth } from '@/context/auth-context'
import { NotificationContext } from '@/context/notification-context'

const REFRESH_EVERY_MS = 30000

// Keeps the unread count for the bell, refreshed every 30 seconds while logged in.
// Pages that mark notifications as read call refreshUnreadCount() to update it now.
export default function NotificationProvider({ children }) {
  const { user } = useAuth()
  const [unreadCount, setUnreadCount] = useState(0)

  const refreshUnreadCount = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/count')
      setUnreadCount(data.unreadCount)
    } catch {
      // A missed refresh is harmless; the next one catches up.
    }
  }, [])

  useEffect(() => {
    if (!user) return undefined
    const first = setTimeout(refreshUnreadCount, 0)
    const interval = setInterval(refreshUnreadCount, REFRESH_EVERY_MS)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [refreshUnreadCount, user])

  return (
    <NotificationContext.Provider
      value={{ unreadCount: user ? unreadCount : 0, refreshUnreadCount }}
    >
      {children}
    </NotificationContext.Provider>
  )
}
