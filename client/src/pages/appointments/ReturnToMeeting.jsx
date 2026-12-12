import { useEffect, useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import { clearMeetingReturn, getMeetingReturn } from '@/lib/meeting-return'

// Owner: Layal (MS3 Appointments). After an Advisor leaves a meeting page through a
// "Go to" button, a small "Back to meeting" button floats at the bottom of every page
// until they return to the meeting or close it. Rendered once, in AppShell.
export default function ReturnToMeeting() {
  const location = useLocation()
  const { user } = useAuth()
  // Bumped by the close button to re-read the (now cleared) target.
  const [, setDismissed] = useState(0)
  const target = getMeetingReturn()
  const atMeeting = Boolean(target) && `${location.pathname}${location.search}` === target.to

  // Back at the meeting: forget it, so the button doesn't follow them afterwards.
  useEffect(() => {
    if (atMeeting) clearMeetingReturn()
  }, [atMeeting])

  // Only Advisors run meetings; never show another account's meeting.
  if (!target || atMeeting || user?.role !== ROLES.ADVISOR) return null
  return (
    <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card p-1 shadow-lg">
      <Button size="sm" className="rounded-full" asChild>
        <Link to={target.to}>
          <ArrowLeft aria-hidden="true" />
          Back to meeting{target.label ? ` with ${target.label}` : ''}
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 rounded-full"
        aria-label="Close"
        onClick={() => {
          clearMeetingReturn()
          setDismissed((value) => value + 1)
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
