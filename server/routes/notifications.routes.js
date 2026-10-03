import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import Notification from '../models/notification.model.js'
import respond from '../utils/respond.js'

const router = Router()

// GET /api/notifications - Fetch user notifications
router.get('/', authenticate, async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)

    const unreadCount = await Notification.countDocuments({
      user: req.user._id,
      read: false
    })

    return respond.success(res, {
      data: {
        notifications,
        unreadCount
      }
    })
  } catch (error) {
    return respond.error(res, error)
  }
})

// PATCH /api/notifications/:id/read - Mark specific notification as read
router.patch('/:id/read', authenticate, async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { read: true, readAt: new Date() },
      { new: true }
    )

    if (!notification) {
      return respond.error(res, new Error('Notification not found'), 404)
    }

    return respond.success(res, { data: notification })
  } catch (error) {
    return respond.error(res, error)
  }
})

// PATCH /api/notifications/read-all - Mark all as read
router.patch('/read-all', authenticate, async (req, res) => {
  try {
    await Notification.updateMany(
      { user: req.user._id, read: false },
      { read: true, readAt: new Date() }
    )

    return respond.success(res, { message: 'All notifications marked as read' })
  } catch (error) {
    return respond.error(res, error)
  }
})

export default router
