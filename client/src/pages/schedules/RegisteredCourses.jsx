import { useState } from 'react'
import { Button } from '@/components/ui/button'
import CourseDetailsDialog from './CourseDetailsDialog'

// Registered courses with each course's credit hours and the total (req 32).
// Selecting a course opens its lecture, tutorial and lab details (req 33).
export default function RegisteredCourses({ schedule }) {
  const [selected, setSelected] = useState(null)

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Registered courses</h2>
      <table className="w-full border-t border-foreground text-sm">
        <thead>
          <tr className="border-b">
            <th
              scope="col"
              className="py-2.5 pr-4 text-left text-xs font-normal text-muted-foreground"
            >
              Code
            </th>
            <th
              scope="col"
              className="py-2.5 pr-4 text-left text-xs font-normal text-muted-foreground"
            >
              Course
            </th>
            <th scope="col" className="py-2.5 text-right text-xs font-normal text-muted-foreground">
              Credit hours
            </th>
          </tr>
        </thead>
        <tbody>
          {schedule.entries.map((entry) => (
            <tr key={entry.course._id} className="border-b">
              <td className="py-3 pr-4 font-mono">{entry.course.code}</td>
              <td className="py-3 pr-4">
                <Button
                  variant="link"
                  className="h-auto p-0 text-left whitespace-normal text-foreground underline decoration-border underline-offset-4"
                  onClick={() => setSelected(entry)}
                >
                  {entry.course.name}
                </Button>
              </td>
              <td className="py-3 text-right font-mono">{entry.course.creditHours}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2} className="py-3 pr-4 text-left font-medium">
              Total
            </th>
            <td className="py-3 text-right font-mono font-medium">{schedule.totalCreditHours}</td>
          </tr>
        </tfoot>
      </table>
      <p className="text-xs text-muted-foreground">
        Select a course to see its lecture, tutorial and lab details.
      </p>
      <CourseDetailsDialog entry={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </section>
  )
}
