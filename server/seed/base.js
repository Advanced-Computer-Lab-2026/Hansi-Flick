import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  DAYS,
  DEFAULT_ELECTIVE_GROUPS,
  EXTRA_HOURS_DECISION,
  EMAIL_DOMAINS,
  GRADE_SCALE,
  MAJORS,
  MANDATORY_REMOVAL_REASONS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  NOTIFICATION_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  PREFERENCE_CATEGORIES,
  PUBLICATION_STATUS,
  RECORD_SEASONS,
  REFERENCE_PREFIXES,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_ACTIVITY_ACTIONS,
  SCHEDULE_STATUS,
  SEASONS,
  SEASON_LABELS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
  SWAP_REQUEST_STATUS,
  TIME_SLOTS,
  TRANSACTION_TYPES,
  getCreditAllowance,
} from '../constants/index.js'
import {
  AcademicRecord,
  Counter,
  Course,
  CourseOffering,
  ElectivePreference,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Notification,
  Payment,
  Preference,
  ScheduleActivity,
  ScheduleTemplate,
  Slot,
  SlotChangeRequest,
  StudentSchedule,
  SwapRequest,
  Term,
  User,
  Wallet,
  WalletTransaction,
} from '../models/index.js'
import { CURRICULUM, ELECTIVES } from './data/curriculum.js'

// Every seeded user logs in with this password (documented in the README).
export const SEED_PASSWORD = 'Password123'

const { CSEN, DMET } = MAJORS
const { LECTURE, TUTORIAL, LAB } = SLOT_TYPES
const {
  SATURDAY: SAT,
  SUNDAY: SUN,
  MONDAY: MON,
  TUESDAY: TUE,
  WEDNESDAY: WED,
  THURSDAY: THU,
} = DAYS
const { PROBATION, MORE_THAN_TWO_FAILED, UNATTENDED_COURSES, TRANSFER } = ADVISING_REASONS

const date = (value) => new Date(value)

// Seeded random numbers, so every run produces the same grades and instructors.
function createRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const random = createRandom(704)
const pick = (list) => list[Math.floor(random() * list.length)]

// "Ali El-Din Samy" -> "ali.el.din.samy@student.guc.edu.eg"
const toEmail = (fullName, domain) =>
  fullName
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .trim()
    .split(/[\s-]+/)
    .join('.') + domain

// Saves documents with the createdAt/updatedAt given, instead of "now".
const saveWithDates = (Model, docs) =>
  Promise.all(docs.map((doc) => new Model(doc).save({ timestamps: false })))

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

const ADVISOR_NAMES = ['Rania Fathy', 'Omar Khaled', 'Salma Youssef', 'Hany Samir', 'Mariam Ezzat']

// The 10 advising students the Evaluation DB sheet requires. `advisor` is an index
// into ADVISOR_NAMES (null = not yet assigned, for req 14). Records: `failed` and
// `unattended` courses stay unresolved (mandatory candidates, req 61); `retake` is
// failed once, then passed in the first makeup; `secondMakeup` is failed in its term
// and the first makeup, then passed in the second; `summer` is passed in Summer.
// The makeups and Summer show every transcript period (reqs 55, 56).
const ADVISING_STUDENTS = [
  {
    fullName: 'Ahmed Hossam',
    studentId: '58-12034',
    major: CSEN,
    currentSemester: 7,
    gpa: 3.85,
    probation: true,
    consecutiveProbationSemesters: 2,
    advisingReasons: [PROBATION],
    advisor: 0,
    failed: ['CSEN 601', 'CSEN 604'],
    retake: 'MATH 203',
  },
  {
    fullName: 'Ali Samy',
    studentId: '58-10877',
    major: CSEN,
    currentSemester: 7,
    gpa: 2.9,
    advisingReasons: [MORE_THAN_TWO_FAILED],
    advisor: 0,
    failed: ['CSEN 602', 'CSEN 603', 'MNGT 601'],
    secondMakeup: 'CSEN 501',
    summer: 'CPS 402',
  },
  {
    fullName: 'Yasmin Tarek',
    studentId: '58-11562',
    major: DMET,
    currentSemester: 7,
    gpa: 2.4,
    advisingReasons: [UNATTENDED_COURSES],
    advisor: 1,
    unattended: ['DMET 601', 'MNGT 601'],
  },
  {
    fullName: 'Karim Mostafa',
    studentId: '58-13390',
    major: CSEN,
    currentSemester: 7,
    gpa: 3.1,
    advisingReasons: [TRANSFER],
    advisor: 1,
    previousAdvisor: 4,
  },
  {
    fullName: 'Salma Hesham',
    studentId: '61-10245',
    major: DMET,
    currentSemester: 5,
    gpa: 3.75,
    probation: true,
    consecutiveProbationSemesters: 1,
    advisingReasons: [PROBATION],
    advisor: 2,
    failed: ['MATH 401', 'COMM 401'],
  },
  {
    fullName: 'Omar Fekry',
    studentId: '64-10318',
    major: CSEN,
    currentSemester: 3,
    gpa: 2.2,
    advisingReasons: [UNATTENDED_COURSES],
    advisor: 2,
    unattended: ['ELCT 201', 'SM 101'],
  },
  {
    fullName: 'Laila Magdy',
    studentId: '61-12876',
    major: DMET,
    currentSemester: 6,
    gpa: 3.3,
    advisingReasons: [MORE_THAN_TWO_FAILED],
    advisor: 3,
    failed: ['CSEN 501', 'CSEN 503', 'DMET 501'],
  },
  {
    fullName: 'Hassan Ibrahim',
    studentId: '55-10492',
    major: CSEN,
    currentSemester: 9,
    gpa: 2.7,
    advisingReasons: [UNATTENDED_COURSES],
    advisor: 3,
    unattended: ['CSEN 703', 'CSEN 704'],
  },
  {
    fullName: 'Mariam Adel',
    studentId: '63-11205',
    major: CSEN,
    currentSemester: 4,
    gpa: 3.9,
    probation: true,
    consecutiveProbationSemesters: 1,
    advisingReasons: [PROBATION, MORE_THAN_TWO_FAILED],
    advisor: null,
    failed: ['MATH 301', 'PHYSt 301', 'ELCT 301'],
  },
  {
    fullName: 'Youssef Nabil',
    studentId: '58-14411',
    major: DMET,
    currentSemester: 8,
    gpa: 2.0,
    advisingReasons: [TRANSFER],
    advisor: null,
    inactive: true,
    failed: ['DMET 702'],
  },
]

// Normal students in semester 7, spread over the standard schedule groups.
const NORMAL_STUDENTS = [
  ['Farida Ashraf', '58-20113', CSEN, 1],
  ['Mohamed Reda', '58-20245', CSEN, 1],
  ['Habiba Sherif', '58-20378', CSEN, 1],
  ['Ziad Walid', '58-20491', CSEN, 1],
  ['Nada Emad', '58-21034', CSEN, 2],
  ['Seif Amr', '58-21167', CSEN, 2],
  ['Jana Mahmoud', '58-21290', CSEN, 2],
  ['Adam Hatem', '58-22012', CSEN, 3],
  ['Malak Hany', '58-22145', CSEN, 3],
  ['Rana Ayman', '58-23087', DMET, 5],
  ['Mostafa Gamal', '58-23210', DMET, 5],
]

