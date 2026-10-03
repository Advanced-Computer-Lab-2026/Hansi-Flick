import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { COURSE_TYPE_LABELS, SEASON_LABELS, FACULTIES } from '@/constants'

export default function CourseDetails({ course, onClose }) {
  return (
    <Dialog open={Boolean(course)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-screen overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{course?.name}</DialogTitle>
          <DialogDescription className="font-mono">{course?.code}</DialogDescription>
        </DialogHeader>
        {course && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <dt className="text-muted-foreground">Faculty</dt>
            <dd>{FACULTIES.MET}</dd>
            <dt className="text-muted-foreground">Course type</dt>
            <dd>{COURSE_TYPE_LABELS[course.courseType]}</dd>
            <dt className="text-muted-foreground">Credit hours</dt>
            <dd>{course.creditHours}</dd>
            <dt className="text-muted-foreground">Lecture / tutorial / lab hours</dt>
            <dd>
              {course.lectureHours} / {course.tutorialHours} / {course.labHours}
            </dd>
            <dt className="text-muted-foreground">Major and recommended semester</dt>
            <dd>
              {course.curriculum.map((item) => (
                <p key={item.major}>
                  {item.major} ·{' '}
                  {item.semester == null ? 'No fixed semester' : `Semester ${item.semester}`}
                </p>
              ))}
            </dd>
            <dt className="text-muted-foreground">Offering seasons</dt>
            <dd>{course.offeringSeasons.map((season) => SEASON_LABELS[season]).join(', ')}</dd>
            <dt className="text-muted-foreground">Prerequisites</dt>
            <dd>
              {course.prerequisites.length
                ? course.prerequisites.map((item) => (
                    <p key={item._id}>
                      <span className="font-mono">{item.code}</span> · {item.name}
                    </p>
                  ))
                : 'None'}
            </dd>
          </dl>
        )}
      </DialogContent>
    </Dialog>
  )
}
