import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { ROLES } from '../constants/index.js'
import {
  createCourse,
  listCourses,
  getCourse,
  updateCourse,
  deleteCourse,
  previewCsv,
  importCsv,
} from '../controllers/catalogue.controller.js'

// Owner: 7amo (reqs 18–21, 128). Mounted at /api/courses in app.js.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADMINISTRATOR))
router.post('/import/preview', previewCsv)
router.post('/import', importCsv)
router.get('/', listCourses)
router.get('/:id', getCourse)
router.post('/', createCourse)
router.patch('/:id', updateCourse)
router.delete('/:id', deleteCourse)

export default router
