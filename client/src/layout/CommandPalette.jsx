import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useAuth } from '@/context/auth-context'
import { navPagesFor } from '@/router/pages'

// Ctrl+K (Cmd+K on Mac): jump to any page this role can open.
export default function CommandPalette({ open, onOpenChange }) {
  const { user } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const go = (path) => {
    onOpenChange(false)
    navigate(path)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Go to a page"
      description="Search pages by name"
    >
      <Command>
        <CommandInput placeholder="Go to a page..." />
        <CommandList>
          <CommandEmpty>No page matches that name.</CommandEmpty>
          <CommandGroup heading="Pages">
            {navPagesFor(user.role).map(({ path, title, icon: Icon }) => (
              <CommandItem key={path} value={title} onSelect={() => go(path)}>
                <Icon aria-hidden="true" />
                {title}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
