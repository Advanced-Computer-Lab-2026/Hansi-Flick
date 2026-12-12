import {
  ACADEMIC_STANDING,
  ADVISING_REASONS,
  APPOINTMENT_STATUS,
  APPOINTMENT_TOPICS,
  DAYS,
  EMAIL_DOMAINS,
  MAJORS,
  PREFERENCE_CATEGORIES,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
  REFERENCE_PREFIXES,
  ROLES,
  SCHEDULE_STATUS,
} from '../../constants/index.js'
import {
  AdvisorAvailability,
  Appointment,
  Course,
  CourseOffering,
  Preference,
  RecoveryPlan,
  StudentSchedule,
  User,
  Wallet,
} from '../../models/index.js'
import { buildTimes, cairoNow } from '../../services/appointments.service.js'
import { isTeachingDay, isoDate, toDay } from '../../services/free-time.service.js'
import { nextReference } from '../../utils/next-reference.js'
import { cloneRecords } from './eval-demo.js'

// Owner: Goda. Extra Sprint 3 demo data, in both seed modes, so every feature can be
// shown live more than once (a live booking or plan uses its example up). Dates are
// relative to the day the seed runs.
//
// - Three more students like Ahmed Hossam (Rania Fathy's, on probation, CSEN 601
//   failed, his timetable): each can book a meeting, try the What-if planner and get
//   a new recovery plan live. Their classes block some meeting times, so "Show
//   unavailable times and why" has reasons to show.
// - Two more auto-scheduler drafts: Laila Samir (on probation, with an active
//   recovery plan, so the plan opens beside the timetable) and Karim Mansour (two
//   courses whose only lectures clash, so one is left out).
// - Two meetings on the last teaching day, still waiting for the Advisor's notes, so
//   "Save and mark as done" works live.
// - A list of the demo logins, printed by the seed.

const DAY_MS = 24 * 60 * 60 * 1000

const AHMED_LIKE = [
  { fullName: 'Omar Tarek', email: 'omar.tarek', studentId: '58-17221' },
  { fullName: 'Salma Hany', email: 'salma.hany', studentId: '58-17222' },
  { fullName: 'Youssef Adel', email: 'youssef.adel', studentId: '58-17223' },
]

function teachingDayFrom(term, today, step, skip = 0) {
  let found = 0
  for (let offset = step; Math.abs(offset) <= 40; offset += step) {
    const day = new Date(toDay(today).getTime() + offset * DAY_MS)
    if (isTeachingDay(day, term) && found++ === skip) return day
  }
  return null
}

async function offeringOf(term, code) {
  const course = await Course.findOne({ code }).lean()
  if (!course) return null
  return CourseOffering.findOne({ term: term._id, course: course._id }).lean()
}

async function draftEntries(term, codes) {
  const entries = []
  for (const code of codes) {
    const offering = await offeringOf(term, code)
    if (offering) {
      entries.push({
        course: offering.course,
        offering: offering._id,
        slots: [],
        isMandatory: false,
      })
    }
  }
  return entries
}

// A copy of Ahmed: same standing, records and (if given) timetable.
async function ahmedLike({ ahmed, passwordHash, rania, coordinator, term, person, timetable }) {
  const student = await User.create({
    fullName: person.fullName,
    email: `${person.email}${EMAIL_DOMAINS.STUDENT}`,
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    studentId: person.studentId,
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: ahmed.gpa,
    completedHours: ahmed.completedHours,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    advisingReasons: [ADVISING_REASONS.PROBATION],
    consecutiveProbationSemesters: ahmed.consecutiveProbationSemesters,
    assignedAdvisor: rania._id,
    advisorHistory: [
      { advisor: rania._id, assignedAt: new Date('2026-09-14'), assignedBy: coordinator._id },
    ],
  })
  await cloneRecords(ahmed, student)
  await Wallet.create({ student: student._id, balance: 0 })
  if (timetable) {
    // Seat counts are recounted at the end of the seed (recountSlotSeats).
    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      status: SCHEDULE_STATUS.PROCESSED,
      entries: timetable.entries.map(({ course, offering, slots, isMandatory }) => ({
        course,
        offering,
        slots,
        isMandatory,
      })),
    })
  }
  return student
}

// Meetings on the last teaching day, booked and never marked done.
async function waitingForNotes({ rania, term, students }) {
  const today = cairoNow().date
  const day = teachingDayFrom(term, today, -1)
  const availability = await AdvisorAvailability.findOne({ advisor: rania._id }).lean()
  if (!day || !availability) return
  const held = (
    await Appointment.find({
      advisor: rania._id,
      date: toDay(day),
      status: { $ne: APPOINTMENT_STATUS.CANCELLED },
    }).lean()
  ).map((a) => ({ date: isoDate(a.date), startTime: a.startTime, endTime: a.endTime }))

  const topics = [
    [APPOINTMENT_TOPICS.SCHEDULE, 'Can we go over my timetable for next term?'],
    [APPOINTMENT_TOPICS.PROBATION, 'I want to know how my recovery plan is going.'],
  ]
  for (const [index, student] of students.entries()) {
    const [time] = buildTimes({
      availability,
      days: [day],
      advisorHeld: held,
      studentBusy: [],
      term,
      now: { date: isoDate(day), time: '00:00' },
    }).filter((t) => t.available)
    if (!time) return
    held.push(time)
    const appointment = new Appointment({
      reference: await nextReference(REFERENCE_PREFIXES.APPOINTMENT),
      student: student._id,
      advisor: rania._id,
      term: term._id,
      date: toDay(time.date),
      day: time.day,
      startTime: time.startTime,
      endTime: time.endTime,
      office: availability.office,
      topic: topics[index % topics.length][0],
      studentNote: topics[index % topics.length][1],
    })
    appointment.changeStatus(APPOINTMENT_STATUS.BOOKED, student)
    await appointment.save()
  }
}

