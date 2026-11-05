import { Clipboard } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

// Student IDs stay selectable; the adjacent button copies the ID for assignment searches.
export default function StudentId({ studentId }) {
  const copy = async (event) => {
    event.preventDefault()
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(String(studentId))
      toast.success('Student ID copied')
    } catch {
      toast.error('Could not copy student ID. Select and copy the ID manually.')
    }
  }

  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="font-mono">{studentId ?? '—'}</span>
      {studentId != null && studentId !== '' && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Copy student ID ${studentId}`}
          title="Copy student ID"
          onKeyDown={(event) => event.stopPropagation()}
          onClick={copy}
        >
          <Clipboard aria-hidden="true" />
        </Button>
      )}
    </span>
  )
}
