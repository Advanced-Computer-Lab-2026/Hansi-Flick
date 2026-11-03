import StudentId from '@/components/StudentId'
import { useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import { FormError } from '@/components/form/FormDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'
import { templateTitle } from './template-helpers'

// Req 30: assign normal students to this group, or move them here from another
// group. Each gets a processed schedule copied from the published template.
export default function AssignStudentsDialog({ open, onOpenChange, template, onAssigned }) {
  const [loaded, setLoaded] = useState({ id: null, students: [] })
  const [selected, setSelected] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open || !template) return undefined
    let cancelled = false
    api
      .get(`/schedule-templates/${template._id}/students/assignable`)
      .then(({ data }) => !cancelled && setLoaded({ id: template._id, students: data }))
      .catch((err) => !cancelled && toast.error(getErrorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [open, template])

  const loading = !template || loaded.id !== template._id
  const query = search.trim().toLowerCase()
  const students = loading
    ? []
    : loaded.students.filter((s) =>
        `${s.studentId} ${s.fullName} ${s.email}`.toLowerCase().includes(query),
      )
  const chosen = loaded.students.filter((s) => selected.has(s._id))
  const moving = chosen.filter((s) => s.currentGroup !== null).length

  const reset = () => {
    setSelected(new Set())
    setSearch('')
    setError(null)
  }
  const close = (next) => {
    if (saving) return
    if (!next) reset()
    onOpenChange(next)
  }
  const toggle = (id, checked) =>
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })

  const assign = async () => {
    setSaving(true)
    setError(null)
    try {
      const { message } = await api.post(`/schedule-templates/${template._id}/students`, {
        studentIds: [...selected],
      })
      toast.success(message)
      reset()
      onOpenChange(false)
      onAssigned()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Assign students</DialogTitle>
          <DialogDescription>
            {template ? `To ${templateTitle(template)}. ` : ''}Students already in another group
            move here, and their schedules are replaced with this group's.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by ID, name or email"
            aria-label="Search students"
            className="pl-9"
          />
        </div>

        <div className="max-h-80 overflow-y-auto border-t border-foreground">
          {loading ? (
            <div className="flex flex-col gap-2 pt-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : students.length === 0 ? (
            <EmptyState
              title={query ? 'No matching students' : 'No students can join this group'}
              description={
                query
                  ? 'Try another ID, name or email.'
                  : `Only active normal students in ${template.major} semester ${template.semester} can join.`
              }
            />
          ) : (
            <ul>
              {students.map((student) => {
                const id = `assign-${student._id}`
                return (
                  <li key={student._id} className="flex items-center gap-3 border-b py-2.5">
                    <Checkbox
                      id={id}
                      checked={student.inThisGroup || selected.has(student._id)}
                      disabled={student.inThisGroup}
                      onCheckedChange={(checked) => toggle(student._id, checked === true)}
                    />
                    <Label htmlFor={id} className="flex flex-1 items-baseline gap-3 font-normal">
                      <span>{student.fullName}</span>
                    </Label>
                    <StudentId studentId={student.studentId} />
                    <span className="text-xs text-muted-foreground">
                      {student.inThisGroup
                        ? 'In this group'
                        : student.currentGroup !== null
                          ? `Group ${student.currentGroup}`
                          : 'No group yet'}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {moving > 0 && (
          <p className="text-sm text-muted-foreground">
            {moving} {moving === 1 ? 'student moves' : 'students move'} from another group.
          </p>
        )}
        <FormError message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={assign} disabled={saving || chosen.length === 0}>
            {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
            {chosen.length
              ? `Assign ${chosen.length} ${chosen.length === 1 ? 'student' : 'students'}`
              : 'Assign students'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
