import { useState } from 'react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'
import { formatGpa, gradeLabel } from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). "Suggest a plan" inside the recovery plan form: up to three
// plans that get the student off probation with the lowest passing grades, within the
// next-term allowance (the What-if suggestions service). "Use this plan" hands the
// form its course entries ({ course, isRetake, targetGrade }); the Advisor can still change them before saving.

const GOAL = 'offProbation'

const KIND_BADGES = Object.freeze({
  retake: { label: 'Retake', tone: 'warning' },
  current: { label: 'Current', tone: 'neutral' },
  add: { label: 'Added', tone: 'info' },
})

// A suggestion → the form's course entries.
const suggestionToCourses = (suggestion) =>
  suggestion.courses.map((course) => ({
    course: course._id,
    isRetake: course.kind === 'retake',
    targetGrade: course.grade,
  }))

function SuggestionCard({ index, suggestion, onUse }) {
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h4 className="font-display text-sm font-semibold">Plan {index + 1}</h4>
          <p className="text-sm text-muted-foreground">
            {suggestion.totalHours} credit hours · projected GPA{' '}
            <span className="font-mono">{formatGpa(suggestion.projected.gpa)}</span>
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onUse(suggestion)}>
          Use this plan
        </Button>
      </div>
      <ul className="space-y-1 text-sm">
        {suggestion.courses.map((course) => (
          <li key={course._id} className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{course.code}</span>
            <StatusBadge {...KIND_BADGES[course.kind]} />
            <span>at least {gradeLabel(course.grade)}</span>
            <span className="text-muted-foreground">· {course.creditHours} credit hours</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// `season` limits the plans to courses taught in the plan's term.
export default function RecoverySuggestions({ studentId, season, onUse }) {
  const [loading, setLoading] = useState(false)
  const [response, setResponse] = useState(null)

  const suggest = () => {
    setLoading(true)
    api
      .post(`/students/${studentId}/what-if/suggestions`, {
        goal: GOAL,
        ...(season ? { season } : {}),
      })
      .then(({ data }) => {
        setResponse(data)
        if (!data.suggestions.length) toast.error('No plan gets this student off probation')
      })
      .catch((error) => toast.error(getErrorMessage(error, 'Could not suggest a plan')))
      .finally(() => setLoading(false))
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="font-display text-sm font-semibold">Not sure where to start?</h3>
          <p className="text-sm text-muted-foreground">
            Get up to three plans that take the student off probation with the lowest passing
            grades.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={suggest} disabled={loading}>
          {response ? 'Suggest again' : 'Suggest a plan'}
        </Button>
      </div>
      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : response?.blockedBy ? (
        <EmptyState title="No plan reaches this" description={response.blockedBy.message} />
      ) : response ? (
        <div className="space-y-2">
          {response.alreadyReached && (
            <p className="text-sm text-muted-foreground">
              The student would already be off probation with no changes. These plans keep it that
              way.
            </p>
          )}
          {response.suggestions.map((suggestion, index) => (
            <SuggestionCard
              key={suggestion.courses.map((course) => course._id).join('-') || 'none'}
              index={index}
              suggestion={suggestion}
              onUse={(chosen) => {
                onUse(suggestionToCourses(chosen))
                setResponse(null)
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
