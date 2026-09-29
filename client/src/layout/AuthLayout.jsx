import { Navigate, Outlet } from 'react-router'
import { DevLoginPanel } from '@/components/dev/DevRoleSwitcher'
import ThemeToggle from '@/components/ThemeToggle'
import { useAuth } from '@/context/auth-context'
import { HOME_BY_ROLE } from '@/router/pages'

// The frame for pages before login (log in, reset password).
export default function AuthLayout() {
  const { user, loading } = useAuth()
  if (!loading && user) return <Navigate to={HOME_BY_ROLE[user.role]} replace />

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-16 items-center justify-between border-b px-4 sm:px-9">
        <div className="flex flex-col">
          <span className="font-display text-xl font-semibold tracking-tight">Scheduling</span>
          <span className="text-xs text-muted-foreground">German University in Cairo</span>
        </div>
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 px-4 py-10">
        <Outlet />
        <DevLoginPanel />
      </main>
    </div>
  )
}
