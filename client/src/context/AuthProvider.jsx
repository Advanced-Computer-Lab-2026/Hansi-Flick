import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '@/lib/api'
import { AuthContext } from './auth-context'

// Knows who is logged in by asking the server (GET /api/auth/me) on load.
// The session itself is the httpOnly cookie, which JavaScript never reads.
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Asks the server who is logged in (null when nobody is).
  const fetchUser = () =>
    api.get('/auth/me').then(
      ({ data }) => data.data,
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

  // Logic for Requirement 3: Logout
  const logout = useCallback(async () => {
    try {
      // 1. Tell the backend to clear the httpOnly cookie
      await api.post('/auth/logout')
    } catch (err) {
      // Even if the server fails, we clear the frontend state to force a logout
      console.error('Logout request failed', err)
    } finally {
      // 2. Clear the user state so the app returns to the login screen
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
