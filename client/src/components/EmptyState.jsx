import { Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

// What a list or section shows when it has nothing in it. Say what's missing and,
// when the user can fix it, give them the action.
//   <EmptyState
//     title="No terms yet"
//     description="Create the first academic term to start adding offerings."
//     action={<Button onClick={openCreate}>Create term</Button>}
//   />
export default function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-6 py-14 text-center', className)}>
      <Icon className="mb-1 size-6 text-muted-foreground" aria-hidden="true" />
      <h3 className="font-sans text-base font-semibold">{title}</h3>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
