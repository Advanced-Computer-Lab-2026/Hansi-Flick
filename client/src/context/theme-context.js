import { createContext, useContext } from 'react'

export const ThemeContext = createContext(null)

// theme: 'light' | 'dark' | 'system' (the user's choice)
// resolvedTheme: 'light' | 'dark' (what is actually shown)
//   const { resolvedTheme, setTheme } = useTheme()
export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>')
  return context
}
