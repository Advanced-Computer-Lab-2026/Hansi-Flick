import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '@/lib/api'
import { clearAllMeetingState } from '@/lib/meeting-return'
import { AuthContext } from './auth-context'

// Knows who is logged in by asking the server (GET /api/auth/me) on load.
// The session itself is the httpOnly cookie, which JavaScript never reads.
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Asks the server who is logged in (null when nobody is).
  const fetchUser = () =>
    api.get('/auth/me').then(
      ({ data }) => data,
      () => null,
    )

  // Re-check after something changed the session (e.g. profile updates).
  const refresh = useCallback(async () => setUser(await fetchUser()), [])

  useEffect(() => {
    let cancelled = false
    fetchUser().then((current) => {
      if (cancelled) return
      setUser(current)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Development only: log in as the first seeded user of a role.
  const loginAs = useCallback(async (role) => {
    const { data } = await api.post(`/dev/login-as/${role}`)
    setUser(data)
    return data
  }, [])

  // Req 3: the server clears the httpOnly cookie; the screen logs out either way.
  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout')
    } catch {
      // Still logged out on this screen; the cookie expires on its own.
    } finally {
      clearAllMeetingState()
      setUser(null)
    }
  }, [])

  // Login pages call setUser with the user the login endpoint returns.
  const value = useMemo(
    () => ({ user, loading, setUser, refresh, loginAs, logout }),
    [user, loading, refresh, loginAs, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
