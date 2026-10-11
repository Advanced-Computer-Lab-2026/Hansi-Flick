import { FlaskConical } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ROLE_LABELS, ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import { getErrorMessage } from '@/lib/api'
import { HOME_BY_ROLE } from '@/router/pages'

// Development only: log in as the first seeded user of any role, no password.
// Hidden in production builds (import.meta.env.DEV is false there).

function useSwitchRole() {
  const { loginAs } = useAuth()
  const navigate = useNavigate()
  return async (role) => {
    try {
      const user = await loginAs(role)
      toast.success(`Logged in as ${user.fullName} (${ROLE_LABELS[role]})`)
      navigate(HOME_BY_ROLE[role])
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }
}

// Top bar menu.
export function DevRoleMenu() {
  const switchRole = useSwitchRole()
  const navigate = useNavigate()
  if (!import.meta.env.DEV) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="border border-dashed text-muted-foreground">
          <FlaskConical data-icon="inline-start" aria-hidden="true" />
          Switch role
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Development only</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {Object.values(ROLES).map((role) => (
          <DropdownMenuItem key={role} onSelect={() => switchRole(role)}>
            {ROLE_LABELS[role]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/dev/components')}>
          Component examples
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Under the login form.
export function DevLoginPanel() {
  const switchRole = useSwitchRole()
  if (!import.meta.env.DEV) return null

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed p-4">
      <p className="text-sm text-muted-foreground">Development only: log in as a seeded user.</p>
      <div className="flex flex-wrap gap-2">
        {Object.values(ROLES).map((role) => (
          <Button key={role} variant="outline" size="sm" onClick={() => switchRole(role)}>
            {ROLE_LABELS[role]}
          </Button>
        ))}
      </div>
    </div>
  )
}
