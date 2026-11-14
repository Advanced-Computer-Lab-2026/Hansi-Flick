import { useEffect, useState } from 'react'
import { BellOff, Loader2 } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useNotifications } from '@/context/notification-context'
import api, { getErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

// Day first, as dates are written in Egypt: "24 Sep 2026".
const formatDate = (value) =>
  new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// Req 5: every role sees its in-app notifications and marks them as read.
export default function NotificationsPage() {
  const { refreshUnreadCount } = useNotifications()
  const navigate = useNavigate()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    api
      .get('/notifications')
      .then(({ data }) => {
        setNotifications(data.notifications)
        setHasMore(data.hasMore)
      })
      .catch((err) => setError(getErrorMessage(err, 'Unable to load notifications.')))
      .finally(() => setLoading(false))
  }, [])

  async function loadMore() {
    setLoadingMore(true)
    try {
      const before = notifications.at(-1)._id
      const { data } = await api.get('/notifications', { params: { before } })
      setNotifications((list) => [...list, ...data.notifications])
      setHasMore(data.hasMore)
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  // Returns false if the request failed (the error is already shown).
  async function markRead(notification) {
    try {
      await api.patch(`/notifications/${notification._id}/read`)
      setNotifications((list) =>
        list.map((n) => (n._id === notification._id ? { ...n, read: true } : n)),
      )
      refreshUnreadCount()
      return true
    } catch (err) {
      toast.error(getErrorMessage(err))
      return false
    }
  }

  async function openNotification(notification) {
    if (!notification.read && !(await markRead(notification))) return
    if (notification.link) navigate(notification.link)
  }

  // The product manager asked for a button per notification, not only "Mark all".
  async function markOneAsRead(notification) {
    if (await markRead(notification)) toast.success('Notification marked as read')
  }

  async function markAllAsRead() {
    try {
      const { message } = await api.patch('/notifications/read-all')
      setNotifications((list) => list.map((n) => ({ ...n, read: true })))
      refreshUnreadCount()
      toast.success(message)
    } catch (err) {
      toast.error(getErrorMessage(err))
    }
  }

  const header = (
    <PageHeader
      title="Notifications"
      meta={<p className="text-sm text-muted-foreground">Your account alerts and updates</p>}
      actions={
        <Button
          variant="outline"
          onClick={markAllAsRead}
          disabled={loading || notifications.every((n) => n.read)}
        >
          Mark all as read
        </Button>
      }
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <div className="flex flex-col gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      </>
    )
  }

  if (error) {
    return (
      <>
        {header}
        <p className="text-destructive">{error}</p>
      </>
    )
  }

  return (
    <>
      {header}
      {notifications.length === 0 ? (
        <EmptyState icon={BellOff} title="No notifications" description="You're all caught up!" />
      ) : (
        <ul className="flex flex-col gap-4">
          {notifications.map((n) => (
            <li
              key={n._id}
              className={cn(
                'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:bg-muted sm:flex-row sm:items-start',
                n.read ? 'opacity-70' : 'border-l-4 border-l-primary',
              )}
            >
              <button
                type="button"
                onClick={() => openNotification(n)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="mb-1 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-3">
                    {!n.read && (
                      <span className="size-2 rounded-full bg-primary" aria-label="Unread" />
                    )}
                    <span className="text-sm font-semibold">{n.title}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDate(n.createdAt)}</span>
                </span>
                <span className="block text-sm text-muted-foreground">{n.message}</span>
                {n.link && <span className="mt-2 block text-xs text-primary">View details</span>}
              </button>
              {!n.read && (
                <Button
                  variant="outline"
                  size="sm"
                  className="self-end sm:self-start"
                  onClick={() => markOneAsRead(n)}
                >
                  Mark as read
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <Button variant="outline" className="self-center" onClick={loadMore} disabled={loadingMore}>
          {loadingMore && <Loader2 className="animate-spin" aria-hidden="true" />}
          Load more
        </Button>
      )}
    </>
  )
}
