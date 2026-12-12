import {
  ACADEMIC_STANDING,
  ADVISING_REASONS,
  DAYS,
  EMAIL_DOMAINS,
  MAJORS,
  PREFERENCE_CATEGORIES,
  ROLES,
  SCHEDULE_STATUS,
} from '../../constants/index.js'
import { Preference, StudentSchedule, User, Wallet } from '../../models/index.js'
import { cloneRecords } from './eval-demo.js'

// Owner: Goda. Sprint 3 feature 4 (preference-aware auto-scheduler), in both seed modes.
//
// Nour Saeed: a semester 7 CSEN advising student of Rania Fathy on probation, with a
// draft of four courses and no slots yet, and ranked preferences (Thursday off, no
// 8:15 classes, tutorial group 2). On the slot assignment page "Auto-assign slots"
// builds her week; option 1 keeps Thursday off.

const COURSES = ['CSEN 701', 'CSEN 703', 'CSEN 704', 'DMET 502']

export default async function seedAutoScheduler(base) {
  const term = base.terms.current
  const rania = await User.findOne({ email: `rania.fathy${EMAIL_DOMAINS.STAFF}` })
  const ahmed = await User.findOne({ email: `ahmed.hossam${EMAIL_DOMAINS.STUDENT}` }).lean()
  if (!rania || !ahmed) return
  const { passwordHash } = base.users.normalStudents[0]

  const student = await User.create({
    fullName: 'Nour Saeed',
    email: `nour.saeed${EMAIL_DOMAINS.STUDENT}`,
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    studentId: '58-17206',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: ahmed.gpa,
    completedHours: ahmed.completedHours,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    advisingReasons: [ADVISING_REASONS.PROBATION],
    consecutiveProbationSemesters: ahmed.consecutiveProbationSemesters,
    assignedAdvisor: rania._id,
    advisorHistory: [
      {
        advisor: rania._id,
        assignedAt: new Date('2026-09-14'),
        assignedBy: base.users.coordinator._id,
      },
    ],
  })

  // Ahmed's passed and failed courses, so her GPA, probation and DMET 502's
  // prerequisites all agree with the records (the draft passes the review checks).
  await cloneRecords(ahmed, student)
  await Wallet.create({ student: student._id, balance: 0 })

  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    status: SCHEDULE_STATUS.DRAFT,
    // New courses, not failed or unattended ones, so they count as "other courses"
    // against the allowance (step 2 of the schedule builder), not as mandatory.
    entries: COURSES.map((code) => {
      const { offering } = base.offerings.winter[code]
      return { course: offering.course, offering: offering._id, slots: [], isMandatory: false }
    }),
  })

  await Preference.create({
    student: student._id,
    term: term._id,
    desiredDaysOff: [DAYS.THURSDAY],
    avoidedTimeRanges: [{ startTime: '08:15', endTime: '09:45' }],
    preferredGroups: [2],
    priorities: [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
    ],
    note: 'I work on Thursdays and commute from far, so no early classes please.',
  })
}
