import { Router } from 'express'
import { read, change } from '../controllers/schedule-processing.controller.js'

// Owner: Layal. Mounted inside the authenticated schedule-builder router.
const router = Router()
const path = '/students/:studentId/processing'
router.get(path, read)
router.post(`${path}/ready`, change('ready'))
router.post(`${path}/process`, change('process'))
router.post(`${path}/reopen`, change('reopen'))
export default router
