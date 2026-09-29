import { Fragment } from 'react'
import { Bell, LogOut, Menu, Search, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { DevRoleMenu } from '@/components/dev/DevRoleSwitcher'
import ThemeToggle from '@/components/ThemeToggle'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuth } from '@/context/auth-context'
import { useBreadcrumbs } from './breadcrumbs-context'

export default function TopBar({ onOpenPalette, onOpenMenu }) {
  const { user, logout } = useAuth()
  const { breadcrumbs } = useBreadcrumbs()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    toast.success('You are logged out')
    navigate('/login')
  }

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b px-4 sm:px-9">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Open menu"
          onClick={onOpenMenu}
        >
          <Menu aria-hidden="true" />
        </Button>
        <Breadcrumb>
          <BreadcrumbList>
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1
              return (
                <Fragment key={`${crumb.label}-${index}`}>
                  {index > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem>
                    {isLast || !crumb.to ? (
                      <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink asChild>
                        <Link to={crumb.to}>{crumb.label}</Link>
                      </BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                </Fragment>
              )
            })}
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex items-center gap-2.5">
        <DevRoleMenu />
        <Button
          variant="ghost"
          className="hidden w-72 justify-between border bg-card font-normal text-muted-foreground md:flex"
          onClick={onOpenPalette}
        >
          <span className="flex items-center gap-2">
            <Search aria-hidden="true" />
            Go to a page
          </span>
          <kbd className="rounded-sm border px-1.5 font-mono text-xs">Ctrl K</kbd>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="border bg-card"
          aria-label="Notifications"
          asChild
        >
          <Link to="/notifications">
            <Bell aria-hidden="true" />
          </Link>
        </Button>
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="border bg-card"
              aria-label="Account menu"
            >
              <UserRound aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              <span className="text-foreground">{user.fullName}</span>
              <span className="truncate text-xs font-normal">{user.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/profile">
                <UserRound aria-hidden="true" />
                Profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleLogout}>
              <LogOut aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