// CSEN semester 9 normal students: [name, ID, study group, GPA, ranked electives].
// CSEN 911 Machine Learning, CSEN 913 Cloud Computing, CSEN 914 Distributed
// Systems, DMET 913 Human-Computer Interaction. Null: hasn't ranked yet.
const ELECTIVE_STUDENTS = [
  ['Nadine Samir', '58-30011', 1, 1.2, ['DMET 913', 'CSEN 911', 'CSEN 913']],
  ['Hana Mostafa', '58-30024', 1, 1.5, ['CSEN 911', 'CSEN 913']],
  ['Karim Adel', '58-30037', 1, 2.1, ['DMET 913', 'CSEN 911', 'CSEN 914']],
  ['Salma Fawzy', '58-30042', 2, 2.4, ['DMET 913', 'CSEN 911', 'CSEN 914', 'CSEN 913']],
  ['Youssef Hany', '58-30055', 2, 2.4, ['CSEN 911', 'CSEN 913']],
  ['Mai Tamer', '58-30068', 2, 3.0, ['CSEN 914', 'CSEN 913', 'CSEN 911']],
  ['Omar Sherif', '58-30071', 1, 2.7, null],
]

async function seedUsers() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10)
  const staff = (role, fullName) => ({
    fullName,
    email: toEmail(fullName, EMAIL_DOMAINS.STAFF),
    passwordHash,
    role,
  })

  const [administrator, coordinator, ...advisors] = await User.create([
    staff(ROLES.ADMINISTRATOR, 'Hoda Mansour'),
    staff(ROLES.COORDINATOR, 'Tarek Nabil'),
    ...ADVISOR_NAMES.map((name) => staff(ROLES.ADVISOR, name)),
  ])

  const advisingStudents = await User.create(
    ADVISING_STUDENTS.map((spec) => {
      const history = []
      if (spec.previousAdvisor != null) {
        history.push({
          advisor: advisors[spec.previousAdvisor]._id,
          assignedAt: date('2026-02-10'),
          assignedBy: coordinator._id,
          unassignedAt: date('2026-09-14'),
        })
      }
      if (spec.advisor != null) {
        history.push({
          advisor: advisors[spec.advisor]._id,
          assignedAt: date('2026-09-14'),
          assignedBy: coordinator._id,
        })
      }
      return {
        fullName: spec.fullName,
        email: toEmail(spec.fullName, EMAIL_DOMAINS.STUDENT),
        passwordHash,
        role: ROLES.ADVISING_STUDENT,
        accountStatus: spec.inactive ? ACCOUNT_STATUS.INACTIVE : ACCOUNT_STATUS.ACTIVE,
        studentId: spec.studentId,
        major: spec.major,
        currentSemester: spec.currentSemester,
        gpa: spec.gpa,
        academicStanding: spec.probation ? ACADEMIC_STANDING.PROBATION : ACADEMIC_STANDING.GOOD,
        advisingReasons: spec.advisingReasons,
        consecutiveProbationSemesters: spec.consecutiveProbationSemesters ?? 0,
        assignedAdvisor: spec.advisor != null ? advisors[spec.advisor]._id : undefined,
        advisorHistory: history,
      }
    }),
  )

  const normalStudents = await User.create(
    NORMAL_STUDENTS.map(([fullName, studentId, major, studyGroup]) => ({
      fullName,
      email: toEmail(fullName, EMAIL_DOMAINS.STUDENT),
      passwordHash,
      role: ROLES.NORMAL_STUDENT,
      studentId,
      major,
      currentSemester: 7,
      studyGroup,
      gpa: pick([1.3, 1.7, 2.0, 2.3, 2.7, 3.0]),
      completedHours: 170,
    })),
  )

  return { administrator, coordinator, advisors, advisingStudents, normalStudents }
}

// ---------------------------------------------------------------------------
// Terms and courses
// ---------------------------------------------------------------------------

// Current term deadlines sit after the Sprint 2 deadline (21 Nov 2026) and its
// evaluation, so deadline-guarded actions (preferences, swaps, slot changes) can
// still be demonstrated. Move them forward again before each evaluation.
async function seedTerms() {
  const [previous, current] = await Term.create([
    {
      academicYear: '2025/2026',
      season: SEASONS.SPRING,
      termStart: date('2026-02-07'),
      termEnd: date('2026-06-27'),
      teachingStart: date('2026-02-14'),
      teachingEnd: date('2026-05-28'),
      advisingDeadline: date('2026-02-12'),
      swapDeadline: date('2026-02-26'),
    },
    {
      academicYear: '2026/2027',
      season: SEASONS.WINTER,
      termStart: date('2026-09-12'),
      termEnd: date('2027-01-30'),
      teachingStart: date('2026-09-19'),
      teachingEnd: date('2026-12-24'),
      advisingDeadline: date('2026-12-15'),
      swapDeadline: date('2026-12-15'),
    },
  ])
  return { previous, current }
}

// Odd semesters run in winter, even in spring; electives run in both.
function offeringSeasonsFor({ curriculum }) {
  const semester = curriculum.find((placement) => placement.semester)?.semester
  if (!semester) return [SEASONS.WINTER, SEASONS.SPRING]
  return [semester % 2 ? SEASONS.WINTER : SEASONS.SPRING]
}

// Returns courses keyed by code: { 'CSEN 102': courseDoc, ... }
async function seedCourses() {
  const specs = [...CURRICULUM, ...ELECTIVES]
  const docs = await Course.create(
    specs.map(({ prerequisites: _prerequisites, ...spec }) => ({
      ...spec,
      offeringSeasons: offeringSeasonsFor(spec),
    })),
  )
  const courses = Object.fromEntries(docs.map((doc) => [doc.code, doc]))

  // Prerequisites refer to other courses, so they're linked once all exist.
  await Promise.all(
    specs
      .filter((spec) => spec.prerequisites.length)
      .map((spec) => {
        const doc = courses[spec.code]
        doc.prerequisites = spec.prerequisites.map((code) => {
          if (!courses[code]) throw new Error(`Unknown prerequisite ${code} for ${spec.code}`)
          return courses[code]._id
        })
        return doc.save()
      }),
  )
  return courses
}

// ---------------------------------------------------------------------------
// Offerings, slots and templates
// ---------------------------------------------------------------------------

const INSTRUCTORS = [
  'Dr. Amr Talaat',
  'Dr. Heba Anwar',
  'Dr. Sherif Lotfy',
  'Dr. Dina Kamal',
  'Dr. Walid Fouad',
  'Dr. Noha Saleh',
]
const CAPACITY = { [LECTURE]: 250, [TUTORIAL]: 25, [LAB]: 25 }

// A meeting: [day, GUC slot 1-5, frequency, weeks]. Whether a meeting is weekly or
// every other week (odd or even weeks) is the instructor's choice, not the hours'.
const weekly = (day, slotNumber) => [day, slotNumber, MEETING_FREQUENCIES.WEEKLY]
const oddWeeks = (day, slotNumber) => [
  day,
  slotNumber,
  MEETING_FREQUENCIES.BIWEEKLY,
  MEETING_WEEKS.ODD,
]
const evenWeeks = (day, slotNumber) => [
  day,
  slotNumber,
  MEETING_FREQUENCIES.BIWEEKLY,
  MEETING_WEEKS.EVEN,
]

