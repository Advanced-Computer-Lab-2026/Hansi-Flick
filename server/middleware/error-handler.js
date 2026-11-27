import mongoose from 'mongoose'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Unknown /api routes.
export function notFound(req, _res) {
  throw new AppError(404, `No endpoint at ${req.method} ${req.originalUrl}`)
}

// Turns every thrown error into the standard error shape. Express 5 forwards
// errors from async handlers here automatically, so controllers just throw.
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return respond.error(res, { status: err.statusCode, message: err.message, errors: err.errors })
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }))
    return respond.error(res, { status: 400, message: 'Some fields are invalid', errors })
  }

  if (
    err instanceof mongoose.Error.VersionError ||
    err instanceof mongoose.Error.DocumentNotFoundError
  ) {
    return respond.error(res, {
      status: 409,
      message: 'This record changed. Refresh and try again',
    })
  }

  if (err instanceof mongoose.Error.CastError) {
    return respond.error(res, { status: 400, message: `Invalid ${err.path}: ${err.value}` })
  }

  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue ?? {})
    return respond.error(res, {
      status: 409,
      message: `A record with this ${fields.join(' and ') || 'value'} already exists`,
      errors: fields.map((field) => ({ field, message: 'Already exists' })),
    })
  }

  if (err.type === 'entity.parse.failed') {
    return respond.error(res, { status: 400, message: 'Request body is not valid JSON' })
  }

  console.error(err)
  return respond.error(res, { status: 500, message: 'Something went wrong on the server' })
}
