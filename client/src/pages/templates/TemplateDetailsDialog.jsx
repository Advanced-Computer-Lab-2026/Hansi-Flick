import StudentId from '@/components/StudentId'
import { Pencil, UserPlus, Users } from 'lucide-react'
import EmptyState from '@/components/EmptyState'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import WeekCalendar from '@/components/WeekCalendar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { PUBLICATION_STATUS, SEASON_LABELS } from '@/constants'
import { templateCalendarSlots, templateTitle } from './template-helpers'

// One template: its week, its numbers and the students in its group, with the
// edit (req 29) and assign (req 30) actions. `details` is { template, students }.
export default function TemplateDetailsDialog({ open, onOpenChange, details, onEdit, onAssign }) {
  const template = details?.template
  const students = details?.students ?? []
  const isPublished = template?.status === PUBLICATION_STATUS.PUBLISHED

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-4xl">
        {!template ? (
          <div className="flex flex-col gap-4" aria-busy="true">
            <DialogTitle className="sr-only">Loading template</DialogTitle>
            <DialogDescription className="sr-only">Loading the template details</DialogDescription>
            <Skeleton className="h-9 w-72" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <DialogHeader className="gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <DialogTitle className="text-2xl">{templateTitle(template)}</DialogTitle>
                <StatusBadge status={template.status} />
              </div>
              <DialogDescription>
                {SEASON_LABELS[template.term.season]} {template.term.academicYear}
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="outline" onClick={onEdit}>
                <Pencil data-icon="inline-start" aria-hidden="true" />
                Edit template
              </Button>
              <Button onClick={onAssign} disabled={!isPublished}>
                <UserPlus data-icon="inline-start" aria-hidden="true" />
                Assign students
              </Button>
              {!isPublished && (
                <span className="text-sm text-muted-foreground">
                  Publish this template to assign students to its group.
                </span>
              )}
            </div>

            <StatGroup>
              <StatCard label="Courses" value={template.entries.length} />
              <StatCard
                label="Credit hours"
                value={template.entries.reduce((sum, entry) => sum + entry.course.creditHours, 0)}
              />
              <StatCard label="Students" value={students.length} />
            </StatGroup>

            <section className="flex flex-col gap-3">
              <h3 className="text-lg font-semibold">Week</h3>
              {template.entries.length ? (
                <WeekCalendar
                  slots={templateCalendarSlots(template)}
                  caption={`${templateTitle(template)} weekly schedule`}
                />
              ) : (
                <p className="text-sm text-muted-foreground">No courses yet.</p>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <h3 className="text-lg font-semibold">Students in this group</h3>
              {students.length ? (
                <table className="w-full border-t border-foreground text-sm">
                  <thead>
                    <tr className="border-b">
                      <th
                        scope="col"
                        className="py-2.5 pr-4 text-left text-xs font-normal text-muted-foreground"
                      >
                        Student ID
                      </th>
                      <th
                        scope="col"
                        className="py-2.5 pr-4 text-left text-xs font-normal text-muted-foreground"
                      >
                        Name
                      </th>
                      <th
                        scope="col"
                        className="py-2.5 text-left text-xs font-normal text-muted-foreground"
                      >
                        Email
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((student) => (
                      <tr key={student._id} className="border-b">
                        <td className="py-3 pr-4 font-mono">
                          <StudentId studentId={student.studentId} />
                        </td>
                        <td className="py-3 pr-4">{student.fullName}</td>
                        <td className="py-3 text-muted-foreground">{student.email}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="rounded-xl border">
                  <EmptyState
                    icon={Users}
                    title="No students in this group yet"
                    description={
                      isPublished
                        ? 'Assign normal students to give them this weekly schedule.'
                        : 'Publish the template first, then assign students.'
                    }
                  />
                </div>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
