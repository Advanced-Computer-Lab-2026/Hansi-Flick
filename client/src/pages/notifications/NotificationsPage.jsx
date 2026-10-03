import React, { useState, useEffect } from 'react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { BellOff } from 'lucide-react'
import { useNavigate } from 'react-router'

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  async function loadNotifications() {
    try {
      setLoading(true)
      const response = await api.get('/notifications')
      // The axios interceptor unwraps response.data, so we use response.data.notifications
      if (response && response.data) {
        setNotifications(response.data.notifications)
      } else {
        setNotifications([])
      }
    } catch (err) {
      setError('Unable to load notifications.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadNotifications()
  }, [])

  async function markAsRead(id) {
    try {
      await api.patch(`/notifications/${id}/read`)
      setNotifications(prev =>
        prev.map(n => n._id === id ? { ...n, read: true } : n)
      )
    } catch (err) {
      console.error('Failed to mark as read:', err)
    }
  }

  async function markAllAsRead() {
    try {
      await api.patch('/notifications/read-all')
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    } catch (err) {
      console.error('Failed to mark all as read:', err)
    }
  }

  if (loading) {
    return (
      <div className="p-6 text-center">
        <p className="text-gray-500">Loading notifications...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6 text-center">
        <p className="text-red-600">{error}</p>
      </div>
    )
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="text-sm text-gray-500">Manage your account alerts and updates</p>
        </div>
        <Button
          variant="outline"
          onClick={markAllAsRead}
          disabled={notifications.every(n => n.read)}
        >
          Mark all as read
        </Button>
      </div>

      {notifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <BellOff size={48} className="text-gray-300 mb-4" />
          <h2 className="text-lg font-medium">No notifications</h2>
          <p className="text-gray-500">You're all caught up!</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {notifications.map((n) => (
            <div
              key={n._id}
              className={`p-4 rounded-lg border bg-white transition-colors cursor-pointer ${n.read ? 'opacity-70' : 'border-l-4 border-l-blue-500'}`}
              onClick={() => {
                markAsRead(n._id)
                if (n.link) navigate(n.link)
              }}
            >
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-3">
                  {!n.read && <div className="h-2 w-2 rounded-full bg-blue-500" />}
                  <span className="font-semibold text-sm">{n.title}</span>
                </div>
                <span className="text-xs text-gray-400">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
              <p className="text-sm text-gray-600">{n.message}</p>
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
  )
}
