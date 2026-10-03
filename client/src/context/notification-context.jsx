import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import api from '@/lib/api'
import { useAuth } from '@/context/auth-context'

const NotificationContext = createContext({
  unreadCount: 0,
  refreshUnreadCount: async () => {},
})

export function NotificationProvider({ children }) {
  const { user } = useAuth()
  const [unreadCount, setUnreadCount] = useState(0)

  const refreshUnreadCount = useCallback(async () => {
    try {
      const response = await api.get('/notifications')
      if (response && response.data) {
        setUnreadCount(response.data.unreadCount)
      }
    } catch (error) {
      console.error('Failed to refresh unread count:', error)
    }
  }, [])

  useEffect(() => {
    // Reset count to 0 immediately when the user changes to avoid showing the previous user's count
    setUnreadCount(0)
    refreshUnreadCount()

    const interval = setInterval(refreshUnreadCount, 5000)
    return () => clearInterval(interval)
  }, [refreshUnreadCount, user])

  return (
    <NotificationContext.Provider value={{ unreadCount, refreshUnreadCount }}>
      {children}
    </NotificationContext.Provider>
  )
}

export function useNotifications() {
  return useContext(NotificationContext)
}
