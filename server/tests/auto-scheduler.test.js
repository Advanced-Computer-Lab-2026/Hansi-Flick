import assert from 'node:assert/strict'
import dns from 'node:dns'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import {
  COURSE_TYPES,
  DAYS,
  PREFERENCE_CATEGORIES,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
  SLOT_TYPES,
  meetingsClash,
} from '../constants/index.js'
import {
  Course,
  CourseOffering,
  Preference,
  Slot,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'

// Owner: Goda. Sprint 3 feature 4 (preference-aware auto-scheduler), end to end over
// HTTP against an isolated database: who may use it, that options respect seats,
// lecture groups, clashes and preferences, and that applying is all-or-nothing.

if (!process.env.TEST_MONGO_URI)
  throw new Error('Set TEST_MONGO_URI to an isolated replica-set MongoDB server')
process.env.MONGO_URI = process.env.TEST_MONGO_URI
process.env.MONGO_DB = 'acl_requirement_tests'
process.env.JWT_SECRET = 'isolated-requirement-regression-tests'
process.env.NODE_ENV = 'test'
const { default: app } = await import('../app.js')

const { LECTURE, TUTORIAL } = SLOT_TYPES
const TIMES = [
  null,
  ['08:15', '09:45'],
  ['10:00', '11:30'],
  ['11:45', '13:15'],
  ['13:45', '15:15'],
  ['15:45', '17:15'],
]
let roomNumber = 100

// Same fallback as config/db.js: some networks reject Node's mongodb+srv lookup, so
// retry once through public DNS.
async function connect(dbName) {
  try {
    await mongoose.connect(process.env.TEST_MONGO_URI, { dbName })
  } catch (error) {
    if (!/querySrv|queryTxt/.test(error?.message ?? '')) throw error
    dns.setServers(['1.1.1.1', '8.8.8.8'])
    await mongoose.connect(process.env.TEST_MONGO_URI, { dbName })
  }
}

async function withFixture(run) {
  // Atlas allows database names of at most 38 bytes.
  const dbName = `acl_req_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`
  let server
  try {
    await connect(dbName)
    const user = (fullName, role, extra = {}) =>
      new User({
        fullName,
        role,
        email: `${fullName.toLowerCase().replaceAll(' ', '.')}@${role === ROLES.ADVISING_STUDENT ? 'student.' : ''}guc.edu.eg`,
        passwordHash: 'test',
        ...extra,
      }).save()
    const advisor = await user('Advisor One', ROLES.ADVISOR)
    const otherAdvisor = await user('Advisor Two', ROLES.ADVISOR)
    const coordinator = await user('Coordinator', ROLES.COORDINATOR)
    const student = await user('Student One', ROLES.ADVISING_STUDENT, {
      studentId: '99-9301',
      major: 'CSEN',
      currentSemester: 7,
      gpa: 2,
      assignedAdvisor: advisor._id,
    })

    const now = Date.now()
    const day = 24 * 60 * 60 * 1000
    const year = new Date().getFullYear()
    const term = await new Term({
      season: SEASONS.WINTER,
      academicYear: `${year}/${year + 1}`,
      termStart: new Date(now - 30 * day),
      termEnd: new Date(now + 60 * day),
      teachingStart: new Date(now - 30 * day),
      teachingEnd: new Date(now + 60 * day),
      advisingDeadline: new Date(now - 30 * day),
      swapDeadline: new Date(now - 30 * day),
    }).save()

    const makeCourse = async (code, hours) => {
      const course = await new Course({
        code,
        name: `Course ${code}`,
        creditHours: 4,
        courseType: COURSE_TYPES.CORE,
        curriculum: [{ major: 'CSEN', semester: 7 }],
        offeringSeasons: [SEASONS.WINTER],
        ...hours,
      }).save()
      const offering = await new CourseOffering({
        course: course._id,
        term: term._id,
        major: 'CSEN',
        semester: 7,
        publicationStatus: PUBLICATION_STATUS.PUBLISHED,
      }).save()
      return { course, offering }
    }
    const makeSlot = (offering, slotType, groupNumber, meetingDay, time, extra = {}) =>
      new Slot({
        offering: offering._id,
        term: term._id,
        slotType,
        groupNumber,
        meetings: [
          {
            day: meetingDay,
            startTime: TIMES[time][0],
            endTime: TIMES[time][1],
            room: `C${roomNumber++}`,
          },
        ],
        maxCapacity: 10,
        ...extra,
      }).save()

    // Course A: lecture + tutorial. Lecture 1 (Sunday) with tutorials 1 and 2;
    // lecture 2 (Thursday) with tutorial 3. Tutorial 4 is full.
    const a = await makeCourse('AUTO 701', { lectureHours: 2, tutorialHours: 2, labHours: 0 })
    const aSlots = {
      lecture1: await makeSlot(a.offering, LECTURE, 1, DAYS.SUNDAY, 1),
      lecture2: await makeSlot(a.offering, LECTURE, 2, DAYS.THURSDAY, 1),
      tutorial1: await makeSlot(a.offering, TUTORIAL, 1, DAYS.SUNDAY, 2, { lectureGroup: 1 }),
      tutorial2: await makeSlot(a.offering, TUTORIAL, 2, DAYS.MONDAY, 2, { lectureGroup: 1 }),
      tutorial3: await makeSlot(a.offering, TUTORIAL, 3, DAYS.THURSDAY, 2, { lectureGroup: 2 }),
      tutorial4: await makeSlot(a.offering, TUTORIAL, 4, DAYS.TUESDAY, 4, {
        lectureGroup: 1,
        maxCapacity: 1,
        assignedCount: 1,
      }),
    }
    // Course B: lecture only. Lecture 1 clashes with course A's lecture 1.
    const b = await makeCourse('AUTO 702', { lectureHours: 2, tutorialHours: 0, labHours: 0 })
    const bSlots = {
      lecture1: await makeSlot(b.offering, LECTURE, 1, DAYS.SUNDAY, 1),
      lecture2: await makeSlot(b.offering, LECTURE, 2, DAYS.TUESDAY, 3),
    }

    const schedule = await new StudentSchedule({
      student: student._id,
      term: term._id,
      status: SCHEDULE_STATUS.DRAFT,
      entries: [a, b].map(({ course, offering }) => ({
        course: course._id,
        offering: offering._id,
        slots: [],
        isMandatory: true,
      })),
    }).save()

    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = `http://127.0.0.1:${server.address().port}/api`
    const call = async (who, method, path, body, expected = 200) => {
      const response = await fetch(origin + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Cookie: `token=${jwt.sign({ sub: String(who._id) }, process.env.JWT_SECRET)}`,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const result = await response.json()
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`)
      return result
    }
    const base = `/slot-assignments/${student._id}`
    const toPicks = (option) =>
      option.picks.map((pick) => ({
        courseId: pick.courseId,
        slotIds: pick.slots.map((slot) => slot._id),
      }))
    const seats = async () =>
      Object.fromEntries(
        (await Slot.find().select('assignedCount').lean()).map((s) => [
          String(s._id),
          s.assignedCount,
        ]),
      )

    await run({
      advisor,
      otherAdvisor,
      coordinator,
      student,
      term,
      a,
      b,
      aSlots,
      bSlots,
      schedule,
      call,
      base,
      toPicks,
      seats,
    })
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    // Always disconnect, even if dropping fails, so the next test and the process
    // aren't left holding this connection.
    try {
      if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase()
    } finally {
      await mongoose.disconnect()
    }
  }
}

const preferThursdayOff = (f) =>
  new Preference({
    student: f.student._id,
    term: f.term._id,
    desiredDaysOff: [DAYS.THURSDAY],
    priorities: [PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF],
  }).save()

test('Auto-scheduler: only the assigned Advisor or a Coordinator may use it', () =>
  withFixture(async (f) => {
    await f.call(f.student, 'GET', `${f.base}/auto-options`, undefined, 403)
    await f.call(f.otherAdvisor, 'GET', `${f.base}/auto-options`, undefined, 403)
    await f.call(f.otherAdvisor, 'POST', `${f.base}/auto-assign`, { picks: [] }, 403)
    await f.call(f.coordinator, 'GET', `${f.base}/auto-options`)
    await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
  }))

test('Auto-scheduler: options are clash-free, seat-checked, lecture-group consistent and ranked by preference', () =>
  withFixture(async (f) => {
    await preferThursdayOff(f)
    const { data } = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    assert.equal(data.preference.submitted, true)
    assert.ok(data.options.length >= 2)
    const scores = data.options.map((o) => o.score)
    assert.deepEqual(
      scores,
      [...scores].sort((x, y) => y - x),
    )

    const best = data.options[0]
    assert.equal(best.score, 100)
    assert.ok(best.daysOff.includes(DAYS.THURSDAY))
    assert.deepEqual(best.reasons, [
      { category: PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF, met: true, text: 'Thursday off' },
    ])

    const full = String(f.aSlots.tutorial4._id)
    for (const option of data.options) {
      assert.deepEqual(option.unplaced, [])
      const slots = option.picks.flatMap((p) => p.slots)
      assert.ok(!slots.some((s) => s._id === full), 'never uses a full group')
      const tutorial = slots.find((s) => s.slotType === TUTORIAL)
      const lecture = option.picks
        .find((p) => p.code === 'AUTO 701')
        .slots.find((s) => s.slotType === LECTURE)
      assert.equal(tutorial.lectureGroup, lecture.groupNumber, 'tutorial matches its lecture')
      const meetings = slots.flatMap((s) => s.meetings)
      meetings.forEach((m, i) =>
        meetings.slice(i + 1).forEach((n) => assert.equal(meetingsClash(m, n), false)),
      )
    }
  }))

test('Auto-scheduler: without preferences the options with fewer days on campus come first', () =>
  withFixture(async (f) => {
    const { data } = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    assert.equal(data.preference.submitted, false)
    assert.ok(data.options.every((o) => o.score === null && o.reasons.length === 0))
    const days = data.options.map((o) => o.daysOnCampus.length)
    assert.deepEqual(
      days,
      [...days].sort((x, y) => x - y),
    )
  }))

test('Auto-scheduler: applying assigns every slot and takes one seat each', () =>
  withFixture(async (f) => {
    await preferThursdayOff(f)
    const { data } = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    const picks = f.toPicks(data.options[0])
    const before = await f.seats()
    const applied = await f.call(f.advisor, 'POST', `${f.base}/auto-assign`, { picks })
    assert.equal(applied.message, '3 slots assigned')
    assert.ok(applied.data.courses.every((c) => c.missingTypes.length === 0))

    const after = await f.seats()
    for (const id of picks.flatMap((p) => p.slotIds)) assert.equal(after[id], before[id] + 1)
    const schedule = await StudentSchedule.findById(f.schedule._id).lean()
    assert.deepEqual(
      schedule.entries.flatMap((e) => e.slots.map(String)).sort(),
      picks.flatMap((p) => p.slotIds).sort(),
    )
    // Nothing is left to auto-assign, and the same option can't be applied twice.
    await f.call(f.advisor, 'GET', `${f.base}/auto-options`, undefined, 409)
    await f.call(f.advisor, 'POST', `${f.base}/auto-assign`, { picks }, 409)
  }))

test('Auto-scheduler: if a seat is taken after the options were shown, nothing is applied', () =>
  withFixture(async (f) => {
    await preferThursdayOff(f)
    const { data } = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    const picks = f.toPicks(data.options[0])
    // Someone takes the last seat of the chosen tutorial (course A is applied first).
    const tutorialId = data.options[0].picks
      .flatMap((p) => p.slots)
      .find((s) => s.slotType === TUTORIAL)._id
    await Slot.updateOne({ _id: tutorialId }, { $set: { maxCapacity: 1, assignedCount: 1 } })
    const before = await f.seats()

    const result = await f.call(f.advisor, 'POST', `${f.base}/auto-assign`, { picks }, 409)
    assert.match(result.message, /no seats left/)
    assert.deepEqual(await f.seats(), before, 'no seat changed')
    const schedule = await StudentSchedule.findById(f.schedule._id).lean()
    assert.ok(
      schedule.entries.every((e) => e.slots.length === 0),
      'no slot assigned',
    )
  }))

test('Auto-scheduler: a changed draft, a foreign slot or a clash are refused without changes', () =>
  withFixture(async (f) => {
    await preferThursdayOff(f)
    const { data } = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    const picks = f.toPicks(data.options[0])
    const courseA = String(f.a.course._id)
    const courseB = String(f.b.course._id)

    // A slot of another course.
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      { picks: [{ courseId: courseA, slotIds: [String(f.bSlots.lecture2._id)] }] },
      400,
    )
    // No slots for a course, or two tutorials for one course.
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      { picks: [{ courseId: courseA, slotIds: [] }] },
      400,
    )
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      {
        picks: [
          {
            courseId: courseA,
            slotIds: [String(f.aSlots.tutorial1._id), String(f.aSlots.tutorial2._id)],
          },
        ],
      },
      400,
    )
    // Two picks that clash with each other: course A lecture 1 and course B lecture 1.
    const before = await f.seats()
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      {
        picks: [
          {
            courseId: courseA,
            slotIds: [String(f.aSlots.lecture1._id), String(f.aSlots.tutorial1._id)],
          },
          { courseId: courseB, slotIds: [String(f.bSlots.lecture1._id)] },
        ],
      },
      409,
    )
    assert.deepEqual(await f.seats(), before, 'the first course was rolled back too')

    // A tutorial that doesn't belong to the chosen lecture.
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      {
        picks: [
          {
            courseId: courseA,
            slotIds: [String(f.aSlots.lecture2._id), String(f.aSlots.tutorial1._id)],
          },
        ],
      },
      409,
    )

    // The draft changed: course B was assigned by hand in the meantime.
    await f.call(f.advisor, 'POST', `${f.base}/courses/${courseB}/slots`, {
      slots: [String(f.bSlots.lecture2._id)],
    })
    await f.call(f.advisor, 'POST', `${f.base}/auto-assign`, { picks }, 409)
    const schedule = await StudentSchedule.findById(f.schedule._id).lean()
    assert.equal(schedule.entries.find((e) => String(e.course) === courseA).slots.length, 0)

    // Options now only cover course A.
    const fresh = await f.call(f.advisor, 'GET', `${f.base}/auto-options`)
    assert.deepEqual(
      fresh.data.courses.map((c) => c.code),
      ['AUTO 701'],
    )
  }))

test('Auto-scheduler: only a draft can be auto-assigned', () =>
  withFixture(async (f) => {
    await StudentSchedule.updateOne(
      { _id: f.schedule._id },
      { $set: { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW } },
    )
    await f.call(f.advisor, 'GET', `${f.base}/auto-options`, undefined, 409)
    await f.call(
      f.advisor,
      'POST',
      `${f.base}/auto-assign`,
      { picks: [{ courseId: String(f.b.course._id), slotIds: [String(f.bSlots.lecture2._id)] }] },
      409,
    )
  }))
