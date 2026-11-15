import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../../constants/index.js'
import {
  AcademicRecord,
  Counter,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  Term,
  User,
} from '../../models/index.js'
import { getAllowance } from '../../services/advising-details.service.js'
import {
  buildCandidates,
  editBlockReason,
  getRemainingAllowance,
} from '../../services/mandatory-courses.service.js'
import seedMandatoryCourseFixtures, {
  REQ63_ADVISOR_EMAIL,
  REQ63_COORDINATOR_EMAIL,
  REQ63_NO_OFFERING_COURSE,
  REQ63_OTHER_ADVISOR_EMAIL,
  REQ63_STUDENTS,
  req63Email,
  req63Name,
} from './mohy-mandatory-courses.js'

// Req 63 (Mohy). No database: every fixture document is validated by the real schema,
// then each case is checked with the service's own pure functions.
afterEach(() => mock.restoreAll())

const HOURS = {
  'CSEN 701': 5,
  'CSEN 702': 5,
  'CSEN 703': 4,
  'DMET 502': 6,
  'CSEN 901': 4,
  'CSEN 903': 4,
  'DMET 901': 4,
  'CSEN 501': 6,
  'MATH 103': 8,
  'PHYS 1063': 5,
  'CSEN 602': 4,
}
// layal.js seeds an unpublished MATH 103 offering in the current term.
const UNPUBLISHED = ['CSEN 501', 'MATH 103']
// No offering in the (winter) term; CSEN 602 is also spring-only in the catalogue.
const NOT_OFFERED = ['PHYS 1063', 'CSEN 602']
const SPRING_ONLY = ['CSEN 602']

function stubDatabase() {
  const id = () => new mongoose.Types.ObjectId()
  const staff = {
    [REQ63_ADVISOR_EMAIL]: { _id: id(), role: ROLES.ADVISOR },
    [REQ63_OTHER_ADVISOR_EMAIL]: { _id: id(), role: ROLES.ADVISOR },
    [REQ63_COORDINATOR_EMAIL]: { _id: id(), role: ROLES.COORDINATOR },
  }
  const term = { _id: id(), season: SEASONS.WINTER }
  const courses = Object.entries(HOURS).map(([code, creditHours]) => ({
    _id: id(),
    code,
    name: `${code} name`,
    creditHours,
    offeringSeasons: SPRING_ONLY.includes(code) ? [SEASONS.SPRING] : [SEASONS.WINTER],
  }))
  const offerings = courses
    .filter((course) => !NOT_OFFERED.includes(course.code))
    .map((course) => ({
      _id: id(),
      course: course._id,
      term: term._id,
      publicationStatus: UNPUBLISHED.includes(course.code)
        ? PUBLICATION_STATUS.DRAFT
        : PUBLICATION_STATUS.PUBLISHED,
    }))
  const db = { users: new Map(), records: [], removals: [], extraHours: [], schedules: [] }
  let seq = 0
  const validated = (Model, list) => async (doc) => {
    const instance = doc instanceof Model ? doc : new Model(doc)
    await instance.validate()
    list.push(instance)
    return instance
  }
  const sameStudent = (filter) => (doc) => String(doc.student) === String(filter.student)

  mock.method(Term, 'findCurrent', async () => term)
  mock.method(User, 'findOne', async ({ email, role }) => {
    if (staff[email]) return role && role !== staff[email].role ? null : staff[email]
    return db.users.get(email) ?? null
  })
  mock.method(User, 'create', async (doc) => {
    const user = new User(doc)
    await user.validate()
    db.users.set(doc.email, user)
    return user
  })
  mock.method(Course, 'find', async () => courses)
  // The fixture-only no-offering course already exists, unless a test says otherwise.
  mock.method(Course, 'exists', async ({ code }) => courses.some((course) => course.code === code))
  mock.method(Course, 'create', async (doc) => {
    const course = new Course(doc)
    await course.validate()
    return course
  })
  mock.method(
    CourseOffering,
    'findOne',
    async (filter) =>
      offerings.find(
        (o) => String(o.course) === String(filter.course) && String(o.term) === String(filter.term),
      ) ?? null,
  )
  mock.method(Counter, 'findOneAndUpdate', () => ({ lean: async () => ({ seq: ++seq }) }))
  mock.method(AcademicRecord, 'exists', async (filter) => db.records.some(sameStudent(filter)))
  mock.method(AcademicRecord, 'create', validated(AcademicRecord, db.records))
  mock.method(MandatoryRemovalRequest, 'exists', async (filter) =>
    db.removals.some((r) => sameStudent(filter)(r) && String(r.course) === String(filter.course)),
  )
  mock.method(MandatoryRemovalRequest.prototype, 'save', async function () {
    return validated(MandatoryRemovalRequest, db.removals)(this)
  })
  mock.method(
    ExtraHoursRequest,
    'findOne',
    async (filter) =>
      db.extraHours.find(
        (r) =>
          sameStudent(filter)(r) &&
          r.items.some((item) => String(item.course) === String(filter['items.course'])),
      ) ?? null,
  )
  mock.method(ExtraHoursRequest.prototype, 'save', async function () {
    return validated(ExtraHoursRequest, db.extraHours)(this)
  })
  mock.method(StudentSchedule, 'exists', async (filter) => db.schedules.some(sameStudent(filter)))
  mock.method(StudentSchedule, 'create', validated(StudentSchedule, db.schedules))
  return { db, staff, term, courses, offerings }
}

