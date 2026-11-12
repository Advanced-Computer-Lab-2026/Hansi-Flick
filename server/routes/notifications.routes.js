import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import { Notification } from '../models/index.js'
import respond from '../utils/respond.js'
import AppError from '../utils/app-error.js'

// Owner: Nour (req 5). Mounted at /api/notifications in app.js.
const router = Router()

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 50

// GET /api/notifications?limit=20&before=<notificationId>
// Newest first, one page at a time. To load more, pass the last notification's _id
// as `before`; hasMore says whether there is another page.
router.get('/', authenticate, async (req, res) => {
  const limit = req.query.limit === undefined ? DEFAULT_PAGE_SIZE : Number(req.query.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new AppError(400, `limit must be a whole number from 1 to ${MAX_PAGE_SIZE}`)
  }

  const filter = { user: req.user._id }
  if (req.query.before) {
    const last = await Notification.findOne({ _id: req.query.before, user: req.user._id })
    if (!last) throw new AppError(404, 'Notification not found')
    // Older than the last one shown; _id breaks ties between equal times.
    filter.$or = [
      { createdAt: { $lt: last.createdAt } },
      { createdAt: last.createdAt, _id: { $lt: last._id } },
    ]
  }

  const [page, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ])

  return respond.success(res, {
    data: {
      notifications: page.slice(0, limit),
      unreadCount,
      hasMore: page.length > limit,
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

// GET /api/notifications - Fetch user notifications
//router.get('/', authenticate, async (req, res) => {
//   try {
//     const notifications = await Notification.find({ user: req.user._id })
//       .sort({ createdAt: -1 })
//       .limit(50)

//     const unreadCount = await Notification.countDocuments({
//       user: req.user._id,
//       read: false
//     })

//     return respond.success(res, {
//       data: {
//         notifications,
//         unreadCount
//       }
//     })
//   } catch (error) {
//     return respond.error(res, error)
//   }
// })

// // PATCH /api/notifications/:id/read - Mark specific notification as read
// router.patch('/:id/read', authenticate, async (req, res) => {
//   try {
//     const notification = await Notification.findOneAndUpdate(
//       { _id: req.params.id, user: req.user._id },
//       { read: true, readAt: new Date() },
//       { new: true }
//     )

//     if (!notification) {
//       return respond.error(res, new Error('Notification not found'), 404)
//     }

//     return respond.success(res, { data: notification })
//   } catch (error) {
//     return respond.error(res, error)
//   }
// })

// // PATCH /api/notifications/read-all - Mark all as read
// router.patch('/read-all', authenticate, async (req, res) => {
//   try {
//     await Notification.updateMany(
//       { user: req.user._id, read: false },
//       { read: true, readAt: new Date() }
//     )

//     return respond.success(res, { message: 'All notifications marked as read' })
//   } catch (error) {
//     return respond.error(res, error)
//   }
// })

export default router
