import axios from 'axios'

// The one HTTP client (CONTRIBUTING.md). Calls go to /api on the same origin (the
// Vite proxy forwards them to the server), and the auth cookie is sent with them.
//
// Responses are unwrapped to the server's standard shape, so:
//   const { data: terms } = await api.get('/terms')
//   const { message } = await api.post('/terms', values)
// Errors are thrown as usual; use getErrorMessage/getFieldErrors to show them.
const api = axios.create({ baseURL: '/api', withCredentials: true })

api.interceptors.response.use((response) => response.data)

// The server's message for a failed request, e.g. "Deadline passed".
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again') {
  return error?.response?.data?.message ?? fallback
}

// Field errors from the server as { fieldName: message }, for showing inline in forms.
export function getFieldErrors(error) {
  const errors = error?.response?.data?.errors ?? []
  return Object.fromEntries(errors.filter((e) => e.field).map((e) => [e.field, e.message]))
}

export default api
