import { matchPath, NavLink, useLocation } from 'react-router'
import { ROLE_LABELS } from '@/constants'
import { useAuth } from '@/context/auth-context'
import { cn } from '@/lib/utils'
import { navPagesFor } from '@/router/pages'

// Role-based navigation. The active page is an ink pill (Ledger).
export default function Sidebar({ onNavigate }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const pages = navPagesFor(user)
  // A page listed in an entry's `activeOn` highlights that entry only.
  const owner = pages.find((page) => page.activeOn?.some((pattern) => matchPath(pattern, pathname)))

  return (
    <div className="flex h-full flex-col gap-8 px-4.5 py-7">
      <div className="flex flex-col gap-0.5 px-2.5">
        <span className="font-display text-2xl font-semibold tracking-tight">Scheduling</span>
        <span className="text-xs text-muted-foreground">German University in Cairo</span>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-0.5 text-sm">
        {pages.map(({ path, title, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2.5 transition-colors',
                (owner ? owner.path === path : isActive)
                  ? 'bg-sidebar-primary font-medium text-sidebar-primary-foreground'
                  : 'hover:bg-sidebar-accent',
              )
            }
          >
            <Icon className="size-4 shrink-0 opacity-70" aria-hidden="true" />
            {title}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5 border-t px-2.5 pt-4">
        <span className="text-sm font-medium">{user.fullName}</span>
        <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
      </div>
    </div>
  )
}
