import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  MAJORS,
  RECORD_SEASONS,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
  REFERENCE_PREFIXES,
  ROLES,
} from '../../constants/index.js'
import { AcademicRecord, Course, RecoveryPlan, Term, User } from '../../models/index.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Mohy (MS3 Recovery). Fixture students, searchable by "MS3 Recovery", for the
// recovery-plan pages and Postman collection. Full seed (mohy.js) and evaluation seed (goda.js). Additive:
// each student, record and plan is created only when missing.
//
// Every probation fixture: semester 6, GPA 3.90 over 80 hours (allowance 23),
// CSEN 501 failed (6h), CSEN 604 and DMET 602 in progress (4h each).
//   Best grade everywhere → 3.32; target B in all three → 3.52.
//   Mid-term 40% (F) in CSEN 604 → 3.66 (off track vs 3.60); 90% (A) → 3.48 (on track).
//
// Postman (no plan; the collection creates, accepts, grades and completes one):
//   95-95001 probation, Rania.  95-95002 GPA 2.50, not on probation → 409.
// Coordinator dashboard, one per case (current term, target 3.60):
//   96-96001 no plan · 96-96002 draft · 96-96003 active on track (90%) ·
//   96-96004 active off track (40%, Omar Khaled's student) · 96-96005 completed ·
//   96-96006 cancelled.

export const RECOVERY_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
export const RECOVERY_OTHER_ADVISOR_EMAIL = 'omar.khaled@guc.edu.eg'
const { CURRENT, FAILED } = COURSE_RECORD_STATUS
const { DRAFT, ACTIVE, COMPLETED, CANCELLED } = RECOVERY_PLAN_STATUS
const { NOT_STARTED, ON_TRACK, OFF_TRACK } = RECOVERY_PLAN_PROGRESS

const PROBATION_RECORDS = Object.freeze([
  ['CSEN 501', FAILED, '2025/2026', RECORD_SEASONS.WINTER, 5.0],
  ['CSEN 604', CURRENT, '2026/2027', RECORD_SEASONS.WINTER, null],
  ['DMET 602', CURRENT, '2026/2027', RECORD_SEASONS.WINTER, null],
])
const probation = {
  gpa: 3.9,
  standing: ACADEMIC_STANDING.PROBATION,
  reasons: [ADVISING_REASONS.PROBATION],
  records: PROBATION_RECORDS,
}

// plan: final status, progress, the CSEN 604 mid-term percentage and the projection.
export const RECOVERY_FIXTURES = Object.freeze([
  {
    fullName: 'MS3 Recovery Probation',
    email: 'ms3.recovery@student.guc.edu.eg',
    studentId: '95-95001',
    ...probation,
  },
  {
    fullName: 'MS3 Recovery Good Standing',
    email: 'ms3.recovery.good@student.guc.edu.eg',
    studentId: '95-95002',
    gpa: 2.5,
    standing: ACADEMIC_STANDING.GOOD,
    reasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    records: [],
  },
  {
    fullName: 'MS3 Recovery No Plan',
    email: 'ms3.recovery.none@student.guc.edu.eg',
    studentId: '96-96001',
    ...probation,
  },
  {
    fullName: 'MS3 Recovery Draft',
    email: 'ms3.recovery.draft@student.guc.edu.eg',
    studentId: '96-96002',
    ...probation,
    plan: { status: DRAFT, progress: NOT_STARTED, percentage: null, projectedGpa: 3.52 },
  },
  {
    fullName: 'MS3 Recovery On Track',
    email: 'ms3.recovery.on-track@student.guc.edu.eg',
    studentId: '96-96003',
    ...probation,
    plan: { status: ACTIVE, progress: ON_TRACK, percentage: 90, projectedGpa: 3.48 },
  },
  {
    fullName: 'MS3 Recovery Off Track',
    email: 'ms3.recovery.off-track@student.guc.edu.eg',
    studentId: '96-96004',
    ...probation,
    advisorEmail: RECOVERY_OTHER_ADVISOR_EMAIL,
    plan: { status: ACTIVE, progress: OFF_TRACK, percentage: 40, projectedGpa: 3.66 },
  },
  {
    fullName: 'MS3 Recovery Completed',
    email: 'ms3.recovery.completed@student.guc.edu.eg',
    studentId: '96-96005',
    ...probation,
    plan: { status: COMPLETED, progress: ON_TRACK, percentage: 90, projectedGpa: 3.48 },
  },
  {
    fullName: 'MS3 Recovery Cancelled',
    email: 'ms3.recovery.cancelled@student.guc.edu.eg',
    studentId: '96-96006',
    ...probation,
    plan: { status: CANCELLED, progress: NOT_STARTED, percentage: null, projectedGpa: 3.52 },
  },
])

