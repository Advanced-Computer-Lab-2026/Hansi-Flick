import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '@/lib/api'
import StatusBadge from '@/components/StatusBadge'

const roleLabels = {
  normalStudent: 'Normal Student',
  advisingStudent: 'Advising Student',
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  administrator: 'Administrator',
}

const studentTypeLabels = {
  normal: 'Normal',
  advising: 'Advising',
}

const majorLabels = {
  CSEN: 'Computer Science and Engineering',
  DMET: 'Digital Media Engineering and Technology',
  undeclared: 'Undeclared',
}

const academicStandingLabels = {
  good: 'Good Standing',
  probation: 'Probation',
}

function ProfileField({ label, value }) {
  return (
    <div className="flex flex-col">
      <p className="text-sm text-gray-500">{label}</p>
      <div className="font-medium text-gray-900">{value ?? '—'}</div>
    </div>
  )
}

export default function ProfilePage() {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function loadProfile() {
      try {
        setLoading(true)
        setError('')

        const response = await api.get('/profile')
        setProfile(response.data)
      } catch (err) {
        setError(getErrorMessage(err, 'Unable to load your profile.'))
      } finally {
        setLoading(false)
      }
    }

    loadProfile()
  }, [])

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="mt-4 text-gray-500">Loading your profile...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="mt-4 text-red-600">{error}</p>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="mt-4 text-gray-500">No profile information found.</p>
      </div>
    )
  }

  const isStudent =
    profile.role === 'normalStudent' ||
    profile.role === 'advisingStudent'

  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold">Profile</h1>

      <div className="mt-6 rounded-lg border bg-white p-6">
        <h2 className="text-lg font-semibold">Personal Information</h2>

        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <ProfileField label="Full Name" value={profile.fullName} />

          <ProfileField label="GUC Email" value={profile.email} />

          <ProfileField
            label="Role"
            value={roleLabels[profile.role] ?? profile.role}
          />
        </div>
      </div>

      {isStudent && (
        <div className="mt-6 rounded-lg border bg-white p-6">
          <h2 className="text-lg font-semibold">Academic Information</h2>

          <div className="mt-4 grid gap-6 sm:grid-cols-2">
            <ProfileField label="Student ID" value={profile.studentId} />

            <ProfileField
              label="Student Type"
              value={
                studentTypeLabels[profile.studentType] ??
                profile.studentType
              }
            />

            <ProfileField
              label="Major"
              value={majorLabels[profile.major] ?? profile.major}
            />

            <ProfileField
              label="Current Semester"
              value={profile.currentSemester}
            />

            <ProfileField
              label="Academic Standing"
              value={
                academicStandingLabels[profile.academicStanding] ??
                profile.academicStanding
              }
            />

            <div className="flex flex-col">
              <p className="text-sm text-gray-500">Schedule Status</p>
              <div className="mt-1 flex items-center gap-2">
                <StatusBadge status={profile.workflowStatus?.status} />
                {profile.workflowStatus?.blockingStep && (
                  <span className="text-xs text-gray-500">
                    Blocking: {profile.workflowStatus.blockingStep}
                  </span>
                )}
              </div>
            </div>

            {profile.role === 'advisingStudent' && (
              <ProfileField
                label="Assigned Advisor"
                value={
                  profile.assignedAdvisor
                    ? `${profile.assignedAdvisor.fullName} (${profile.assignedAdvisor.email})`
                    : '—'
                }
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}