// Each row: [slot type, group number, lecture group, [meetings]]. As on the GUC
// timetable, tutorial N and lab N are the same ~25 students inside one lecture
// group, and the numbers run straight through each batch in every course it takes:
//   CSEN semester 7: lecture group 1 -> groups 1-2, lecture group 2 -> groups 3-4
//   DMET semester 7: lecture group 3 -> groups 5-6, lecture group 4 -> groups 7-8
// Every group's week is clash-free, and each pair of every-other-week lectures at
// the same time alternates (odd and even weeks). Everyone has Thursday off.
// An optional last argument overrides the group's capacity (default CAPACITY).
const L = (group, meetings, capacity) => [LECTURE, group, null, meetings, capacity]
const T = (group, lectureGroup, meetings, capacity) => [
  TUTORIAL,
  group,
  lectureGroup,
  meetings,
  capacity,
]
const P = (group, lectureGroup, meetings, capacity) => [
  LAB,
  group,
  lectureGroup,
  meetings,
  capacity,
]

const WINTER_SLOTS = {
  // 3 lecture hours, 2 tutorial; both majors (DMET in lecture groups 3-4)
  'CSEN 701': [
    L(1, [weekly(SAT, 2), oddWeeks(TUE, 3)]),
    L(2, [weekly(SUN, 1), oddWeeks(MON, 5)]),
    L(3, [weekly(SAT, 1), oddWeeks(SUN, 5)]),
    L(4, [weekly(TUE, 1), oddWeeks(WED, 5)]),
    T(1, 1, [weekly(TUE, 1)]),
    T(2, 1, [weekly(MON, 3)]),
    T(3, 2, [weekly(SUN, 4)]),
    T(4, 2, [weekly(MON, 3)]),
    T(5, 3, [weekly(MON, 1)]),
    T(6, 3, [weekly(SAT, 2)]),
    T(7, 4, [weekly(WED, 2)]),
    T(8, 4, [weekly(MON, 3)]),
  ],
  // 3 lecture hours, 2 tutorial; alternates with CSEN 701's every-other-week lecture
  'CSEN 702': [
    L(1, [weekly(WED, 1), evenWeeks(TUE, 3)]),
    L(2, [weekly(SUN, 3), evenWeeks(MON, 5)]),
    T(1, 1, [weekly(MON, 1)]),
    T(2, 1, [weekly(SAT, 1)]),
    T(3, 2, [weekly(MON, 1)]),
    T(4, 2, [weekly(SUN, 5)]),
  ],
  // 2 + 2
  'CSEN 703': [
    L(1, [weekly(WED, 4)]),
    L(2, [weekly(TUE, 1)]),
    T(1, 1, [weekly(TUE, 4)]),
    T(2, 1, [weekly(MON, 4)]),
    T(3, 2, [weekly(TUE, 2)]),
    T(4, 2, [weekly(TUE, 4)]),
  ],
  // 2 + 2 + 2 (CSEN semester 7)
  'DMET 502': [
    L(1, [weekly(SAT, 5)]),
    L(2, [weekly(SUN, 2)]),
    T(1, 1, [weekly(MON, 2)]),
    T(2, 1, [weekly(TUE, 2)]),
    T(3, 2, [weekly(MON, 2)]),
    T(4, 2, [weekly(MON, 4)]),
    P(1, 1, [weekly(SAT, 3)]),
    P(2, 1, [weekly(WED, 5)]),
    P(3, 2, [weekly(TUE, 3)]),
    P(4, 2, [weekly(WED, 1)]),
  ],
  // 4 lab hours, no lectures: labs still follow their students' lecture group
  'CSEN 704': [
    P(1, 1, [weekly(WED, 2), weekly(WED, 3)]),
    P(2, 1, [weekly(SAT, 3), weekly(SAT, 4)]),
    P(3, 2, [weekly(WED, 2), weekly(WED, 3)]),
    P(4, 2, [weekly(TUE, 2), weekly(TUE, 3)]),
  ],
  // 3 lecture hours, 2 tutorial, 2 lab (DMET semester 7)
  'DMET 702': [
    L(3, [weekly(SAT, 3), evenWeeks(SUN, 5)]),
    L(4, [weekly(TUE, 2), evenWeeks(WED, 5)]),
    T(5, 3, [weekly(MON, 2)]),
    T(6, 3, [weekly(SAT, 4)]),
    T(7, 4, [weekly(WED, 3)]),
    T(8, 4, [weekly(MON, 4)]),
    P(5, 3, [weekly(TUE, 1)]),
    P(6, 3, [weekly(MON, 1)]),
    P(7, 4, [weekly(TUE, 4)]),
    P(8, 4, [weekly(SUN, 1)]),
  ],
  'DMET 703': [
    L(3, [weekly(SUN, 1)]),
    L(4, [weekly(TUE, 3)]),
    T(5, 3, [weekly(MON, 3)]),
    T(6, 3, [weekly(SUN, 3)]),
    T(7, 4, [weekly(WED, 4)]),
    T(8, 4, [weekly(SUN, 2)]),
  ],
  'DMET 704': [
    L(3, [weekly(SUN, 2)]),
    L(4, [weekly(WED, 1)]),
    T(5, 3, [weekly(TUE, 2)]),
    T(6, 3, [weekly(SUN, 4)]),
    T(7, 4, [weekly(TUE, 5)]),
    T(8, 4, [weekly(MON, 5)]),
  ],
  // 4 lab hours, no lectures
  'DMET 706': [
    P(5, 3, [weekly(WED, 1), weekly(WED, 2)]),
    P(6, 3, [weekly(MON, 2), weekly(MON, 3)]),
    P(7, 4, [weekly(MON, 1), weekly(MON, 2)]),
    P(8, 4, [weekly(SUN, 3), weekly(SUN, 4)]),
  ],
}

// One clash-free group for each early-semester Winter course. DMET 502
// already uses Saturday slot 5, Monday slot 2 and Saturday slot 3 for group 1.
const WINTER_EARLY_SEMESTER_SLOTS = {
  'MATH 301': [L(1, [weekly(SAT, 1), weekly(SAT, 2)]), T(1, 1, [weekly(SUN, 1), weekly(SUN, 2)])],
  'PHYSp 301': [P(1, 1, [weekly(SAT, 3)])],
  'PHYSt 301': [L(1, [weekly(SAT, 4), oddWeeks(SAT, 5)]), T(1, 1, [weekly(SUN, 3)])],
  'ELCT 301': [L(1, [weekly(SUN, 4)]), T(1, 1, [weekly(MON, 1)]), P(1, 1, [weekly(MON, 2)])],
  'CSEN 301': [L(1, [weekly(MON, 3)]), T(1, 1, [weekly(TUE, 1)]), P(1, 1, [weekly(TUE, 2)])],
  'RPW 401': [T(1, 1, [weekly(TUE, 3)])],
  'DE 303': [T(1, 1, [weekly(WED, 1), weekly(WED, 2)])],
  'MATH 501': [L(1, [weekly(SAT, 1)]), T(1, 1, [weekly(SAT, 2)])],
  'DMET 501': [L(1, [weekly(SUN, 1)]), T(1, 1, [weekly(SUN, 2)])],
  'CSEN 501': [L(1, [weekly(SUN, 3)]), T(1, 1, [weekly(SUN, 4)]), P(1, 1, [weekly(SUN, 5)])],
  'CSEN 503': [L(1, [weekly(MON, 1)]), T(1, 1, [weekly(MON, 3)])],
  'CSEN 605': [L(1, [weekly(TUE, 1)]), T(1, 1, [weekly(TUE, 2)])],
  'CSEN 502': [L(1, [weekly(WED, 1), weekly(WED, 2)]), T(1, 1, [weekly(WED, 3)])],
}