// The same conversion as MIDTERM_PERCENT_SCALE for the two marks used here.
const MIDTERM_GRADE = Object.freeze({ 90: 1.0, 40: 5.0 })

export default async function seedRecoveryFixtures() {
  const advisors = {}
  for (const email of [RECOVERY_ADVISOR_EMAIL, RECOVERY_OTHER_ADVISOR_EMAIL]) {
    advisors[email] = await User.findOne({ email, role: ROLES.ADVISOR })
    if (!advisors[email]) throw new Error(`MS3 Recovery seed requires the Advisor ${email}`)
  }
  const term = await Term.findCurrent()
  if (!term) throw new Error('MS3 Recovery seed requires an academic term')
  const codes = PROBATION_RECORDS.map(([code]) => code)
  const courses = Object.fromEntries(
    (await Course.find({ code: { $in: codes } }).select('code')).map((c) => [c.code, c]),
  )
  for (const code of codes) {
    if (!courses[code]) throw new Error(`MS3 Recovery seed requires the course ${code}`)
  }
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of RECOVERY_FIXTURES) {
    const advisor = advisors[spec.advisorEmail ?? RECOVERY_ADVISOR_EMAIL]
    let student = await User.findOne({ email: spec.email })
    if (!student) {
      student = await User.create({
        fullName: spec.fullName,
        email: spec.email,
        passwordHash,
        role: ROLES.ADVISING_STUDENT,
        studentId: spec.studentId,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        major: MAJORS.CSEN,
        currentSemester: 6,
        gpa: spec.gpa,
        completedHours: 80,
        academicStanding: spec.standing,
        advisingReasons: spec.reasons,
        assignedAdvisor: advisor._id,
      })
    }
    if (student.studentId !== spec.studentId) {
      throw new Error(
        `MS3 Recovery fixture email is already used by another account: ${spec.email}`,
      )
    }
    if (!(await AcademicRecord.exists({ student: student._id }))) {
      for (const [code, status, academicYear, season, grade] of spec.records) {
        await AcademicRecord.create({
          student: student._id,
          course: courses[code]._id,
          academicYear,
          season,
          status,
          grade,
        })
      }
    }
    if (spec.plan) await seedPlan({ spec, student, advisor, term, courses })
  }
  return true
}

// A plan walked through its real status changes (draft → active → completed, or
// draft → cancelled), so its history looks like one made in the app.
async function seedPlan({ spec, student, advisor, term, courses }) {
  if (await RecoveryPlan.exists({ student: student._id, term: term._id })) return
  const { status, progress, percentage, projectedGpa } = spec.plan
  const graded = percentage != null
  const plan = new RecoveryPlan({
    reference: await nextReference(REFERENCE_PREFIXES.RECOVERY_PLAN),
    student: student._id,
    advisor: advisor._id,
    term: term._id,
    targetGpa: 3.6,
    maxCreditHours: 20,
    note: `MS3 Recovery fixture: ${status}`,
    courses: [
      { course: courses['CSEN 501']._id, isRetake: true, targetGrade: 2.0 },
      {
        course: courses['CSEN 604']._id,
        targetGrade: 2.0,
        midtermGrade: graded ? MIDTERM_GRADE[percentage] : null,
        midtermPercentage: percentage,
      },
      { course: courses['DMET 602']._id, targetGrade: 2.0 },
    ],
    progress,
    projectedGpa,
    lastCheckedAt: graded ? new Date() : undefined,
  })
  plan.changeStatus(DRAFT, advisor, plan.note)
  if ([ACTIVE, COMPLETED].includes(status)) plan.changeStatus(ACTIVE, student)
  if (status === COMPLETED) plan.changeStatus(COMPLETED, advisor)
  if (status === CANCELLED) {
    plan.cancelReason = 'MS3 Recovery fixture: student withdrew from the plan'
    plan.changeStatus(CANCELLED, advisor, plan.cancelReason)
  }
  await plan.save()
}
