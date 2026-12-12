import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  DAYS,
  MAJORS,
  MEETING_FREQUENCIES,
  PREFERENCE_CATEGORIES,
  PUBLICATION_STATUS,
  RECORD_SEASONS,
  ROLES,
  SLOT_TYPES,
  TIME_SLOTS,
  suggestedMeetingCount,
} from '../../constants/index.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  Preference,
  Term,
  User,
} from '../../models/index.js'
import { HOURS_FIELD, createOffering, setPublication } from '../../services/offerings.service.js'

// Owner: Layal. Everyday test data for the schedule builder, mandatory courses,
// preferences and recovery plans: four of Rania's advising students with no draft
// yet, with failed or unattended courses, and published Spring 2026/2027 offerings
// so the next semester has courses to pick. Full seed only (not --eval). Additive:
// anything that already exists is left alone.

const ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
const { PASSED, FAILED, UNATTENDED, CURRENT } = COURSE_RECORD_STATUS

// Spring courses: semester 6 (the test students' next semester) and the Spring
// courses they failed or missed.
const SPRING_COURSES = [
  'CSEN 601',
  'CSEN 602',
  'CSEN 603',
  'CSEN 604',
  'DMET 602',
  'MNGT 601',
  'CSIS 402',
  'CSEN 401',
  'CSEN 403',
  'ELCT 401',
]

const days = Object.values(DAYS)
const INSTRUCTORS = [
  'Dr. Salma Kamel',
  'Dr. Hesham Fathi',
  'Dr. Mai Ragab',
  'Dr. Karim Lotfy',
  'Dr. Noha Samir',
  'Dr. Amr Wahba',
  'Dr. Dalia Ezz',
  'Dr. Sherif Nabil',
]

// Who, and which of their past courses went wrong. Everything before their semester
// is passed otherwise; their semester's courses are this Winter's current courses.
// In Spring they move on one semester (semester 5 → 6), so Spring offers that
// semester's courses plus their failed Spring courses. `preferences` lists the terms
// they submitted preferences for.
export const TEST_STUDENTS = Object.freeze([
  {
    fullName: 'Nadine Farouk',
    email: 'nadine.farouk@student.guc.edu.eg',
    studentId: '72-72001',
    semester: 5,
    gpa: 2.6,
    reasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    problems: { 'CSEN 301': FAILED, 'MATH 301': FAILED, 'CSIS 402': FAILED },
    preferences: ['current', 'next'],
  },
  {
    fullName: 'Seif Ashraf',
    email: 'seif.ashraf@student.guc.edu.eg',
    studentId: '72-72002',
    semester: 5,
    gpa: 3.8,
    reasons: [ADVISING_REASONS.PROBATION, ADVISING_REASONS.UNATTENDED_COURSES],
    problems: { 'CSEN 403': FAILED, 'ELCT 401': UNATTENDED },
    preferences: ['current'],
  },
  {
    fullName: 'Yara Adel',
    email: 'yara.adel@student.guc.edu.eg',
    studentId: '72-72003',
    semester: 5,
    gpa: 2.3,
    reasons: [ADVISING_REASONS.UNATTENDED_COURSES],
    problems: { 'RPW 401': UNATTENDED },
    preferences: [],
  },
  {
    // Semester 8 in Spring has no courses in the catalogue, so Ziad's Spring is
    // his failed and unattended courses (a recovery-plan case).
    fullName: 'Ziad Hany',
    email: 'ziad.hany@student.guc.edu.eg',
    studentId: '72-72004',
    semester: 7,
    gpa: 3.75,
    reasons: [ADVISING_REASONS.PROBATION, ADVISING_REASONS.UNATTENDED_COURSES],
    problems: { 'CSEN 603': UNATTENDED, 'CSEN 604': FAILED },
    preferences: ['next'],
  },
])

// Each student's preferences differ, so the builder shows different cards.
const PREFERENCES = {
  'nadine.farouk@student.guc.edu.eg': {
    preferredDays: [DAYS.SUNDAY, DAYS.MONDAY, DAYS.TUESDAY],
    desiredDaysOff: [DAYS.THURSDAY],
    avoidedTimeRanges: [{ startTime: '15:45', endTime: '17:15' }],
    preferredGroups: [1],
    priorities: [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_DAYS,
    ],
    note: 'I work part-time on Thursdays, so a day off then would really help.',
  },
  'seif.ashraf@student.guc.edu.eg': {
    avoidedDays: [DAYS.SATURDAY],
    preferredTimeRanges: [{ startTime: '10:00', endTime: '15:15' }],
    priorities: [PREFERENCE_CATEGORIES.AVOIDED_DAYS],
    note: '',
  },
  'ziad.hany@student.guc.edu.eg': {
    desiredDaysOff: [DAYS.SATURDAY, DAYS.WEDNESDAY],
    priorities: [],
    note: 'Any schedule is fine as long as I can retake my failed courses.',
  },
}