// CSEN semester 9: lecture group 1 with groups 1-2 (DMET 901 is shared with DMET).
// Thursday stays off, and Saturday 11:45 onwards is left free for electives.
const WINTER_SEMESTER_9_SLOTS = {
  'CSEN 901': [L(1, [weekly(SAT, 1)]), T(1, 1, [weekly(TUE, 1)]), T(2, 1, [weekly(TUE, 2)])],
  'DMET 901': [L(1, [weekly(SAT, 2)]), T(1, 1, [weekly(WED, 1)]), T(2, 1, [weekly(WED, 2)])],
  'CSEN 903': [
    P(1, 1, [weekly(SUN, 1), weekly(SUN, 2)]),
    P(2, 1, [weekly(MON, 1), weekly(MON, 2)]),
  ],
}

// Published electives for semesters 9-10, each with its own groups. Distributed
// Systems' lecture is at Machine Learning tutorial 1's time, and Human-Computer
// Interaction has 1 seat, so the assignment shows "full" and "clashes" fallbacks.
const WINTER_ELECTIVES = {
  'CSEN 911': [L(1, [weekly(SAT, 3)], 60), T(1, 1, [weekly(SUN, 3)]), T(2, 1, [weekly(MON, 3)])],
  'CSEN 913': [L(1, [weekly(SAT, 4)]), T(1, 1, [weekly(TUE, 3)]), T(2, 1, [weekly(WED, 3)])],
  'CSEN 914': [L(1, [weekly(SUN, 3)], 60), T(1, 1, [weekly(WED, 4)])],
  'DMET 913': [L(1, [weekly(SAT, 5)], 1), T(1, 1, [weekly(TUE, 4)], 1)],
}

// Unpublished winter offerings, complete so they can be published (reqs 26, 27).
const WINTER_DRAFT_SLOTS = {
  'DE 101': [T(1, 1, [weekly(THU, 1), weekly(THU, 2)])],
  'PHYS 101': [L(1, [weekly(THU, 3), oddWeeks(THU, 4)]), T(1, 1, [weekly(THU, 5)])],
}

// A previous term with offerings, for the term selector (req 23).
const SPRING_SLOTS = {
  'CSEN 602': [L(1, [weekly(SAT, 1)]), T(1, 1, [weekly(SUN, 1)])],
  'CSEN 604': [L(1, [weekly(MON, 1)]), P(1, 1, [weekly(TUE, 1)])],
}

// Gives every meeting a room no other meeting of that type uses at the same time.
function createRoomAllocator() {
  const used = new Map()
  return (termId, slotType, day, slotNumber) => {
    const key = `${termId}-${slotType}-${day}-${slotNumber}`
    const index = (used.get(key) ?? 0) + 1
    used.set(key, index)
    if (slotType === LECTURE) return `H${11 + index}`
    if (slotType === TUTORIAL) return `C7.${200 + index}`
    return `C6.${100 + index}`
  }
}

async function seedOfferings(terms, courses) {
  const roomFor = createRoomAllocator()

  async function createOffering(term, code, layout, publicationStatus) {
    const course = courses[code]
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: [pick(INSTRUCTORS)],
      // Electives have no fixed semester: open to CSEN and DMET semesters 9-10.
      eligibleGroups:
        course.courseType === COURSE_TYPES.ELECTIVE
          ? DEFAULT_ELECTIVE_GROUPS.map((group) => ({ ...group }))
          : course.curriculum
              .filter((placement) => placement.semester)
              .map(({ major, semester }) => ({ major, semester })),
      publicationStatus,
      publishedAt:
        publicationStatus === PUBLICATION_STATUS.PUBLISHED ? date(term.termStart) : undefined,
    })
    const toSlot = ([slotType, groupNumber, lectureGroup, meetingRows, capacity]) => ({
      offering: offering._id,
      term: term._id,
      slotType,
      groupNumber,
      lectureGroup: lectureGroup ?? undefined,
      meetings: meetingRows.map(([day, slotNumber, frequency, weeks]) => ({
        day,
        startTime: TIME_SLOTS[slotNumber - 1].startTime,
        endTime: TIME_SLOTS[slotNumber - 1].endTime,
        room: roomFor(term._id, slotType, day, slotNumber),
        frequency,
        weeks,
      })),
      maxCapacity: capacity ?? CAPACITY[slotType],
    })
    // Lecture groups first: tutorials and labs are checked against theirs.
    const lectures = await Slot.create(layout.filter(([type]) => type === LECTURE).map(toSlot))
    const others = []
    for (const row of layout.filter(([type]) => type !== LECTURE)) {
      others.push(await Slot.create(toSlot(row)))
    }
    return { offering, slots: [...lectures, ...others] }
  }

  const createAll = (term, layouts, status) =>
    Promise.all(
      Object.entries(layouts).map(async ([code, layout]) => [
        code,
        await createOffering(term, code, layout, status),
      ]),
    ).then(Object.fromEntries)

  const winter = await createAll(
    terms.current,
    { ...WINTER_EARLY_SEMESTER_SLOTS, ...WINTER_SLOTS, ...WINTER_SEMESTER_9_SLOTS },
    PUBLICATION_STATUS.PUBLISHED,
  )
  const winterElectives = await createAll(
    terms.current,
    WINTER_ELECTIVES,
    PUBLICATION_STATUS.PUBLISHED,
  )
  const winterDrafts = await createAll(terms.current, WINTER_DRAFT_SLOTS, PUBLICATION_STATUS.DRAFT)
  const spring = await createAll(terms.previous, SPRING_SLOTS, PUBLICATION_STATUS.PUBLISHED)
  return { winter, winterElectives, winterDrafts, spring }
}

// A course entry for study group `group` in a winter offering: tutorial and lab
// `group` (the parts listed in `types`) plus the lecture group they belong to.
function createEntryBuilder(winterOfferings) {
  return (code, group, types = [LECTURE, TUTORIAL, LAB]) => {
    const { offering, slots } = winterOfferings[code]
    const own = slots.filter((slot) => slot.slotType !== LECTURE && slot.groupNumber === group)
    const lectureGroup = own[0]?.lectureGroup
    const lecture = slots.find(
      (slot) => slot.slotType === LECTURE && slot.groupNumber === lectureGroup,
    )
    const chosen = [lecture, ...own].filter((slot) => slot && types.includes(slot.slotType))
    return {
      course: offering.course,
      offering: offering._id,
      slots: chosen.map((slot) => slot._id),
    }
  }
}

// ---------------------------------------------------------------------------
// Academic records
// ---------------------------------------------------------------------------

// The term `stepsBack` semesters before Winter 2026/2027.
function termBefore(stepsBack) {
  if (stepsBack % 2 === 1) {
    const start = 2026 - (stepsBack + 1) / 2
    return { academicYear: `${start}/${start + 1}`, season: RECORD_SEASONS.SPRING }
  }
  const start = 2026 - stepsBack / 2
  return { academicYear: `${start}/${start + 1}`, season: RECORD_SEASONS.WINTER }
}

