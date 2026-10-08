import { ShieldX } from 'lucide-react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ROLE_LABELS } from '@/constants'
import { useAuth } from '@/context/auth-context'
import { canOpenPage, homeFor } from './pages'

// Logged-in pages only. Visitors go to /login and come back afterwards.
export function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-svh flex-col gap-4 p-9">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  return <Outlet />
}

// One page, for some roles. Others see why they can't open it.
export function RequireRole({ roles, children }) {
  const { user } = useAuth()
  if (canOpenPage(roles, user)) return children

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="No access" />
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-16 text-center">
        <ShieldX className="size-6 text-muted-foreground" aria-hidden="true" />
        <p className="max-w-md text-sm text-muted-foreground">
          {user.inAdvisingSystem === false
            ? 'You were removed from the advising system, so advisor pages are no longer available.'
            : `This page is for ${roles.map((role) => ROLE_LABELS[role]).join(', ')} accounts. You are logged in as ${ROLE_LABELS[user.role]}.`}
        </p>
        <Button asChild>
          <Link to={homeFor(user)}>Go to my home page</Link>
        </Button>
      </div>
    </div>
  )
}

export function HomeRedirect() {
  const { user } = useAuth()
  return <Navigate to={homeFor(user)} replace />
}

export function NotFound() {
  const { user } = useAuth()
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Page not found" />
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-16 text-center">
        <p className="text-sm text-muted-foreground">
          There is no page at this address. It may have moved.
        </p>
        <Button asChild>
          <Link to={homeFor(user)}>Go to my home page</Link>
        </Button>
      </div>
    </div>
  )
}
