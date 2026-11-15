import bcrypt from 'bcryptjs'
import {
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  DAYS,
  MAJORS,
  PREFERENCE_CATEGORIES,
  ROLES,
  SCHEDULE_STATUS,
} from '../../constants/index.js'
import { Preference, StudentSchedule, Term, User } from '../../models/index.js'

// Owner: Mohy (req 62). Fixtures for creating an open draft schedule, searchable by
// "Req 62". They run in the full seed only (not --eval), like the req 55 and 60
// fixtures, and are additive: each document is created only when missing, so a re-run
// never overwrites later edits. Postman (mohy-requirement-62) relies on these IDs.

export const REQ62_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
export const REQ62_OTHER_ADVISOR_EMAIL = 'omar.khaled@guc.edu.eg'
export const REQ62_COORDINATOR_EMAIL = 'tarek.nabil@guc.edu.eg'

const RANIA = 'rania'
const OMAR = 'omar'

// One entry per case. `schedule` is the current-term schedule to seed, if any.
export const REQ62_STUDENTS = Object.freeze([
  { label: 'with-preferences', studentId: '62-62001', advisor: RANIA, preferences: true },
  { label: 'no-preferences', studentId: '62-62002', advisor: RANIA },
  { label: 'existing-draft', studentId: '62-62003', advisor: RANIA, schedule: 'draft' },
  { label: 'processed', studentId: '62-62004', advisor: RANIA, schedule: 'processed' },
  { label: 'normal', studentId: '62-62005', role: ROLES.NORMAL_STUDENT },
  { label: 'other-advisor', studentId: '62-62006', advisor: OMAR },
  { label: 'no-advisor', studentId: '62-62007' },
  { label: 'deactivated', studentId: '62-62008', advisor: RANIA, inactive: true },
  { label: 'double-click', studentId: '62-62009', advisor: RANIA },
  { label: 'ready-for-review', studentId: '62-62010', advisor: RANIA, schedule: 'review' },
  { label: 'reopened', studentId: '62-62011', advisor: RANIA, schedule: 'reopened' },
])

const titleCase = (label) =>
  label
    .split('-')
    .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
export const req62Email = (label) => `req62.${label}@student.guc.edu.eg`
export const req62Name = (label) => `Req 62 ${titleCase(label)}`

// Five ranked categories, most important first (req 57/58).
export const REQ62_PRIORITIES = Object.freeze([
  PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
  PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
  PREFERENCE_CATEGORIES.PREFERRED_DAYS,
  PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
  PREFERENCE_CATEGORIES.AVOIDED_DAYS,
])

export function studentDoc(spec, { passwordHash, advisors }) {
  const role = spec.role ?? ROLES.ADVISING_STUDENT
  const advising = role === ROLES.ADVISING_STUDENT
  return {
    fullName: req62Name(spec.label),
    email: req62Email(spec.label),
    passwordHash,
    role,
    studentId: spec.studentId,
    accountStatus: spec.inactive ? ACCOUNT_STATUS.INACTIVE : ACCOUNT_STATUS.ACTIVE,
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 2.4,
    ...(advising
      ? {
          advisingReasons: [ADVISING_REASONS.UNATTENDED_COURSES],
          ...(spec.advisor ? { assignedAdvisor: advisors[spec.advisor]._id } : {}),
        }
      : { studyGroup: 1 }),
  }
}

export function scheduleDoc(kind, { student, term, advisor, coordinator }) {
  const base = {
    student: student._id,
    term: term._id,
    entries: [],
    createdBy: advisor._id,
  }
  const at = (day) => new Date(`2026-10-${String(day).padStart(2, '0')}T10:00:00Z`)
  switch (kind) {
    case 'draft':
      return { ...base, status: SCHEDULE_STATUS.DRAFT }
    case 'review':
      return {
        ...base,
        status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
        readyForReviewAt: at(5),
        readyForReviewBy: advisor._id,
      }
    case 'processed':
      return {
        ...base,
        status: SCHEDULE_STATUS.PROCESSED,
        readyForReviewAt: at(5),
        readyForReviewBy: advisor._id,
        processedAt: at(8),
        processedBy: advisor._id,
      }
    case 'reopened':
      return {
        ...base,
        status: SCHEDULE_STATUS.DRAFT,
        version: 2,
        readyForReviewAt: at(5),
        readyForReviewBy: advisor._id,
        processedAt: at(8),
        processedBy: advisor._id,
        reopenedAt: at(12),
        reopenedBy: coordinator._id,
        reopenReason: 'Req 62 fixture: reopened to change a lab group.',
      }
    default:
      throw new Error(`Unknown Req 62 schedule fixture: ${kind}`)
  }
}

export function preferenceDoc({ student, term }) {
  return {
    student: student._id,
    term: term._id,
    preferredDays: [DAYS.SUNDAY, DAYS.TUESDAY],
    avoidedDays: [DAYS.SATURDAY],
    desiredDaysOff: [DAYS.THURSDAY],
    preferredTimeRanges: [{ startTime: '08:15', endTime: '13:15' }],
    avoidedTimeRanges: [{ day: DAYS.WEDNESDAY, startTime: '15:45', endTime: '17:15' }],
    preferredGroups: [2, 4],
    priorities: [...REQ62_PRIORITIES],
    note: 'Req 62 fixture: mornings preferred, Thursday off if possible.',
  }
}

async function findStaff(email, role) {
  const user = await User.findOne({ email, role })
  if (!user) throw new Error(`Req 62 seed requires the ${role} ${email}`)
  return user
}

export default async function seedDraftScheduleFixtures() {
  const term = await Term.findCurrent()
  if (!term) throw new Error('Req 62 seed requires an academic term')
  const advisors = {
    [RANIA]: await findStaff(REQ62_ADVISOR_EMAIL, ROLES.ADVISOR),
    [OMAR]: await findStaff(REQ62_OTHER_ADVISOR_EMAIL, ROLES.ADVISOR),
  }
  const coordinator = await findStaff(REQ62_COORDINATOR_EMAIL, ROLES.COORDINATOR)
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of REQ62_STUDENTS) {
    const email = req62Email(spec.label)
    let student = await User.findOne({ email })
    if (!student) student = await User.create(studentDoc(spec, { passwordHash, advisors }))
    if (student.studentId !== spec.studentId) {
      throw new Error(`Req 62 fixture email is already used by another account: ${email}`)
    }

    if (
      spec.schedule &&
      !(await StudentSchedule.exists({ student: student._id, term: term._id }))
    ) {
      await StudentSchedule.create(
        scheduleDoc(spec.schedule, { student, term, advisor: advisors[RANIA], coordinator }),
      )
    }
    if (spec.preferences && !(await Preference.exists({ student: student._id, term: term._id }))) {
      await Preference.create(preferenceDoc({ student, term }))
    }
  }
  return true
}
