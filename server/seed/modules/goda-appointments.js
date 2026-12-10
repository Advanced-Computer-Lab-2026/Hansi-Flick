import {
  ACADEMIC_STANDING,
  APPOINTMENT_STATUS,
  APPOINTMENT_TOPICS,
  DAYS,
  REFERENCE_PREFIXES,
  ROLES,
} from '../../constants/index.js'
import { AdvisorAvailability, Appointment, Term, User } from '../../models/index.js'
import { buildTimes, cairoNow } from '../../services/appointments.service.js'
import { getBusyTimes, isTeachingDay, isoDate, toDay } from '../../services/free-time.service.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Goda. Sprint 3 feature 3 (advising appointments), in both seed modes.
//
// - Every advisor gets weekly meeting times and an office.
// - Rania Fathy (the advisor login the seed prints) gets a history with three of her
//   students: a completed meeting with notes and action items, a cancelled one and
//   an upcoming one, plus a past meeting still waiting for the Advisor's notes. Dates are relative to the day the seed runs, so the demo always
//   has a past and a future. Her first student on probation gets only the completed
//   meeting, so the demo can book a new one live.

const DAY_MS = 24 * 60 * 60 * 1000
const OFFICES = ['C3.201', 'C3.204', 'C7.110', 'C7.112', 'B4.105']
const TEACHING_DAYS = [
  DAYS.SATURDAY,
  DAYS.SUNDAY,
  DAYS.MONDAY,
  DAYS.TUESDAY,
  DAYS.WEDNESDAY,
  DAYS.THURSDAY,
]

// Rania meets every teaching day, so there is always a time to book in the demo.
const RANIA_WINDOWS = TEACHING_DAYS.flatMap((day) => [
  { day, startTime: '09:00', endTime: '12:00' },
  { day, startTime: '13:30', endTime: '16:00' },
])
const otherWindows = (index) =>
  [TEACHING_DAYS[index % 6], TEACHING_DAYS[(index + 2) % 6], TEACHING_DAYS[(index + 4) % 6]].map(
    (day) => ({ day, startTime: '10:00', endTime: '12:00' }),
  )

// The nearest teaching day before (step -1) or after (step 1) today, `skip` days in.
function teachingDayFrom(term, today, step, skip = 0) {
  let found = 0
  for (let offset = step; Math.abs(offset) <= 40; offset += step) {
    const day = new Date(toDay(today).getTime() + offset * DAY_MS)
    if (isTeachingDay(day, term) && found++ === skip) return day
  }
  return null
}

export default async function seedAppointments() {
  const advisors = await User.find({ role: ROLES.ADVISOR, inAdvisingSystem: { $ne: false } })
    .sort({ fullName: 1 })
    .lean()
  const rania = advisors.find((advisor) => advisor.email.startsWith('rania.fathy'))

  const availabilities = await AdvisorAvailability.create(
    advisors.map((advisor, index) => ({
      advisor: advisor._id,
      windows: advisor === rania ? RANIA_WINDOWS : otherWindows(index),
      appointmentLength: 20,
      office: OFFICES[index % OFFICES.length],
    })),
  )
  if (!rania) return

  const term = await Term.findCurrent()
  const today = cairoNow().date
  const availability = availabilities.find((a) => a.advisor.equals(rania._id))
  const students = await User.find({ role: ROLES.ADVISING_STUDENT, assignedAdvisor: rania._id })
    .sort({ fullName: 1 })
    .lean()
  // Real-looking students first (firstname.lastname@), not the Postman test fixtures.
  const isPerson = (s) => /^[a-z]+\.[a-z]+@/.test(s.email) && !s.email.startsWith('layal.')
  const people = students.filter(isPerson)
  const probation = people.find((s) => s.academicStanding === ACADEMIC_STANDING.PROBATION)
  const others = people.filter((s) => s !== probation)
  const busy = await getBusyTimes(
    people.map((s) => s._id),
    term,
  )
  const taken = []

  // The first free time of Rania's on that day for that student.
  async function create(student, day, fields, actions) {
    if (!student || !day) return null
    const [time] = buildTimes({
      availability,
      days: [day],
      advisorHeld: taken,
      studentBusy: busy.get(String(student._id)) ?? [],
      term,
      now: { date: isoDate(day), time: '00:00' },
    }).filter((t) => t.available)
    if (!time) return null
    taken.push(time)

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
      ...fields,
    })
    appointment.changeStatus(APPOINTMENT_STATUS.BOOKED, student)
    actions?.(appointment)
    await appointment.save()
    return appointment
  }

  const lastWeek = teachingDayFrom(term, today, -1, 4)
  const yesterday = teachingDayFrom(term, today, -1)
  const twoDaysAgo = teachingDayFrom(term, today, -1, 1)
  const nextDay = teachingDayFrom(term, today, 1, 1)

  // Completed, with notes and action items (the probation student's history).
  await create(
    probation ?? others[0],
    lastWeek,
    {
      topic: APPOINTMENT_TOPICS.PROBATION,
      studentNote: 'I want to understand what I need to get off probation.',
      notes:
        'Went through last term: two weak courses pulled the GPA above 3.70. Agreed to focus on the retake and to keep the load light this term.',
      actionItems: [
        {
          text: 'Review the retake course material before week 10',
          done: true,
          doneAt: new Date(),
        },
        { text: 'Try the what-if planner with realistic grades' },
        { text: 'Book a follow-up meeting before the advising deadline' },
      ],
    },
    (appointment) => appointment.changeStatus(APPOINTMENT_STATUS.COMPLETED, rania),
  )

  // Cancelled by the advisor.
  await create(
    others[0],
    yesterday,
    {
      topic: APPOINTMENT_TOPICS.SCHEDULE,
      cancelReason: 'Faculty meeting moved to this time. Please book another slot.',
    },
    (appointment) =>
      appointment.changeStatus(APPOINTMENT_STATUS.CANCELLED, rania, appointment.cancelReason),
  )

  // Held but still booked: the Advisor hasn't added notes yet (the demo adds them).
  await create(others[2] ?? others[0], twoDaysAgo, {
    topic: APPOINTMENT_TOPICS.EXTRA_HOURS,
    studentNote: 'Can I take an extra course next term?',
  })

  // Upcoming.
  await create(others[1] ?? others[0], nextDay, {
    topic: APPOINTMENT_TOPICS.GRADUATION,
    studentNote: 'Questions about which electives keep me on track to graduate on time.',
  })
}
