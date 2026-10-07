import { useEffect, useState } from 'react'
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
import { useNotifications } from '@/context/notification-context'
import { toast } from 'sonner'
import api, { getErrorMessage } from '@/lib/api'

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
      navigate(link || '/notifications')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative border bg-card"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        >
          <Bell aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-danger text-xs font-bold text-danger-foreground ring-2 ring-background">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="border-b px-4 py-2 font-semibold">Notifications</div>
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
                className="flex cursor-pointer flex-col items-start p-3"
                onClick={() => handleNotificationClick(n._id, n.link)}
              >
                <div className="mb-1 flex w-full items-start justify-between">
                  <span className="text-sm font-medium">{n.title}</span>
                  {!n.read && <span className="h-2 w-2 rounded-full bg-primary" />}
                </div>
                <p className="line-clamp-2 text-xs text-muted-foreground">{n.message}</p>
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