// A passing grade near the student's GPA, from the GUC scale.
function passingGradeNear(gpa, choose = pick) {
  const options = GRADE_SCALE.map((grade) => grade.value).filter(
    (value) => value <= 4.0 && Math.abs(value - gpa) <= 1.0,
  )
  return choose(options.length ? options : [4.0])
}

// `choose` lets a caller use its own random sequence, so adding records never
// changes the grades and instructors generated for everything else.
function buildAcademicRecords(student, spec, courses, choose = pick) {
  const failed = new Set(spec.failed ?? [])
  const unattended = new Set(spec.unattended ?? [])
  const records = []
  let completedHours = 0

  for (let semester = 1; semester < student.currentSemester; semester += 1) {
    const term = termBefore(student.currentSemester - semester)
    const semesterCourses = Object.values(courses).filter(
      (course) =>
        course.courseType !== COURSE_TYPES.ELECTIVE &&
        course.curriculum.some((p) => p.major === student.major && p.semester === semester),
    )

    for (const course of semesterCourses) {
      const base = { student: student._id, course: course._id, ...term }
      if (failed.has(course.code)) {
        records.push({ ...base, status: COURSE_RECORD_STATUS.FAILED, grade: 5.0 })
      } else if (unattended.has(course.code)) {
        records.push({ ...base, status: COURSE_RECORD_STATUS.UNATTENDED })
      } else {
        if (course.code === spec.retake) {
          records.push({ ...base, status: COURSE_RECORD_STATUS.FAILED, grade: 5.0 })
          base.season = RECORD_SEASONS.FIRST_MAKEUP
        }
        if (course.code === spec.secondMakeup) {
          records.push({ ...base, status: COURSE_RECORD_STATUS.FAILED, grade: 5.0 })
          records.push({
            ...base,
            season: RECORD_SEASONS.FIRST_MAKEUP,
            status: COURSE_RECORD_STATUS.FAILED,
            grade: 5.0,
          })
          base.season = RECORD_SEASONS.SECOND_MAKEUP
        }
        if (course.code === spec.summer) base.season = RECORD_SEASONS.SUMMER
        records.push({
          ...base,
          status: COURSE_RECORD_STATUS.PASSED,
          grade: passingGradeNear(spec.gpa, choose),
        })
        completedHours += course.creditHours
      }
    }
  }
  return { records, completedHours }
}

// ---------------------------------------------------------------------------
// Sprint 2 requests: a little data for each shared request model, so every owner
// can build against real records from day one. Owners add more in their modules.
// ---------------------------------------------------------------------------

const stamped = (when) => ({ createdAt: date(when), updatedAt: date(when) })
const staffCopy = (user) => ({
  user: user._id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
})

