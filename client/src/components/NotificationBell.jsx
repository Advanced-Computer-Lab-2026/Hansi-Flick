import React, { useState, useEffect } from 'react'
import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useNotifications } from '@/context/notification-context.jsx'
import api from '@/lib/api'

export default function NotificationBell() {
  const { unreadCount, refreshUnreadCount } = useNotifications()
  const navigate = useNavigate()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)

  async function fetchRecent() {
    try {
      setLoading(true)
      const response = await api.get('/notifications')
      if (response && response.data) {
        setNotifications(response.data.notifications.slice(0, 5))
      }
    } catch (error) {
      console.error('Failed to fetch recent notifications:', error)
    } finally {
      setLoading(false)
    }
  }

  // Fetch notifications when the dropdown is opened to ensure data is current
  useEffect(() => {
    if (open) {
      const update = async () => {
        await fetchRecent()
      }
      update()
    }
  }, [open])

  // Also refresh the list whenever the global unreadCount changes
  useEffect(() => {
    const update = async () => {
      await fetchRecent()
    }
    update()
  }, [unreadCount])

  const handleNotificationClick = async (id, link) => {
    try {
      await api.patch(`/notifications/${id}/read`)
      await refreshUnreadCount()
      if (link) {
        navigate(link)
      } else {
        navigate('/notifications')
      }
    } catch (error) {
      console.error('Failed to mark notification as read:', error)
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative p-2 border bg-card text-muted-foreground hover:text-foreground transition-colors" aria-label="Notifications">
          <Bell size={20} />
          {unreadCount > 0 && (
            <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-danger text-danger-foreground text-xs font-bold">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="px-4 py-2 font-semibold border-b">Notifications</div>
        <div className="max-h-96 overflow-y-auto">
          {loading && notifications.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">Loading...</div>
          ) : notifications.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No notifications yet
            </div>
          ) : (
            notifications.map((n) => (
              <DropdownMenuItem
                key={n._id}
                className="flex flex-col items-start p-3 cursor-pointer"
                onClick={() => handleNotificationClick(n._id, n.link)}
              >
                <div className="flex justify-between w-full items-start mb-1">
                  <span className="font-medium text-sm">{n.title}</span>
                  {!n.read && (
                    <span className="h-2 w-2 rounded-full bg-primary" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2">{n.message}</p>
              </DropdownMenuItem>
            ))
          )}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="justify-center text-xs font-medium text-primary"
          onClick={() => navigate('/notifications')}
        >
          View All Notifications
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
