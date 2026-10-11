// Throw this from any controller or service to send an error response:
//   throw new AppError(409, 'Deadline passed')
//   throw new AppError(400, 'Invalid rows', [{ row: 3, message: 'Missing code' }])
// The error handler turns it into { success: false, message, errors }.
export default class AppError extends Error {
  constructor(statusCode, message, errors = []) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.errors = errors
  }
}