// The term `k` terms before the current Winter: 1 → Spring of last year, 2 → last Winter.
function pastTerm(current, k) {
  const start = Number(current.academicYear.slice(0, 4))
  const yearStart = start - Math.ceil(k / 2)
  return {
    academicYear: `${yearStart}/${yearStart + 1}`,
    season: k % 2 ? RECORD_SEASONS.SPRING : RECORD_SEASONS.WINTER,
  }
}

async function seedSpringOfferings(next) {
  const courses = await Course.find({ code: { $in: SPRING_COURSES } })
  for (const [index, course] of courses.entries()) {
    if (!course.offeringSeasons.includes(next.season)) continue
    if (await CourseOffering.exists({ course: course._id, term: next._id })) continue
    // One lecture group and two tutorial/lab groups, each meeting on its own day,
    // in rooms only this course uses (so room checks never clash).
    let slot = 0
    const meetingsFor = (hours, room) =>
      Array.from({ length: suggestedMeetingCount(hours) }, () => {
        const time = TIME_SLOTS[(index + slot) % TIME_SLOTS.length]
        const day = days[(index + slot++) % days.length]
        return {
          day,
          startTime: time.startTime,
          endTime: time.endTime,
          room,
          frequency: MEETING_FREQUENCIES.WEEKLY,
        }
      })
    const groups = []
    for (const [slotType, field] of Object.entries(HOURS_FIELD)) {
      if (!(course[field] > 0)) continue
      const lecture = slotType === SLOT_TYPES.LECTURE
      for (const groupNumber of lecture ? [1] : [1, 2]) {
        groups.push({
          slotType,
          groupNumber,
          ...(lecture ? {} : { lectureGroup: 1 }),
          maxCapacity: lecture ? 250 : 25,
          meetings: meetingsFor(
            course[field],
            `D${index + 1}.${slotType[0].toUpperCase()}0${groupNumber}`,
          ),
        })
      }
    }
    const offering = await createOffering({
      course: String(course._id),
      term: String(next._id),
      instructors: [INSTRUCTORS[index % INSTRUCTORS.length]],
      groups,
    })
    await setPublication(String(offering._id), { publicationStatus: PUBLICATION_STATUS.PUBLISHED })
  }
}

async function seedStudent(spec, { advisor, current, next, curriculum, passwordHash }) {
  if (await User.exists({ email: spec.email })) return
  const owed = curriculum.filter((course) => {
    const placement = course.curriculum.find((item) => item.major === MAJORS.CSEN)
    return placement?.semester && placement.semester <= spec.semester
  })
  const hours = new Map(owed.map((course) => [String(course._id), course.creditHours]))
  const records = owed.map((course, i) => {
    const semester = course.curriculum.find((item) => item.major === MAJORS.CSEN).semester
    // This semester's courses are being taken now (only Winter courses run now).
    if (semester === spec.semester)
      return { course: course._id, ...pastTerm(current, 0), status: CURRENT, grade: null }
    const status = spec.problems[course.code] ?? PASSED
    return {
      course: course._id,
      ...pastTerm(current, spec.semester - semester),
      status,
      grade: status === PASSED ? [1.7, 2.0, 2.3, 2.7, 3.0][i % 5] : status === FAILED ? 5.0 : null,
    }
  })
  const completedHours = records
    .filter((record) => record.status === PASSED)
    .reduce((sum, record) => sum + hours.get(String(record.course)), 0)
  const student = await User.create({
    fullName: spec.fullName,
    email: spec.email,
    studentId: spec.studentId,
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    major: MAJORS.CSEN,
    currentSemester: spec.semester,
    gpa: spec.gpa,
    academicStanding: spec.gpa >= 3.7 ? ACADEMIC_STANDING.PROBATION : ACADEMIC_STANDING.GOOD,
    completedHours,
    advisingReasons: spec.reasons,
    assignedAdvisor: advisor._id,
  })
  await AcademicRecord.create(records.map((record) => ({ ...record, student: student._id })))
  const terms = { current, next }
  for (const key of spec.preferences) {
    if (!terms[key]) continue
    await Preference.create({
      student: student._id,
      term: terms[key]._id,
      ...PREFERENCES[spec.email],
    })
  }
}

export default async function seedTestStudents(base) {
  const current = base?.terms.current ?? (await Term.findCurrent())
  const next = await Term.findOne({ termStart: { $gt: current.termEnd } }).sort({ termStart: 1 })
  const advisor = await User.findOne({ email: ADVISOR_EMAIL, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`Layal's test students need the Advisor ${ADVISOR_EMAIL}`)
  if (next) await seedSpringOfferings(next)
  const curriculum = await Course.find({
    'curriculum.major': MAJORS.CSEN,
    courseType: { $ne: COURSE_TYPES.ELECTIVE },
  })
  const passwordHash = await bcrypt.hash('Password123', 10)
  for (const spec of TEST_STUDENTS) {
    await seedStudent(spec, { advisor, current, next, curriculum, passwordHash })
  }
}
