import { useEffect, useState } from 'react'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ACADEMIC_STANDING_LABELS,
  MAJOR_LABELS,
  ROLE_LABELS,
  ROLES,
  STUDENT_ROLES,
  STUDENT_TYPE_LABELS,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Nour (req 4). Every user sees their own name, GUC email and role;
// students also see their academic details, schedule status and advisor.
function ProfileField({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children ?? '—'}</dd>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <dl className="grid gap-6 sm:grid-cols-2">{children}</dl>
    </section>
  )
}

export default function ProfilePage() {
  const { user } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get('/profile')
      .then(({ data }) => setProfile(data))
      .catch((err) => setError(getErrorMessage(err, 'Unable to load your profile.')))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <>
        <PageHeader title="Profile" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </>
    )
  }

  if (error || !profile) {
    return (
      <>
        <PageHeader title="Profile" />
        <EmptyState
          title="Your profile could not be loaded"
          description={error || 'No profile information found.'}
        />
      </>
    )
  }

  const isStudent = STUDENT_ROLES.includes(profile.role)
  // Req 12: a removed advisor keeps their login but not the advisor role's work.
  const removedAdvisor = profile.role === ROLES.ADVISOR && user?.inAdvisingSystem === false

  return (
    <>
      <PageHeader title="Profile" />

      <Section title="Personal information">
        <ProfileField label="Full name">{profile.fullName}</ProfileField>
        <ProfileField label="GUC email">
          <span className="font-mono text-sm">{profile.email}</span>
        </ProfileField>
        <ProfileField label="Role">
          {ROLE_LABELS[profile.role] ?? profile.role}
          {removedAdvisor && (
            <span className="block text-sm font-normal text-muted-foreground">
              Removed from the advising system
            </span>
          )}
        </ProfileField>
      </Section>

      {isStudent && (
        <Section title="Academic information">
          <ProfileField label="Student ID">
            <span className="font-mono">{profile.studentId}</span>
          </ProfileField>
          <ProfileField label="Student type">
            {STUDENT_TYPE_LABELS[profile.studentType] ?? profile.studentType}
          </ProfileField>
          <ProfileField label="Major">{MAJOR_LABELS[profile.major] ?? profile.major}</ProfileField>
          <ProfileField label="Current semester">{profile.currentSemester}</ProfileField>
          <ProfileField label="Academic standing">
            {ACADEMIC_STANDING_LABELS[profile.academicStanding] ?? profile.academicStanding}
          </ProfileField>
          <ProfileField label="Schedule status">
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge status={profile.workflowStatus?.status} />
              {profile.workflowStatus?.blockingStep && (
                <span className="text-sm font-normal text-muted-foreground">
                  Waiting on: {profile.workflowStatus.blockingStep}
                </span>
              )}
            </span>
          </ProfileField>
          {profile.role === ROLES.ADVISING_STUDENT && (
            <ProfileField label="Assigned advisor">
              {profile.assignedAdvisor ? (
                <>
                  {profile.assignedAdvisor.fullName}
                  <span className="block font-mono text-sm font-normal text-muted-foreground">
                    {profile.assignedAdvisor.email}
                  </span>
                </>
              ) : (
                'Not assigned yet'
              )}
            </ProfileField>
          )}
        </Section>
      )}
    </>
  )
}
