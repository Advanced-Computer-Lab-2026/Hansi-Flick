import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ThemeContext } from './theme-context'

const STORAGE_KEY = 'theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function readStoredTheme() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? 'system'
  } catch {
    return 'system'
  }
}

const subscribeToSystem = (onChange) => {
  const media = window.matchMedia(DARK_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
const systemPrefersDark = () => window.matchMedia(DARK_QUERY).matches

// Light/dark mode via the `dark` class on <html> (theme.css reads it). The choice is
// remembered in this browser; index.html applies it before the first paint.
export default function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStoredTheme)
  const systemDark = useSyncExternalStore(subscribeToSystem, systemPrefersDark)
  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolvedTheme === 'dark')
    root.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme: (next) => {
        setThemeState(next)
        try {
          localStorage.setItem(STORAGE_KEY, next)
        } catch {
          // Private mode: the choice lasts until the tab closes.
        }
      },
    }),
    [theme, resolvedTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
