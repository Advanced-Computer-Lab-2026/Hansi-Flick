import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose from 'mongoose'
import { readProcessing, transitionSchedule } from './schedule-processing.service.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Notification,
  ScheduleActivity,
  Slot,
  SlotChangeRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import {
  COURSE_TYPES,
  DAYS,
  MAJORS,
  NOTIFICATION_TYPES,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SLOT_TYPES,
  TIME_SLOTS,
  MEETING_FREQUENCIES,
  SLOT_CHANGE_STATUS,
} from '../constants/index.js'

const id = () => String(new mongoose.Types.ObjectId())
function query(value) {
  return {
    session: () => query(value),
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  }
}
function fixture(t) {
  const staff = {
    _id: id(),
    role: ROLES.COORDINATOR,
    fullName: 'Test coordinator',
    email: 'coordinator@guc.edu.eg',
  }
  const student = {
    _id: id(),
    role: ROLES.ADVISING_STUDENT,
    assignedAdvisor: id(),
    major: MAJORS.CSEN,
    currentSemester: 5,
    gpa: 2,
    fullName: 'Test student',
    studentId: '79-82001',
  }
  const term = {
    _id: id(),
    season: 'winter',
    academicYear: '2026/2027',
    increment() {},
    async save() {},
  }
  const course = {
    _id: id(),
    code: 'CSEN 301',
    name: 'Test course',
    creditHours: 4,
    courseType: COURSE_TYPES.CORE,
    lectureHours: 2,
    tutorialHours: 0,
    labHours: 0,
    curriculum: [{ major: MAJORS.CSEN, semester: 3 }],
    offeringSeasons: ['winter'],
    prerequisites: [],
  }
  const offering = {
    _id: id(),
    course: course._id,
    term: term._id,
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
  }
  const slot = {
    _id: id(),
    offering: offering._id,
    term: term._id,
    slotType: SLOT_TYPES.LECTURE,
    groupNumber: 1,
    assignedCount: 1,
    maxCapacity: 1,
    meetings: [
      { day: DAYS.SUNDAY, ...TIME_SLOTS[0], room: 'C7.1', frequency: MEETING_FREQUENCIES.WEEKLY },
    ],
    increment() {},
    async save() {},
  }
  const schedule = {
    _id: id(),
    student: student._id,
    term: term._id,
    status: SCHEDULE_STATUS.DRAFT,
    version: 1,
    __v: 0,
    updatedAt: new Date(),
    entries: [
      { course: course._id, offering: offering._id, slots: [slot._id], isMandatory: false },
    ],
    increment() {
      this.__v += 1
    },
    async save() {
      this.updatedAt = new Date()
      return this
    },
  }
  const pending = [],
    history = [],
    notifications = []
  t.mock.method(User, 'findOne', () => query(student))
  t.mock.method(Term, 'findById', () => query(term))
  t.mock.method(Term, 'findCurrent', async () => term)
  t.mock.method(StudentSchedule, 'findOne', () => query(schedule))
  t.mock.method(Course, 'find', () => query([course]))
  t.mock.method(CourseOffering, 'find', () => query([offering]))
  t.mock.method(Slot, 'find', () => query([slot]))
  t.mock.method(Slot, 'findById', () => query(slot))
  t.mock.method(AcademicRecord, 'find', () => query([]))
  t.mock.method(MandatoryRemovalRequest, 'find', () => query([]))
  t.mock.method(ExtraHoursRequest, 'find', () => query([]))
  t.mock.method(SlotChangeRequest, 'find', () => query(pending))
  t.mock.method(StudentSchedule, 'aggregate', () =>
    query([{ _id: slot._id, students: [student._id] }]),
  )
  t.mock.method(ScheduleActivity, 'create', async (entries) => {
    history.push(...entries)
    return entries
  })
  t.mock.method(Notification, 'create', async (entries) => {
    notifications.push(...entries)
    return entries
  })
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(work) {
      const before = Object.fromEntries(
        Object.entries(schedule).filter(([, value]) => typeof value !== 'function'),
      )
      const oldHistory = history.length,
        oldNotifications = notifications.length
      try {
        await work()
      } catch (error) {
        for (const key of Object.keys(schedule))
          if (typeof schedule[key] !== 'function') delete schedule[key]
        Object.assign(schedule, before)
        history.length = oldHistory
        notifications.length = oldNotifications
        throw error
      }
    },
    async endSession() {},
  }))
  const read = () => readProcessing(staff, student._id, term._id)
  const change = async (action, values = {}, actor = staff) =>
    transitionSchedule(actor, student._id, action, {
      term: term._id,
      revision: (await read()).revision,
      ...values,
    })
  return {
    staff,
    student,
    term,
    course,
    offering,
    slot,
    schedule,
    pending,
    history,
    notifications,
    read,
    change,
  }
}

