// The standard response shape (CONTRIBUTING.md). Every controller responds through
// this helper so the client can handle all endpoints the same way.
//   respond.success(res, { data: course, message: 'Course created', status: 201 })
//   respond.error(res, { status: 404, message: 'Course not found' })
// For errors, throwing an AppError is usually simpler.
const respond = {
  success(res, { data = null, message = '', status = 200 } = {}) {
    return res.status(status).json({ success: true, data, message })
  },

  error(res, { status = 500, message = 'Something went wrong', errors = [] } = {}) {
    return res.status(status).json({ success: false, message, errors })
  },
}

export default respond
