import React, { useState, useEffect, useCallback } from 'react'
import api from '@/lib/api'
import { useAuth } from '@/context/auth-context'
import { NotificationContext } from '@/context/notification-context'

export default function NotificationProvider({ children }) {
  const auth = useAuth()
  const user = auth?.user
  const [unreadCount, setUnreadCount] = useState(0)

  const refreshUnreadCount = useCallback(async () => {
    try {
      const response = await api.get('/notifications/count')
      if (response && response.data) {
        setUnreadCount(response.data.unreadCount)
      }
    } catch (error) {
      console.error('Failed to refresh unread count:', error)
    }
  }, [])

  useEffect(() => {
    if (!user) return

    refreshUnreadCount()
    const interval = setInterval(refreshUnreadCount, 30000)
    return () => clearInterval(interval)
  }, [refreshUnreadCount, user])

  return (
    <NotificationContext.Provider value={{ unreadCount, refreshUnreadCount }}>
      {children}
    </NotificationContext.Provider>
  )
}