test('80/81/82: review, process and reopen update statuses, versions, history and notifications without changing seats', async (t) => {
  const f = fixture(t)
  assert.equal((await f.read()).validation.validForReview, true)
  await f.change('ready')
  assert.equal(f.schedule.status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
  assert.equal(f.schedule.version, 1)
  assert.equal(f.history.length, 0)
  await f.change('process')
  assert.equal(f.schedule.status, SCHEDULE_STATUS.PROCESSED)
  assert.equal(f.schedule.version, 2)
  await f.change('reopen', { reason: ' Correct tutorial ' })
  assert.equal(f.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.equal(f.schedule.version, 3)
  assert.equal(f.schedule.reopenReason, 'Correct tutorial')
  assert.equal(f.history.length, 2)
  assert.equal(f.history[1].staff.email, f.staff.email)
  assert.equal(f.history[1].reason, 'Correct tutorial')
  assert.deepEqual(
    f.notifications.map((n) => n.type),
    [
      NOTIFICATION_TYPES.SCHEDULE_READY_FOR_REVIEW,
      NOTIFICATION_TYPES.SCHEDULE_PROCESSED,
      NOTIFICATION_TYPES.SCHEDULE_REOPENED,
    ],
  )
  assert.equal(f.slot.assignedCount, 1)
  await f.change('ready')
  assert.equal(f.schedule.reopenedAt, undefined)
  assert.equal(f.history[1].reason, 'Correct tutorial')
})

test('ready and process revalidate and reject missing or newly unpublished selections', async (t) => {
  const f = fixture(t)
  f.course.tutorialHours = 2
  await assert.rejects(
    f.change('ready'),
    (error) =>
      error.statusCode === 409 && error.errors.some((issue) => issue.code === 'requiredSlot'),
  )
  f.course.tutorialHours = 0
  await f.change('ready')
  f.offering.publicationStatus = PUBLICATION_STATUS.DRAFT
  await assert.rejects(f.change('process'), (error) => error.statusCode === 409)
  assert.equal(f.history.length, 0)
})

test('pending slot requests block processing, and a draft cannot skip review', async (t) => {
  const f = fixture(t)
  await assert.rejects(f.change('process'), (error) => error.statusCode === 409)
  await f.change('ready')
  f.pending.push({ status: SLOT_CHANGE_STATUS.PENDING })
  await assert.rejects(
    f.change('process'),
    (error) =>
      error.statusCode === 409 && error.errors.some((issue) => issue.code === 'pendingSlotChange'),
  )
  assert.equal(f.schedule.status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
})

test('stale and repeated actions cannot duplicate activity or notifications', async (t) => {
  const f = fixture(t),
    initial = await f.read()
  await f.change('ready')
  await assert.rejects(
    transitionSchedule(f.staff, f.student._id, 'ready', {
      term: f.term._id,
      revision: initial.revision,
    }),
    (error) => error.statusCode === 409,
  )
  await assert.rejects(f.change('ready'), (error) => error.statusCode === 409)
  assert.equal(f.notifications.length, 1)
})

test('audit or notification failure rolls back the entire transition', async (t) => {
  const f = fixture(t)
  await f.change('ready')
  t.mock.method(Notification, 'create', async () => {
    throw new Error('Notification unavailable')
  })
  await assert.rejects(f.change('process'), /Notification unavailable/)
  assert.equal(f.schedule.status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
  assert.equal(f.schedule.version, 1)
  assert.equal(f.history.length, 0)
  assert.equal(f.notifications.length, 1)
})

test('only the assigned Advisor or Coordinator can act, and reopening requires a bounded reason', async (t) => {
  const f = fixture(t)
  await assert.rejects(
    f.change('ready', {}, { ...f.staff, role: ROLES.ADMINISTRATOR }),
    (error) => error.statusCode === 403,
  )
  await assert.rejects(
    f.change('ready', {}, { ...f.staff, role: ROLES.ADVISOR }),
    (error) => error.statusCode === 403,
  )
  await assert.rejects(
    f.change(
      'ready',
      {},
      { ...f.staff, role: ROLES.ADVISOR, _id: f.student.assignedAdvisor, inAdvisingSystem: false },
    ),
    (error) => error.statusCode === 403,
  )
  await f.change('ready', {}, { ...f.staff, role: ROLES.ADVISOR, _id: f.student.assignedAdvisor })
  await f.change('process')
  for (const reason of [undefined, '', ' ', 'a'.repeat(1001)])
    await assert.rejects(f.change('reopen', { reason }), (error) => error.statusCode === 400)
  assert.equal(f.schedule.status, SCHEDULE_STATUS.PROCESSED)
})