async function seedSprint2Requests({
  coordinator,
  advisingStudents,
  normalStudents,
  advisingSchedules,
  terms,
  courses,
}) {
  const [ahmed, ali, yasmin, karim] = advisingStudents
  const laila = advisingStudents.find((s) => s.fullName === 'Laila Magdy')
  const hassan = advisingStudents.find((s) => s.fullName === 'Hassan Ibrahim')
  const [ahmedSchedule, aliSchedule, , karimSchedule] = advisingSchedules
  const advisors = await User.find({ role: ROLES.ADVISOR })
  const advisorOf = (student) => advisors.find((a) => a._id.equals(student.assignedAdvisor))

  // Activity history of the seeded processed and reopened schedules (reqs 123-126).
  await saveWithDates(ScheduleActivity, [
    {
      student: ahmed._id,
      schedule: ahmedSchedule._id,
      action: SCHEDULE_ACTIVITY_ACTIONS.PROCESSED,
      scheduleVersion: 1,
      staff: staffCopy(advisorOf(ahmed)),
      ...stamped('2026-09-24T10:00:00'),
    },
    {
      student: karim._id,
      schedule: karimSchedule._id,
      action: SCHEDULE_ACTIVITY_ACTIONS.PROCESSED,
      scheduleVersion: 1,
      staff: staffCopy(advisorOf(karim)),
      ...stamped('2026-09-20T10:00:00'),
    },
    {
      student: karim._id,
      schedule: karimSchedule._id,
      action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
      scheduleVersion: 2,
      staff: staffCopy(coordinator),
      reason: karimSchedule.reopenReason,
      ...stamped('2026-09-27T10:00:00'),
    },
  ])

  // Ali asks to change one tutorial of his schedule under review (reqs 40-48).
  const [aliEntry] = aliSchedule.entries
  const aliSlots = await Slot.find({ _id: { $in: aliEntry.slots } })
  const aliSlot = aliSlots.find((slot) => slot.slotType !== LECTURE) ?? aliSlots[0]
  await saveWithDates(SlotChangeRequest, [
    {
      student: ali._id,
      term: terms.current._id,
      schedule: aliSchedule._id,
      course: aliEntry.course,
      offering: aliEntry.offering,
      slotType: aliSlot.slotType,
      currentSlot: aliSlot._id,
      preferenceNote: 'Any group on Monday, please. I work on Wednesday mornings.',
      advisor: ali.assignedAdvisor,
      status: SLOT_CHANGE_STATUS.PENDING,
      history: [
        { status: SLOT_CHANGE_STATUS.PENDING, by: ali._id, at: date('2026-09-28T11:00:00') },
      ],
      ...stamped('2026-09-28T11:00:00'),
    },
  ])

  // Ahmed's Advisor asks to remove one mandatory course (reqs 64-69).
  await saveWithDates(MandatoryRemovalRequest, [
    {
      student: ahmed._id,
      course: courses['CSEN 604']._id,
      term: terms.current._id,
      requestedBy: ahmed.assignedAdvisor,
      reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
      explanation:
        'Ahmed has exactly two failed courses, so he can sit the second makeup of CSEN 604 instead of retaking it.',
      status: REQUEST_DECISION.PENDING,
      history: [
        {
          status: REQUEST_DECISION.PENDING,
          by: ahmed.assignedAdvisor,
          at: date('2026-09-22T09:00:00'),
        },
      ],
      ...stamped('2026-09-22T09:00:00'),
    },
  ])

  // Farida offers her group 1 schedule for group 2 (reqs 35-39).
  const farida = normalStudents[0]
  const faridaSchedule = await StudentSchedule.findOne({
    student: farida._id,
    term: terms.current._id,
  })
  await saveWithDates(SwapRequest, [
    {
      student: farida._id,
      term: terms.current._id,
      schedule: faridaSchedule._id,
      currentGroup: farida.studyGroup,
      desiredGroups: [2],
      status: SWAP_REQUEST_STATUS.OPEN,
      history: [
        { status: SWAP_REQUEST_STATUS.OPEN, by: farida._id, at: date('2026-10-02T15:00:00') },
      ],
      ...stamped('2026-10-02T15:00:00'),
    },
  ])

  // Extra hours (reqs 83-102), one request in each stage: Ali's waits for the
  // Coordinator, Yasmin's waits for her payment choice, and last term Laila paid by
  // gateway after one failed attempt, while Hassan's went on the next installment.
  const eligibility = (student, hours) => {
    const standardAllowance = getCreditAllowance(student.currentSemester, student.academicStanding)
    return {
      standardAllowance,
      hoursBefore: standardAllowance - 1,
      hoursAfter: standardAllowance - 1 + hours,
      graduatingWithinYear: student.currentSemester >= 9,
      probation: student.academicStanding === ACADEMIC_STANDING.PROBATION,
    }
  }
  const item = (code, isRepeat) => ({
    course: courses[code]._id,
    creditHours: courses[code].creditHours,
    isRepeat,
  })
  const approved = (when) => ({
    decision: EXTRA_HOURS_DECISION.APPROVED,
    decidedBy: coordinator._id,
    decidedAt: date(when),
    responseNote: 'Eligible and within the allowed hours.',
  })
  const step = (status, by, when, note) => ({ status, by: by._id ?? by, at: date(when), note })
  const [aliRequest, yasminRequest, lailaRequest, hassanRequest] = await saveWithDates(
    ExtraHoursRequest,
    [
      {
        reference: 'EH-0001',
        student: ali._id,
        term: terms.current._id,
        requestedBy: ali.assignedAdvisor,
        items: [item('CSEN 602', true)],
        eligibility: eligibility(ali, 4),
        history: [step(EXTRA_HOURS_DECISION.PENDING, ali.assignedAdvisor, '2026-10-05T10:00:00')],
        ...stamped('2026-10-05T10:00:00'),
      },
      {
        reference: 'EH-0002',
        student: yasmin._id,
        term: terms.current._id,
        requestedBy: yasmin.assignedAdvisor,
        items: [item('DMET 601', true)],
        eligibility: eligibility(yasmin, 4),
        ...approved('2026-10-07T12:00:00'),
        settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
        history: [
          step(EXTRA_HOURS_DECISION.PENDING, yasmin.assignedAdvisor, '2026-10-06T10:00:00'),
          step(EXTRA_HOURS_DECISION.APPROVED, coordinator, '2026-10-07T12:00:00'),
          step(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, coordinator, '2026-10-07T12:00:00'),
        ],
        ...stamped('2026-10-06T10:00:00'),
      },
      {
        reference: 'EH-0003',
        student: laila._id,
        term: terms.previous._id,
        requestedBy: laila.assignedAdvisor,
        items: [item('CSEN 503', true)],
        eligibility: eligibility(laila, 4),
        ...approved('2026-02-05T12:00:00'),
        settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
        settlementStatus: SETTLEMENT_STATUS.PAID,
        history: [
          step(EXTRA_HOURS_DECISION.PENDING, laila.assignedAdvisor, '2026-02-04T10:00:00'),
          step(EXTRA_HOURS_DECISION.APPROVED, coordinator, '2026-02-05T12:00:00'),
          step(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, coordinator, '2026-02-05T12:00:00'),
          step(SETTLEMENT_STATUS.FAILED, laila, '2026-02-06T09:00:00', 'Card declined (sandbox)'),
          step(SETTLEMENT_STATUS.PAID, laila, '2026-02-06T09:10:00'),
        ],
        ...stamped('2026-02-04T10:00:00'),
      },
      {
        reference: 'EH-0004',
        student: hassan._id,
        term: terms.previous._id,
        requestedBy: hassan.assignedAdvisor,
        items: [item('CSEN 704', true)],
        eligibility: eligibility(hassan, 4),
        ...approved('2026-02-08T12:00:00'),
        settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
        settlementStatus: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
        history: [
          step(EXTRA_HOURS_DECISION.PENDING, hassan.assignedAdvisor, '2026-02-07T10:00:00'),
          step(EXTRA_HOURS_DECISION.APPROVED, coordinator, '2026-02-08T12:00:00'),
          step(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, coordinator, '2026-02-08T12:00:00'),
          step(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT, hassan, '2026-02-09T16:00:00'),
        ],
        ...stamped('2026-02-07T10:00:00'),
      },
    ],
  )
  await saveWithDates(Payment, [
    {
      extraHoursRequest: lailaRequest._id,
      student: laila._id,
      amount: lailaRequest.totalAmount,
      settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      status: PAYMENT_STATUS.FAILED,
      failureReason: 'Card declined (sandbox)',
      history: [
        step(PAYMENT_STATUS.PENDING, laila, '2026-02-06T09:00:00'),
        step(PAYMENT_STATUS.FAILED, laila, '2026-02-06T09:01:00', 'Card declined (sandbox)'),
      ],
      ...stamped('2026-02-06T09:00:00'),
    },
    {
      extraHoursRequest: lailaRequest._id,
      student: laila._id,
      amount: lailaRequest.totalAmount,
      settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      status: PAYMENT_STATUS.PAID,
      transactionReference: 'sandbox_txn_4QH8M2ZK',
      paidAt: date('2026-02-06T09:10:00'),
      history: [
        step(PAYMENT_STATUS.PENDING, laila, '2026-02-06T09:09:00'),
        step(PAYMENT_STATUS.PAID, laila, '2026-02-06T09:10:00'),
      ],
      ...stamped('2026-02-06T09:09:00'),
    },
    {
      extraHoursRequest: hassanRequest._id,
      student: hassan._id,
      amount: hassanRequest.totalAmount,
      settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      status: PAYMENT_STATUS.OUTSTANDING,
      deferredReference: 'DEF-0001',
      installmentTerm: terms.current._id,
      history: [step(PAYMENT_STATUS.OUTSTANDING, hassan, '2026-02-09T16:00:00')],
      ...stamped('2026-02-09T16:00:00'),
    },
  ])
  // New references continue after the seeded ones (EH-0005, DEF-0002).
  await Counter.create([
    { _id: REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST, seq: 4 },
    { _id: REFERENCE_PREFIXES.DEFERRED_CHARGE, seq: 1 },
  ])
  return { aliRequest, yasminRequest }
}

// ---------------------------------------------------------------------------
// Base seed
// ---------------------------------------------------------------------------

