// Owner: Layal (MS3 Appointments). Remembers the meeting an Advisor left through a
// "Go to" button, so every page can offer "Back to meeting" (ReturnToMeeting), and keeps
// unsaved meeting notes per appointment while they are away. Session only.
const RETURN_KEY = 'meeting-return'
const draftKey = (appointmentId) => `meeting-draft:${appointmentId}`

const read = (key) => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

// { to: '/appointments?appointment=<id>', label: 'Ahmed Hossam' } or null.
export const getMeetingReturn = () => read(RETURN_KEY)
export const setMeetingReturn = (value) => sessionStorage.setItem(RETURN_KEY, JSON.stringify(value))
export const clearMeetingReturn = () => sessionStorage.removeItem(RETURN_KEY)

// { notes, items: [{ key, text, done }] } typed but not saved yet, or null.
export const getMeetingDraft = (appointmentId) => read(draftKey(appointmentId))
export const setMeetingDraft = (appointmentId, draft) =>
  sessionStorage.setItem(draftKey(appointmentId), JSON.stringify(draft))
export const clearMeetingDraft = (appointmentId) =>
  sessionStorage.removeItem(draftKey(appointmentId))

// On logout: forget the meeting and every unsaved meeting draft, so nothing carries
// over to the next account on this browser.
export const clearAllMeetingState = () => {
  for (const key of Object.keys(sessionStorage)) {
    if (key === RETURN_KEY || key.startsWith('meeting-draft:')) sessionStorage.removeItem(key)
  }
}
