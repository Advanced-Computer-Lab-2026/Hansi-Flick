import { ROLES } from '../constants/index.js'
import AppError from '../utils/app-error.js'

// An advisor the coordinator removed from the advising system (req 12). They keep
// their login as GUC staff but lose every advisor function, so no role-restricted
// route accepts them; routes open to every logged-in user (profile, notifications)
// don't use requireRole and still work.
export const isRemovedAdvisor = (user) =>
  user?.role === ROLES.ADVISOR && user.inAdvisingSystem === false

// Allows only the given roles. Use after authenticate:
//   router.post('/', authenticate, requireRole(ROLES.ADMINISTRATOR), createTerm)
export default function requireRole(...roles) {
  return (req, _res, next) => {
    if (isRemovedAdvisor(req.user)) {
      throw new AppError(403, 'You are no longer in the advising system')
    }
    if (!roles.includes(req.user?.role)) {
      throw new AppError(403, "You don't have access to this action")
    }
    next()
  }
}