export async function seedBase() {
  const users = await seedUsers()
  const { administrator, coordinator, advisors, advisingStudents, normalStudents } = users
  const terms = await seedTerms()
  const courses = await seedCourses()
  const offerings = await seedOfferings(terms, courses)
  const entry = createEntryBuilder(offerings.winter)

  // Standard schedule templates for semester 7 (reqs 28-30, 34). A study group is
  // one tutorial group: group N takes tutorial and lab N in every course, plus the
  // lecture group they belong to. Groups of a major share one course set, so they
  // are swap destinations for each other, also across lecture groups.
  const csenGroup = (g) =>
    ['CSEN 701', 'DMET 502', 'CSEN 703', 'CSEN 702', 'CSEN 704'].map((code) => entry(code, g))
  const dmetGroup = (g) =>
    ['CSEN 701', 'DMET 702', 'DMET 703', 'DMET 704', 'DMET 706'].map((code) => entry(code, g))
  const template = (
    major,
    studyGroup,
    entries,
    status = PUBLICATION_STATUS.PUBLISHED,
    semester = 7,
  ) => ({
    term: terms.current._id,
    major,
    semester,
    studyGroup,
    entries,
    status,
  })
  const templates = await ScheduleTemplate.create([
    template(CSEN, 1, csenGroup(1)),
    template(CSEN, 2, csenGroup(2)),
    template(CSEN, 3, csenGroup(3)),
    // An unfinished draft, for create/update (reqs 28, 29).
    template(CSEN, 4, csenGroup(4).slice(0, 2), PUBLICATION_STATUS.DRAFT),
    template(DMET, 5, dmetGroup(5)),
    template(DMET, 6, dmetGroup(6)),
    template(DMET, 7, dmetGroup(7)),
    // DMET group 8 has its groups in the offerings but no template yet, so one can
    // be created from scratch (req 28).
  ])

  // Normal students: processed schedules copied from their group's template (req 30).
  await StudentSchedule.create(
    normalStudents.map((student) => {
      const groupTemplate = templates.find(
        (t) => t.major === student.major && t.studyGroup === student.studyGroup,
      )
      return {
        student: student._id,
        term: terms.current._id,
        template: groupTemplate._id,
        entries: groupTemplate.entries.map((e) => e.toObject()),
        status: SCHEDULE_STATUS.PROCESSED,
        createdBy: coordinator._id,
        processedAt: date('2026-09-15'),
        processedBy: coordinator._id,
      }
    }),
  )

  // Semester 9 electives: CSEN groups 1-2, their students with fixed GPAs, and
  // their ranked electives, left waiting so the coordinator can run the assignment.
  // By GPA (then name), it gives Nadine HCI and ML, Hana ML and Cloud, Karim only ML
  // (HCI is full and Distributed clashes with his ML tutorial), Salma ML and Cloud
  // (after the same two fallbacks), Youssef ML and Cloud, and Mai Distributed and
  // Cloud. Omar hasn't ranked yet. Group 1 then has a swap partner for Salma and
  // Youssef (Hana, same electives) but not for Mai.
  const semester9Group = (g) => ['CSEN 901', 'DMET 901', 'CSEN 903'].map((code) => entry(code, g))
  const semester9Templates = await ScheduleTemplate.create([
    template(CSEN, 1, semester9Group(1), PUBLICATION_STATUS.PUBLISHED, 9),
    template(CSEN, 2, semester9Group(2), PUBLICATION_STATUS.PUBLISHED, 9),
  ])
  const electiveStudents = await User.create(
    ELECTIVE_STUDENTS.map(([fullName, studentId, studyGroup, gpa]) => ({
      fullName,
      email: toEmail(fullName, EMAIL_DOMAINS.STUDENT),
      passwordHash: normalStudents[0].passwordHash,
      role: ROLES.NORMAL_STUDENT,
      studentId,
      major: CSEN,
      currentSemester: 9,
      studyGroup,
      gpa,
      completedHours: 220,
    })),
  )
  await StudentSchedule.create(
    electiveStudents.map((student) => {
      const groupTemplate = semester9Templates.find((t) => t.studyGroup === student.studyGroup)
      return {
        student: student._id,
        term: terms.current._id,
        template: groupTemplate._id,
        entries: groupTemplate.entries.map((e) => e.toObject()),
        status: SCHEDULE_STATUS.PROCESSED,
        createdBy: coordinator._id,
        processedAt: date('2026-09-15'),
        processedBy: coordinator._id,
      }
    }),
  )
  const electiveOffering = (code) => offerings.winterElectives[code].offering._id
  await ElectivePreference.create(
    ELECTIVE_STUDENTS.flatMap(([, , , , ranking], index) =>
      ranking
        ? [
            {
              student: electiveStudents[index]._id,
              term: terms.current._id,
              choices: ranking.map(electiveOffering),
            },
          ]
        : [],
    ),
  )

  // Advising students in semester 7 cover each schedule state (reqs 31, 80-82).
  const [ahmed, ali, yasmin, karim] = advisingStudents
  const advisorOf = (student) => student.assignedAdvisor
  const advisingSchedules = await StudentSchedule.create([
    {
      // Processed. Probation allowance is 21 hours, so 19 hours without CSEN 702
      // (its prerequisite CSEN 601 is failed).
      student: ahmed._id,
      term: terms.current._id,
      // Group 1 without CSEN 702 (its prerequisite CSEN 601 is failed).
      entries: csenGroup(1).filter((_, index) => index !== 3),
      status: SCHEDULE_STATUS.PROCESSED,
      createdBy: advisorOf(ahmed),
      readyForReviewAt: date('2026-09-20'),
      readyForReviewBy: advisorOf(ahmed),
      processedAt: date('2026-09-24'),
      processedBy: advisorOf(ahmed),
    },
    {
      // Complete and visible to the student, not yet processed.
      student: ali._id,
      term: terms.current._id,
      entries: csenGroup(2),
      status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
      createdBy: advisorOf(ali),
      readyForReviewAt: date('2026-09-26'),
      readyForReviewBy: advisorOf(ali),
    },
    {
      // Incomplete draft: DMET 703 has no tutorial yet, so it stays hidden from her.
      student: yasmin._id,
      term: terms.current._id,
      entries: [entry('DMET 702', 5), entry('DMET 703', 5, [LECTURE])],
      status: SCHEDULE_STATUS.DRAFT,
      createdBy: advisorOf(yasmin),
    },
    {
      // Processed, then reopened: back to draft with a reason, version 2.
      student: karim._id,
      term: terms.current._id,
      entries: csenGroup(3),
      status: SCHEDULE_STATUS.DRAFT,
      version: 2,
      createdBy: advisorOf(karim),
      readyForReviewAt: date('2026-09-18'),
      readyForReviewBy: advisorOf(karim),
      processedAt: date('2026-09-20'),
      processedBy: advisorOf(karim),
      reopenedAt: date('2026-09-27'),
      reopenedBy: coordinator._id,
      reopenReason: 'Lab group clashes with a first-makeup exam; needs a different lab group.',
    },
  ])

  // Grade history for every advising student (reqs 54-56, 61).
  const recordDocs = []
  await Promise.all(
    advisingStudents.map((student, index) => {
      const { records, completedHours } = buildAcademicRecords(
        student,
        ADVISING_STUDENTS[index],
        courses,
      )
      recordDocs.push(...records)
      student.completedHours = completedHours
      return student.save()
    }),
  )
  // Ahmed is taking his processed schedule's courses this term.
  for (const scheduleEntry of advisingSchedules[0].entries) {
    recordDocs.push({
      student: ahmed._id,
      course: scheduleEntry.course,
      academicYear: terms.current.academicYear,
      season: RECORD_SEASONS.WINTER,
      status: COURSE_RECORD_STATUS.CURRENT,
    })
  }
  // Normal students' grades too, so the Coordinator can open their transcripts
  // (product manager's request). Their own random sequence leaves the rest unchanged.
  const normalChoose = (
    (normalRandom) => (list) =>
      list[Math.floor(normalRandom() * list.length)]
  )(createRandom(7041))
  for (const student of [...normalStudents, ...electiveStudents]) {
    recordDocs.push(
      ...buildAcademicRecords(student, { gpa: student.gpa }, courses, normalChoose).records,
    )
  }
  await AcademicRecord.create(recordDocs)

  // Preferences for two students who are still waiting for a schedule (reqs 57, 58).
  const [salma, omar] = [advisingStudents[4], advisingStudents[5]]
  await saveWithDates(Preference, [
    {
      student: salma._id,
      term: terms.current._id,
      preferredDays: [SUN, TUE],
      avoidedDays: [SAT],
      desiredDaysOff: [THU],
      preferredTimeRanges: [{ startTime: '08:15', endTime: '13:15' }],
      avoidedTimeRanges: [{ day: WED, startTime: '15:45', endTime: '17:15' }],
      preferredGroups: [2],
      note: 'I commute from 6th of October, so earlier slots help.',
      priorities: [
        PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
        PREFERENCE_CATEGORIES.PREFERRED_TIME_RANGES,
        PREFERENCE_CATEGORIES.PREFERRED_DAYS,
      ],
      createdAt: date('2026-09-21T10:30:00'),
      updatedAt: date('2026-09-25T18:05:00'),
    },
    {
      student: omar._id,
      term: terms.current._id,
      preferredDays: [SAT, MON],
      desiredDaysOff: [THU],
      preferredGroups: [1, 3],
      note: 'Keeping Thursdays free for training.',
      priorities: [PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF, PREFERENCE_CATEGORIES.PREFERRED_GROUPS],
      createdAt: date('2026-09-23T12:00:00'),
      updatedAt: date('2026-09-23T12:00:00'),
    },
  ])

  // Wallets for every advising student; two have history (req 89).
  const wallets = await Wallet.create(
    advisingStudents.map((student) => ({ student: student._id, balance: 0 })),
  )
  const walletOf = (student) => wallets.find((w) => w.student.equals(student._id))
  // Laila pays Adham's wallet-payment example (seed/modules/adham.js) from this refund.
  const laila = advisingStudents.find((student) => student.studentId === '61-12876')
  const transactions = [
    [
      laila,
      TRANSACTION_TYPES.REFUND_CREDIT,
      800,
      800,
      'Refund for a cancelled extra-hours request (1 new-course hour)',
      '2026-03-10',
    ],
    [
      ahmed,
      TRANSACTION_TYPES.REFUND_CREDIT,
      1600,
      1600,
      'Refund for a cancelled extra-hours request (2 new-course hours)',
      '2026-03-02',
    ],
    [
      ahmed,
      TRANSACTION_TYPES.PAYMENT_DEBIT,
      800,
      800,
      'Payment for 1 approved extra hour (new course)',
      '2026-03-09',
    ],
    [
      yasmin,
      TRANSACTION_TYPES.REFUND_CREDIT,
      1000,
      1000,
      'Refund for a cancelled extra-hours request (1 repeated-course hour)',
      '2026-04-15',
    ],
  ]
  await saveWithDates(
    WalletTransaction,
    transactions.map(([student, type, amount, resultingBalance, description, when]) => ({
      wallet: walletOf(student)._id,
      student: student._id,
      type,
      amount,
      resultingBalance,
      description,
      createdAt: date(when),
      updatedAt: date(when),
    })),
  )
  walletOf(ahmed).balance = 800
  walletOf(yasmin).balance = 1000
  walletOf(laila).balance = 800
  await Promise.all([walletOf(ahmed).save(), walletOf(yasmin).save(), walletOf(laila).save()])

  // A few notifications for every role (req 5).
  const note = (user, type, title, message, link, when, read = false) => ({
    user: user._id,
    type,
    title,
    message,
    link,
    read,
    readAt: read ? date(when) : undefined,
    createdAt: date(when),
    updatedAt: date(when),
  })
  const term = terms.current
  const termName = `${SEASON_LABELS[term.season]} ${term.academicYear}`
  const formatDeadline = (value) =>
    new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(
      value,
    )
  const advisingDeadline = formatDeadline(term.advisingDeadline)
  const swapDeadline = formatDeadline(term.swapDeadline)
  const draftCourses = Object.keys(offerings.winterDrafts)
  const notes = [
    ...normalStudents.flatMap((student) => [
      note(
        student,
        NOTIFICATION_TYPES.SCHEDULE_PROCESSED,
        'Your schedule is ready',
        `Your ${termName} schedule for group ${student.studyGroup} is available.`,
        '/my-schedule',
        '2026-09-15T09:00:00',
        true,
      ),
      note(
        student,
        NOTIFICATION_TYPES.GENERAL,
        `Swap requests close on ${swapDeadline}`,
        'After the deadline you can no longer request a whole-schedule swap.',
        '/schedule-swap',
        '2026-09-28T09:00:00',
      ),
    ]),
    note(
      ahmed,
      NOTIFICATION_TYPES.SCHEDULE_PROCESSED,
      'Your schedule was processed',
      `Your ${termName} schedule is final. You can now view and download it.`,
      '/my-schedule',
      '2026-09-24T14:00:00',
    ),
    note(
      ali,
      NOTIFICATION_TYPES.SCHEDULE_READY_FOR_REVIEW,
      'Your schedule is ready for review',
      `Your advisor finished your ${termName} schedule. Review it before ${advisingDeadline}.`,
      '/my-schedule',
      '2026-09-26T11:00:00',
    ),
    note(
      karim,
      NOTIFICATION_TYPES.SCHEDULE_PROCESSED,
      'Your schedule was processed',
      `Your ${termName} schedule is final.`,
      '/my-schedule',
      '2026-09-20T13:00:00',
      true,
    ),
    note(
      karim,
      NOTIFICATION_TYPES.SCHEDULE_REOPENED,
      'Your schedule was reopened',
      'Reason: lab group clashes with a first-makeup exam. It will be visible again once it is ready for review.',
      '/my-schedule',
      '2026-09-27T10:15:00',
    ),
    ...advisingStudents
      .slice(4)
      .map((student) =>
        note(
          student,
          NOTIFICATION_TYPES.GENERAL,
          'Submit your scheduling preferences',
          `Tell your advisor your preferred days and times for ${termName} before ${advisingDeadline}.`,
          '/preferences',
          '2026-09-20T09:00:00',
        ),
      ),
    ...advisingStudents
      .filter((student) => student.assignedAdvisor)
      .map((student, index) =>
        note(
          advisors.find((a) => a._id.equals(student.assignedAdvisor)),
          NOTIFICATION_TYPES.STUDENT_ASSIGNED,
          'New advising student',
          `${student.fullName} (${student.studentId}) was assigned to you.`,
          `/students/${student._id}`,
          '2026-09-14T12:00:00',
          index % 2 === 0,
        ),
      ),
    note(
      coordinator,
      NOTIFICATION_TYPES.ACTION_REQUIRED,
      '2 advising students have no advisor',
      'Assign an advisor so their schedules can be prepared.',
      '/students',
      '2026-09-22T09:00:00',
    ),
    note(
      coordinator,
      NOTIFICATION_TYPES.DEADLINE_REMINDER,
      `Advising deadline on ${advisingDeadline}`,
      '8 active advising students have no processed schedule yet.',
      '/students',
      '2026-09-28T09:00:00',
    ),
    note(
      administrator,
      NOTIFICATION_TYPES.ACTION_REQUIRED,
      `${draftCourses.length} draft course offerings`,
      `${draftCourses.join(' and ')} are not published for ${termName}.`,
      '/course-offerings',
      '2026-09-10T09:00:00',
    ),
    note(
      administrator,
      NOTIFICATION_TYPES.GENERAL,
      `${termName} is set up`,
      'Term dates and semester 3, 5, 7 and 9 offerings are published.',
      '/terms',
      '2026-09-05T09:00:00',
      true,
    ),
  ]
  await saveWithDates(Notification, notes)

  await seedSprint2Requests({
    coordinator,
    advisingStudents,
    normalStudents,
    advisingSchedules,
    terms,
    courses,
  })

  // Everything created above, for seed/modules/* to build on.
  return {
    users,
    terms,
    courses,
    offerings,
    templates,
    schedules: advisingSchedules,
    wallets,
  }
}