export default async function seedDemo(base) {
  const term = base.terms.current
  const coordinator = base.users.coordinator
  const rania = await User.findOne({ email: `rania.fathy${EMAIL_DOMAINS.STAFF}` })
  const ahmed = await User.findOne({ email: `ahmed.hossam${EMAIL_DOMAINS.STUDENT}` }).lean()
  if (!term || !coordinator || !rania || !ahmed) return
  const { passwordHash } = base.users.normalStudents[0]
  const timetable = await StudentSchedule.findOne({ student: ahmed._id, term: term._id }).lean()

  // Like Ahmed: book a meeting, try grades, get a recovery plan.
  const ahmedLikes = []
  for (const person of AHMED_LIKE) {
    ahmedLikes.push(
      await ahmedLike({ ahmed, passwordHash, rania, coordinator, term, person, timetable }),
    )
  }

  // Auto-scheduler 2: on probation, with an active recovery plan.
  const laila = await ahmedLike({
    ahmed,
    passwordHash,
    rania,
    coordinator,
    term,
    person: { fullName: 'Laila Samir', email: 'laila.samir', studentId: '58-17224' },
  })
  const lailaCodes = ['CSEN 701', 'CSEN 703', 'CSEN 704', 'DMET 502']
  const lailaEntries = await draftEntries(term, lailaCodes)
  await StudentSchedule.create({
    student: laila._id,
    term: term._id,
    status: SCHEDULE_STATUS.DRAFT,
    entries: lailaEntries,
  })
  await Preference.create({
    student: laila._id,
    term: term._id,
    desiredDaysOff: [DAYS.MONDAY],
    avoidedTimeRanges: [{ startTime: '15:45', endTime: '17:15' }],
    preferredGroups: [1],
    priorities: [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
    ],
    note: 'I work on Mondays, I prefer no late classes, and I study with friends in group 1.',
  })
  const plan = new RecoveryPlan({
    reference: await nextReference(REFERENCE_PREFIXES.RECOVERY_PLAN),
    student: laila._id,
    advisor: rania._id,
    term: term._id,
    name: 'Back under 3.70 this winter',
    targetGpa: 3.6,
    maxCreditHours: 18,
    note: 'Keep the load light and aim for a B in each course.',
    courses: lailaEntries.map(({ course }) => ({ course, targetGrade: 2.7 })),
    progress: RECOVERY_PLAN_PROGRESS.NOT_STARTED,
  })
  plan.changeStatus(RECOVERY_PLAN_STATUS.DRAFT, rania, plan.note)
  plan.changeStatus(RECOVERY_PLAN_STATUS.ACTIVE, laila)
  await plan.save()

  // Auto-scheduler 3: CSEN 501 and CSEN 914 each have one lecture, at the same time,
  // so one of them is left out of every option.
  const karim = await User.create({
    fullName: 'Karim Mansour',
    email: `karim.mansour${EMAIL_DOMAINS.STUDENT}`,
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    studentId: '55-10231',
    major: MAJORS.CSEN,
    currentSemester: 9,
    gpa: 2.45,
    completedHours: 120,
    academicStanding: ACADEMIC_STANDING.GOOD,
    advisingReasons: [ADVISING_REASONS.UNATTENDED_COURSES],
    assignedAdvisor: rania._id,
    advisorHistory: [
      { advisor: rania._id, assignedAt: new Date('2026-09-14'), assignedBy: coordinator._id },
    ],
  })
  await Wallet.create({ student: karim._id, balance: 0 })
  await StudentSchedule.create({
    student: karim._id,
    term: term._id,
    status: SCHEDULE_STATUS.DRAFT,
    entries: await draftEntries(term, ['CSEN 911', 'CSEN 913', 'CSEN 914', 'CSEN 501']),
  })
  await Preference.create({
    student: karim._id,
    term: term._id,
    desiredDaysOff: [DAYS.THURSDAY],
    avoidedTimeRanges: [{ startTime: '08:15', endTime: '09:45' }],
    preferredGroups: [1],
    priorities: [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
    ],
    note: 'Thursdays off for my bachelor project lab, and no 8:15 classes please.',
  })

  await waitingForNotes({ rania, term, students: [laila, karim] })
  const planDay = teachingDayFrom(term, cairoNow().date, 1, 1)

  const line = (role, who, email) => `  ${role.padEnd(30)} ${who.padEnd(28)} ${email}`
  console.log('\nSprint 3 demo logins (same password as below):')
  console.log(line('Advisor', 'Rania Fathy', rania.email))
  console.log(line('Coordinator', coordinator.fullName, coordinator.email))
  console.log(line('Student: book, What-if, plan', 'Ahmed Hossam', ahmed.email))
  for (const student of ahmedLikes) {
    console.log(line('Student: book, What-if, plan', student.fullName, student.email))
  }
  console.log(
    line('Auto-scheduler draft', 'Nour Saeed (58-17206)', `nour.saeed${EMAIL_DOMAINS.STUDENT}`),
  )
  console.log(line('Auto-scheduler + plan', 'Laila Samir (58-17224)', laila.email))
  console.log(line('Auto-scheduler, left out', 'Karim Mansour (55-10231)', karim.email))
  console.log(line('Off-track plan', 'student 96-96004', '(Coordinator: Recovery plans)'))
  console.log(
    line(
      'Mark meeting as done',
      'Laila and Karim',
      'Rania: Advising appointments, last teaching day',
    ),
  )
  if (planDay) {
    console.log(
      line(
        'Make-up planner',
        'CSEN 703 Lecture 1',
        `pick one day (${isoDate(planDay)}) to see who is busy`,
      ),
    )
  }
}
