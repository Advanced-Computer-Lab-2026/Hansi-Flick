import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

// The logged-in user and auth actions, from anywhere inside the app:
//   const { user, logout } = useAuth()
//   user.role === ROLES.ADVISOR
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
