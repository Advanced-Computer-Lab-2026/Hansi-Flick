import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import { Notification } from '../models/index.js'
import respond from '../utils/respond.js'
import AppError from '../utils/app-error.js'

// Owner: Nour (req 5). Mounted at /api/notifications in app.js.
const router = Router()

// GET /api/notifications - Fetch user notifications
router.get('/', authenticate, async (req, res) => {
  const notifications = await Notification.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .limit(50)

  const unreadCount = await Notification.countDocuments({
    user: req.user._id,
    read: false,
  })

  return respond.success(res, {
    data: {
      notifications,
      unreadCount,
    },
  })
})

// GET /api/notifications/count - Fetch only the unread count
router.get('/count', authenticate, async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    user: req.user._id,
    read: false,
  })

  return respond.success(res, {
    data: { unreadCount },
  })
})

// PATCH /api/notifications/:id/read - Mark specific notification as read
router.patch('/:id/read', authenticate, async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { read: true, readAt: new Date() },
    { new: true },
  )

  if (!notification) {
    throw new AppError(404, 'Notification not found')
  }

  return respond.success(res, { data: notification })
})

// PATCH /api/notifications/read-all - Mark all as read
router.patch('/read-all', authenticate, async (req, res) => {
  await Notification.updateMany(
    { user: req.user._id, read: false },
    { read: true, readAt: new Date() },
  )

  return respond.success(res, { message: 'All notifications marked as read' })
})

export default router
