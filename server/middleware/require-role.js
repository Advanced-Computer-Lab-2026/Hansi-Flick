import AppError from '../utils/app-error.js'

// Allows only the given roles. Use after authenticate:
//   router.post('/', authenticate, requireRole(ROLES.ADMINISTRATOR), createTerm)
export default function requireRole(...roles) {
  return (req, _res, next) => {
    if (!roles.includes(req.user?.role)) {
      throw new AppError(403, "You don't have access to this action")
    }
    next()
  }
}
