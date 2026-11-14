import { createContext, useContext } from 'react'

export const NotificationContext = createContext({
  unreadCount: 0,
  refreshUnreadCount: async () => {},
})

export function useNotifications() {
  return useContext(NotificationContext)
}