// The service's view of one seeded student, built from the stub database.
function viewOf(stub, spec) {
  const { db, courses, offerings, staff } = stub
  const student = db.users.get(req63Email(spec.label))
  const byId = new Map(courses.map((course) => [String(course._id), course]))
  const mine = (list) => list.filter((doc) => String(doc.student) === String(student._id))
  const records = mine(db.records).map((r) => ({
    ...r.toObject(),
    course: byId.get(String(r.course)),
  }))
  const schedule = mine(db.schedules)[0] ?? null
  const entries = (schedule?.entries ?? []).map((e) => ({
    ...e.toObject(),
    course: byId.get(String(e.course)),
  }))
  const candidates = buildCandidates({
    records,
    offerings,
    removals: mine(db.removals),
    extraHoursRequests: mine(db.extraHours),
    entries,
    termSeason: stub.term.season,
  })
  const { allowance } = getAllowance(student.currentSemester, student.gpa)
  const by = Object.fromEntries(candidates.map((c) => [c.course.code, c]))
  const canEdit = editBlockReason({
    user: { _id: staff[REQ63_ADVISOR_EMAIL]._id, role: ROLES.ADVISOR },
    student,
    schedule,
    allowance,
  })
  return { student, schedule, entries, candidates, by, allowance, canEdit }
}

test('creates every Req 63 fixture once, valid against the real schemas', async () => {
  const stub = stubDatabase()
  assert.equal(await seedMandatoryCourseFixtures(), true)
  const { db } = stub
  assert.equal(db.users.size, REQ63_STUDENTS.length)
  for (const spec of REQ63_STUDENTS) {
    const user = db.users.get(req63Email(spec.label))
    assert.equal(user.studentId, spec.studentId)
    assert.equal(user.fullName, req63Name(spec.label))
    assert.match(user.fullName, /^Req 63 /)
    assert.equal(user.role, ROLES.ADVISING_STUDENT)
  }
  const ids = REQ63_STUDENTS.map((spec) => spec.studentId)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every((studentId) => /^63-630\d\d$/.test(studentId)))

  // A second run adds nothing.
  const counts = Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.size ?? v.length]))
  await seedMandatoryCourseFixtures()
  for (const [key, list] of Object.entries(db)) assert.equal(list.size ?? list.length, counts[key])
})

