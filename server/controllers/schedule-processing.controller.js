import respond from '../utils/respond.js'
import { readProcessing, transitionSchedule } from '../services/schedule-processing.service.js'

export async function read(req, res) {
  respond.success(res, {
    data: await readProcessing(req.user, req.params.studentId, req.query.term),
  })
}
export const change = (action) => async (req, res) => {
  const data = await transitionSchedule(req.user, req.params.studentId, action, req.body)
  respond.success(res, {
    data,
    message:
      action === 'ready'
        ? 'Schedule ready for student review'
        : action === 'process'
          ? 'Schedule processed'
          : 'Schedule reopened',
  })
}
