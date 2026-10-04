import React, { useState, useEffect } from 'react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { BellOff } from 'lucide-react'
import { useNavigate } from 'react-router'
import PageHeader from '@/components/PageHeader'
import EmptyState from '@/components/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  async function loadNotifications() {
    try {
      setLoading(true)
      const response = await api.get('/notifications')
      if (response && response.data) {
        setNotifications(response.data.notifications)
      } else {
        setNotifications([])
      }
    } catch {
      setError('Unable to load notifications.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const init = async () => {
      await loadNotifications()
    }
    init()
  }, [])

  async function markAsRead(id) {
    try {
      await api.patch(`/notifications/${id}/read`)
      setNotifications(prev =>
        prev.map(n => n._id === id ? { ...n, read: true } : n)
      )
      toast.success('Marked as read')
    } catch (err) {
      console.error('Failed to mark as read:', err)
    }
  }

  async function markAllAsRead() {
    try {
      await api.patch('/notifications/read-all')
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
      toast.success('Marked all as read')
    } catch (err) {
      console.error('Failed to mark all as read:', err)
    }
  }

  if (loading) {
    return (
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <PageHeader title="Notifications" />
        <div className="space-y-4">
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6 text-center max-w-4xl mx-auto">
        <PageHeader title="Notifications" />
        <p className="text-destructive mt-4">{error}</p>
      </div>
    )
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <PageHeader
        title="Notifications"
        meta={<p className="text-sm text-muted-foreground">Manage your account alerts and updates</p>}
        actions={
          <Button
            variant="outline"
            onClick={markAllAsRead}
            disabled={notifications.every(n => n.read)}
          >
            Mark all as read
          </Button>
        }
      />

      <div className="mt-6">
        {notifications.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title="No notifications"
            description="You're all caught up!"
          />
        ) : (
          <div className="grid gap-4">
            {notifications.map((n) => (
              <div
                key={n._id}
                className={`p-4 rounded-lg border bg-card transition-colors cursor-pointer ${n.read ? 'opacity-70' : 'border-l-4 border-l-primary'}`}
                onClick={() => {
                  markAsRead(n._id)
                  if (n.link) navigate(n.link)
                }}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-3">
                    {!n.read && <div className="h-2 w-2 rounded-full bg-primary" />}
                    <span className="font-semibold text-sm">{n.title}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {new Date(n.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">{n.message}</p>
                {n.link && (
                  <div className="mt-2 text-right">
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs">
                      View Details
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