test('each fixture shows the case its name promises', async () => {
  const stub = stubDatabase()
  await seedMandatoryCourseFixtures()
  const view = (label) =>
    viewOf(
      stub,
      REQ63_STUDENTS.find((spec) => spec.label === label),
    )
  const selectableHours = (v) =>
    v.candidates.filter((c) => c.selectable).reduce((sum, c) => sum + c.course.creditHours, 0)

  const fits = view('fits')
  assert.equal(fits.allowance, 28)
  assert.deepEqual(Object.keys(fits.by).sort(), ['CSEN 701', 'CSEN 703']) // 702 passed later
  assert.equal(selectableHours(fits), 9)
  assert.equal(fits.canEdit, null)

  const exceeds = view('exceeds')
  assert.equal(exceeds.allowance, 24)
  assert.equal(selectableHours(exceeds), 28)

  const probation = view('probation')
  assert.equal(probation.allowance, 26)
  assert.equal(selectableHours(probation), 32)

  const notOffered = view('not-offered')
  assert.equal(notOffered.by['CSEN 602'].notOfferedReason, 'season')
  assert.equal(notOffered.by['CSEN 602'].unavailableReason, 'Not offered in Winter')
  assert.equal(notOffered.by['PHYS 1063'].notOfferedReason, 'noOffering')
  assert.equal(notOffered.by['CSEN 501'].notOfferedReason, 'unpublished')
  assert.equal(notOffered.by['CSEN 701'].selectable, true)

  const removal = view('removal')
  assert.equal(removal.by['CSEN 701'].removed, true)
  assert.equal(removal.by['CSEN 702'].removalStatus, REQUEST_DECISION.PENDING)
  assert.equal(removal.by['CSEN 702'].selectable, true)
  assert.equal(removal.by['CSEN 703'].removalStatus, 'rejected')
  assert.equal(removal.by['CSEN 703'].selectable, true)

  const extra = view('extra-hours')
  assert.equal(extra.by['CSEN 701'].inExtraHours, true)
  assert.equal(extra.by['CSEN 703'].inExtraHours, true)
  assert.equal(extra.by['CSEN 702'].selectable, true)
  const extraSummary = getRemainingAllowance({ allowance: extra.allowance, entries: extra.entries })
  assert.equal(extraSummary.usedOther, 4) // CSEN 901 only; the extra-hours entry is not counted
  assert.equal(extra.entries.filter((e) => e.extraHoursRequest).length, 1)
  const bachelor = stub.db.extraHours.find((r) => r.withBachelorProject)
  assert.equal(bachelor.decision, EXTRA_HOURS_DECISION.PENDING)
  assert.match(bachelor.reference, /^EH-\d{4}$/)

  assert.equal(view('no-draft').schedule, null)
  assert.match(view('no-draft').canEdit, /no draft schedule/)
  assert.equal(view('ready-for-review').schedule.status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
  assert.match(view('ready-for-review').canEdit, /can't change/)
  assert.equal(view('semester-2').allowance, null)
  assert.match(view('semester-2').canEdit, /Allowance not defined/)
  assert.match(view('other-advisor').canEdit, /assigned Advisor/)
  const reopened = view('reopened')
  assert.equal(reopened.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.ok(reopened.schedule.reopenedAt)
  assert.equal(reopened.canEdit, null)

  const over = view('others-over')
  const overSummary = getRemainingAllowance({ allowance: over.allowance, entries: over.entries })
  assert.equal(over.allowance, 24)
  assert.equal(overSummary.usedOther, 14)
  assert.equal(over.by['DMET 502'].selectable, true) // but already in the draft (C10)
})

test('creates the no-offering fixture course when it is missing', async () => {
  stubDatabase()
  mock.method(Course, 'exists', async () => false)
  const created = []
  mock.method(Course, 'create', async (doc) => {
    const course = new Course(doc)
    await course.validate()
    created.push(course)
    return course
  })
  await seedMandatoryCourseFixtures()
  assert.deepEqual(
    created.map((course) => course.code),
    [REQ63_NO_OFFERING_COURSE.code],
  )
})

test('fails loudly when base data is missing', async () => {
  stubDatabase()
  mock.method(Course, 'find', async () => [])
  await assert.rejects(seedMandatoryCourseFixtures(), /requires the course/)
})
