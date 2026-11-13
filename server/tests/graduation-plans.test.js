import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import { once } from 'node:events'
import {
  User,
  Course,
  CourseOffering,
  Term,
  AcademicRecord,
  GraduationPlan,
  ExitExamRequest,
  ExtraHoursRequest,
  Notification,
} from '../models/index.js'
import {
  ROLES,
  COURSE_TYPES,
  SEASONS,
  PUBLICATION_STATUS,
  COURSE_RECORD_STATUS,
} from '../constants/index.js'

// Deliberately requires an explicit test URI; never reads the developer's .env.
if (!process.env.TEST_MONGO_URI)
  throw new Error('Provide TEST_MONGO_URI pointing to an isolated MongoDB test server')
process.env.MONGO_URI = process.env.TEST_MONGO_URI
process.env.MONGO_DB = `acl_graduation_test_${Date.now()}_${process.pid}`
process.env.JWT_SECRET = 'isolated-graduation-test-secret'
process.env.NODE_ENV = 'test'
const { default: app } = await import('../app.js')
let server,
  origin,
  advisor,
  otherAdvisor,
  coordinator,
  student,
  otherStudent,
  normal,
  terms,
  courses
let assertions = 0
const cookie = (user) => `token=${jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)}`
async function request(user, method, path, body, expected = 200) {
  const response = await fetch(`${origin}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(user ? { Cookie: cookie(user) } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = await response.json()
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(json)}`)
  assertions++
  return json.data
}
const placement = (course, term) => ({ course: String(course._id), term: String(term._id) })
const createDraft = (user = advisor, values = {}) =>
  request(
    user,
    'POST',
    '/graduation-plans',
    { student: String(student._id), title: 'Test graduation plan', ...values },
    201,
  )
before(async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: process.env.MONGO_DB })
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
  const staff = (role, name) =>
    new User({
      role,
      fullName: name,
      email: `${name.toLowerCase()}@guc.edu.eg`,
      passwordHash: 'test',
    }).save()
  advisor = await staff(ROLES.ADVISOR, 'Advisor')
  otherAdvisor = await staff(ROLES.ADVISOR, 'Other')
  coordinator = await staff(ROLES.COORDINATOR, 'Coordinator')
  const makeStudent = (id, role = ROLES.ADVISING_STUDENT) =>
    new User({
      role,
      fullName: `Student ${id}`,
      email: `s${id}@student.guc.edu.eg`,
      passwordHash: 'test',
      studentId: `99-${id}`,
      major: 'CSEN',
      currentSemester: 8,
      gpa: 2,
      assignedAdvisor: role === ROLES.ADVISING_STUDENT ? advisor._id : undefined,
    }).save()
  student = await makeStudent('9103')
  otherStudent = await makeStudent('9104')
  normal = await makeStudent('9105', ROLES.NORMAL_STUDENT)
  // Relative dates keep the test valid in any year; all terms finish within one year.
  const now = new Date(),
    year = now.getUTCFullYear()
  const data = [
    {
      season: SEASONS.WINTER,
      termStart: new Date(now.getTime() - 86400000),
      termEnd: new Date(now.getTime() + 60 * 86400000),
    },
    {
      season: SEASONS.SPRING,
      termStart: new Date(now.getTime() + 61 * 86400000),
      termEnd: new Date(now.getTime() + 180 * 86400000),
    },
    {
      season: SEASONS.SUMMER,
      termStart: new Date(now.getTime() + 181 * 86400000),
      termEnd: new Date(now.getTime() + 270 * 86400000),
    },
  ]
  terms = []
  for (const t of data)
    terms.push(
      await new Term({
        ...t,
        academicYear: `${year}/${year + 1}`,
        teachingStart: t.termStart,
        teachingEnd: t.termEnd,
        advisingDeadline: t.termStart,
        swapDeadline: t.termStart,
      }).save(),
    )
  courses = []
  for (let i = 0; i < 3; i++)
    courses.push(
      await new Course({
        code: `GRAD ${i + 101}`,
        name: `Course ${i}`,
        creditHours: 3,
        courseType: COURSE_TYPES.CORE,
        curriculum: [{ major: 'CSEN', semester: 8 }],
        offeringSeasons: i === 2 ? [SEASONS.SUMMER] : [SEASONS.WINTER, SEASONS.SPRING],
      }).save(),
    )
  courses[1].prerequisites = [courses[0]._id]
  await courses[1].save()
  for (const [c, t] of [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ])
    await new CourseOffering({
      course: courses[c]._id,
      term: terms[t]._id,
      publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    }).save()
  await new AcademicRecord({
    student: student._id,
    course: courses[2]._id,
    academicYear: `${year - 1}/${year}`,
    season: SEASONS.WINTER,
    status: COURSE_RECORD_STATUS.FAILED,
    grade: 5,
  }).save()
  for (let i = 0; i < 4; i++) {
    const c = await new Course({
      code: `ELCT ${900 + i}`,
      name: `Elective ${i}`,
      creditHours: 4,
      courseType: COURSE_TYPES.ELECTIVE,
      curriculum: [{ major: 'CSEN' }],
      offeringSeasons: [SEASONS.WINTER],
    }).save()
    for (const st of [student, otherStudent])
      await new AcademicRecord({
        student: st._id,
        course: c._id,
        academicYear: `${year - 1}/${year}`,
        season: SEASONS.WINTER,
        status: COURSE_RECORD_STATUS.PASSED,
        grade: 2,
      }).save()
  }
  await Promise.all([GraduationPlan.init(), ExitExamRequest.init()])
})
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
  // Only the uniquely generated test database is ever removed.
  if (
    mongoose.connection.readyState &&
    mongoose.connection.name === process.env.MONGO_DB &&
    mongoose.connection.name.startsWith('acl_graduation_test_')
  )
    await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

test('graduation workflows, privacy, validation, decisions and student visibility', async () => {
  await request(null, 'GET', '/graduation-plans', undefined, 401)
  await request(normal, 'GET', '/graduation-plans', undefined, 403)
  await request(student, 'POST', '/graduation-plans', {}, 403)
  await request(
    otherAdvisor,
    'POST',
    '/graduation-plans',
    { student: String(student._id), title: 'Not mine' },
    403,
  )
  const draft = await createDraft()
  const path = `/graduation-plans/${draft._id}`
  assert.equal(draft.status, 'draft')
  assert.equal((await request(coordinator, 'GET', '/graduation-plans')).length, 0)
  assert.equal((await request(coordinator, 'GET', '/graduation-plans?status=draft')).length, 0)
  assert.equal((await request(student, 'GET', '/graduation-plans')).length, 0)
  await request(coordinator, 'GET', path, undefined, 404)
  await request(otherAdvisor, 'GET', path, undefined, 404)
  await request(student, 'GET', path, undefined, 404)
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  await request(
    advisor,
    'PATCH',
    path,
    { assignments: [placement(courses[0], terms[0]), placement(courses[0], terms[1])] },
    400,
  )
  await request(advisor, 'PATCH', path, {
    assignments: [placement(courses[0], terms[0]), placement(courses[1], terms[0])],
  })
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  // A passed prerequisite is valid, a planned prerequisite must precede its course.
  await request(advisor, 'PATCH', path, {
    assignments: [placement(courses[0], terms[0]), placement(courses[1], terms[1])],
  })
  await request(
    advisor,
    'POST',
    '/exit-exams',
    { student: String(student._id), course: String(courses[0]._id), reason: 'Not failed' },
    400,
  )
  const exam = await request(
    advisor,
    'POST',
    '/exit-exams',
    {
      student: String(student._id),
      course: String(courses[2]._id),
      reason: 'No published offering in the graduation horizon',
      plan: draft._id,
    },
    201,
  )
  const examPath = `/exit-exams/${exam._id}`
  assert.equal((await request(student, 'GET', examPath)).status, 'pending')
  await request(otherStudent, 'GET', examPath, undefined, 404)
  await request(otherAdvisor, 'GET', examPath, undefined, 404)
  await request(
    advisor,
    'POST',
    '/exit-exams',
    { student: String(student._id), course: String(courses[2]._id), reason: 'Duplicate' },
    409,
  )
  await request(advisor, 'PATCH', path, { exitExamRequest: exam._id }, 400)
  await request(
    advisor,
    'POST',
    `${examPath}/decision`,
    { decision: 'approved', note: 'Not coordinator' },
    403,
  )
  await request(
    coordinator,
    'POST',
    `${examPath}/decision`,
    { decision: 'approved', note: '' },
    400,
  )
  await request(coordinator, 'POST', `${examPath}/decision`, {
    decision: 'approved',
    note: 'No repeat offering; exit exam approved',
  })
  await request(
    coordinator,
    'POST',
    `${examPath}/decision`,
    { decision: 'rejected', note: 'Second decision' },
    409,
  )
  assert.equal(
    (await request(student, 'GET', examPath)).responseNote,
    'No repeat offering; exit exam approved',
  )
  assert.equal((await request(student, 'GET', examPath)).placementEvidence, undefined)
  await request(advisor, 'PATCH', path, { exitExamRequest: exam._id })
  // Overflow fails without a separately recorded approval.
  courses[0].creditHours = 25
  await courses[0].save()
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  const approval = await new ExtraHoursRequest({
    reference: 'EH-TEST',
    student: student._id,
    term: terms[0]._id,
    requestedBy: advisor._id,
    items: [{ course: courses[0]._id, creditHours: 1 }],
    decision: 'approved',
    settlementStatus: 'awaitingPaymentChoice',
  }).save()
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  approval.settlementStatus = 'paid'
  await approval.save()
  await request(advisor, 'POST', `${path}/submit`, {})
  assert.equal((await request(coordinator, 'GET', path)).status, 'submitted')
  await request(advisor, 'PATCH', path, { title: 'Locked' }, 409)
  await request(advisor, 'DELETE', path, undefined, 409)
  await request(student, 'GET', path, undefined, 404)
  assert.equal((await request(coordinator, 'GET', '/graduation-plans?q=99-9103')).length, 1)
  assert.equal(
    (await request(coordinator, 'GET', '/graduation-plans?q=advisor@guc.edu.eg')).length,
    1,
  )
  assert.equal(
    (await request(coordinator, 'GET', `/graduation-plans?advisor=${otherAdvisor._id}`)).length,
    0,
  )
  assert.equal((await request(coordinator, 'GET', '/graduation-plans?status=accepted')).length, 0)
  assert.equal(
    (await request(coordinator, 'GET', '/graduation-plans?from=2000-01-01&to=2000-12-31')).length,
    0,
  )
  await request(coordinator, 'GET', '/graduation-plans?from=nope', undefined, 400)
  await request(coordinator, 'POST', `${path}/decision`, {
    decision: 'rejected',
    note: 'Please clarify the notes',
  })
  await request(coordinator, 'GET', path, undefined, 404)
  await request(student, 'GET', path, undefined, 404)
  const returned = await request(advisor, 'GET', path)
  assert.equal(returned.status, 'draft')
  assert.equal(returned.decisions[0].note, 'Please clarify the notes')
  await request(advisor, 'PATCH', path, { notes: 'Clarified notes' })
  await request(advisor, 'POST', `${path}/submit`, {})
  await request(coordinator, 'POST', `${path}/decision`, {
    decision: 'accepted',
    note: 'All graduation requirements fit within one year',
  })
  const accepted = await request(student, 'GET', path)
  assert.equal(accepted.status, 'accepted')
  assert.ok(accepted.createdBy)
  assert.ok(accepted.history.some((h) => h.status === 'submitted'))
  assert.ok(await Notification.exists({ user: student._id, type: 'graduationPlanDecided' }))
  assert.equal(accepted.decisions.length, 2)
  await request(otherStudent, 'GET', path, undefined, 404)
  assert.equal((await request(student, 'GET', '/graduation-plans')).length, 1)
  await request(advisor, 'PATCH', path, { notes: 'Cannot change accepted' }, 409)
  const deletable = await createDraft()
  await request(advisor, 'DELETE', `/graduation-plans/${deletable._id}`)
  await request(advisor, 'GET', `/graduation-plans/${deletable._id}`, undefined, 404)
  await request(advisor, 'GET', '/graduation-plans/not-an-id', undefined, 400)
  console.log(`Verified ${assertions} HTTP responses plus privacy and state assertions`)
})

test('exit-exam rejection, already repeatable courses and stale eligibility', async () => {
  const year = new Date().getUTCFullYear()
  const second = await request(
    advisor,
    'POST',
    '/exit-exams',
    {
      student: String(otherStudent._id),
      course: String(courses[2]._id),
      reason: 'No failed course',
    },
    400,
  )
  assert.equal(second, undefined)
  await new AcademicRecord({
    student: otherStudent._id,
    course: courses[2]._id,
    academicYear: `${year - 1}/${year}`,
    season: SEASONS.WINTER,
    status: COURSE_RECORD_STATUS.FAILED,
    grade: 5,
  }).save()
  const exam = await request(
    advisor,
    'POST',
    '/exit-exams',
    { student: String(otherStudent._id), course: String(courses[2]._id), reason: 'Not offered' },
    201,
  )
  await request(coordinator, 'POST', `/exit-exams/${exam._id}/decision`, {
    decision: 'rejected',
    note: 'Arrange a valid repeat offering instead',
  })
  assert.equal((await request(otherStudent, 'GET', `/exit-exams/${exam._id}`)).status, 'rejected')
  const newExam = await request(
    advisor,
    'POST',
    '/exit-exams',
    {
      student: String(otherStudent._id),
      course: String(courses[2]._id),
      reason: 'Still unavailable',
    },
    201,
  )
  await new CourseOffering({
    course: courses[2]._id,
    term: terms[2]._id,
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
  }).save()
  await request(
    coordinator,
    'POST',
    `/exit-exams/${newExam._id}/decision`,
    { decision: 'approved', note: 'Should be blocked: offering now exists' },
    400,
  )
  await request(
    advisor,
    'POST',
    '/exit-exams',
    {
      student: String(student._id),
      course: String(courses[2]._id),
      reason: 'Course is repeatable',
    },
    400,
  )
})

test('complete ordinary plans revalidate offerings and reject concurrent decisions', async () => {
  courses[0].creditHours = 3
  await courses[0].save()
  const draft = await createDraft(advisor, {
    student: String(otherStudent._id),
    assignments: courses.map((course, index) => placement(course, terms[index === 0 ? 0 : index])),
  })
  const path = `/graduation-plans/${draft._id}`
  await request(advisor, 'POST', `${path}/submit`, {})
  const offering = await CourseOffering.findOne({ course: courses[2]._id, term: terms[2]._id })
  offering.publicationStatus = PUBLICATION_STATUS.DRAFT
  await offering.save()
  await request(
    coordinator,
    'POST',
    `${path}/decision`,
    { decision: 'accepted', note: 'Offering must be rechecked' },
    400,
  )
  offering.publicationStatus = PUBLICATION_STATUS.PUBLISHED
  await offering.save()
  const responses = await Promise.all(
    [1, 2].map((n) =>
      fetch(`${origin}/api${path}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie(coordinator) },
        body: JSON.stringify({ decision: 'accepted', note: `Concurrent decision ${n}` }),
      }),
    ),
  )
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  const accepted = await request(otherStudent, 'GET', path)
  assert.equal(accepted.status, 'accepted')
  assert.equal(accepted.exitExamRequest, null)
  assert.equal(accepted.decisions.length, 1)
})

test('academic-history elective slots require choices, not every catalogue elective', async () => {
  const st = await new User({
    role: ROLES.ADVISING_STUDENT,
    fullName: 'Elective Student',
    email: 'elective@student.guc.edu.eg',
    passwordHash: 'test',
    studentId: '99-9110',
    major: 'CSEN',
    currentSemester: 8,
    assignedAdvisor: advisor._id,
  }).save()
  const options = []
  for (let i = 0; i < 5; i++) {
    const c = await new Course({
      code: `OPTL ${910 + i}`,
      name: `Optional elective ${i}`,
      creditHours: 4,
      courseType: COURSE_TYPES.ELECTIVE,
      curriculum: [{ major: 'CSEN' }],
      offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
    }).save()
    options.push(c)
    for (const term of terms.slice(0, 2))
      await new CourseOffering({
        course: c._id,
        term: term._id,
        publicationStatus: PUBLICATION_STATUS.PUBLISHED,
      }).save()
  }
  const core = courses.map((c, i) => placement(c, terms[i]))
  const draft = await createDraft(advisor, {
    student: String(st._id),
    assignments: [
      ...core,
      ...options.slice(0, 3).map((c, i) => placement(c, terms[i < 2 ? 0 : 1])),
    ],
  })
  const path = `/graduation-plans/${draft._id}`
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  await request(advisor, 'PATCH', path, {
    assignments: [
      ...core,
      ...options.slice(0, 4).map((c, i) => placement(c, terms[i < 2 ? 0 : 1])),
    ],
  })
  await request(advisor, 'POST', `${path}/submit`, {})
  await request(coordinator, 'POST', `${path}/decision`, {
    decision: 'accepted',
    note: 'Four remaining elective slots are fulfilled',
  })
  const accepted = await request(st, 'GET', path)
  assert.equal(accepted.placements.length, 7)
  assert.ok(!accepted.placements.some((p) => p.course._id === String(options[4]._id)))
})

test('refunded approvals cannot activate extra hours; deferred approvals can', async () => {
  courses[0].creditHours = 25
  await courses[0].save()
  const approval = await ExtraHoursRequest.findOne({ reference: 'EH-TEST' })
  approval.settlementStatus = 'refunded'
  await approval.save()
  const draft = await createDraft(advisor, {
    assignments: courses.map((c, i) => placement(c, terms[i])),
  })
  const path = `/graduation-plans/${draft._id}`
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  approval.settlementStatus = 'deferredToNextInstallment'
  await approval.save()
  await request(advisor, 'POST', `${path}/submit`, {})
  approval.settlementStatus = 'cancelled'
  await approval.save()
  await request(
    coordinator,
    'POST',
    `${path}/decision`,
    { decision: 'accepted', note: 'Cancelled allowance must be rechecked' },
    400,
  )
  courses[0].creditHours = 3
  await courses[0].save()
})

test('current courses consume term capacity and satisfy later prerequisites in the academic-history contract', async () => {
  const st = await new User({
    role: ROLES.ADVISING_STUDENT,
    fullName: 'Current Student',
    email: 'current@student.guc.edu.eg',
    passwordHash: 'test',
    studentId: '99-9111',
    major: 'CSEN',
    currentSemester: 8,
    assignedAdvisor: advisor._id,
  }).save()
  const allCourses = await Course.find({ 'curriculum.major': 'CSEN' })
  const electives = allCourses.filter((c) => c.courseType === COURSE_TYPES.ELECTIVE).slice(0, 4)
  for (const c of electives)
    await new AcademicRecord({
      student: st._id,
      course: c._id,
      academicYear: `${new Date().getUTCFullYear() - 1}/${new Date().getUTCFullYear()}`,
      season: SEASONS.WINTER,
      status: COURSE_RECORD_STATUS.PASSED,
      grade: 2,
    }).save()
  await new AcademicRecord({
    student: st._id,
    course: courses[0]._id,
    academicYear: terms[0].academicYear,
    season: terms[0].season,
    status: COURSE_RECORD_STATUS.CURRENT,
  }).save()
  courses[0].creditHours = 23
  await courses[0].save()
  const draft = await createDraft(advisor, {
    student: String(st._id),
    assignments: [placement(courses[1], terms[0]), placement(courses[2], terms[2])],
  })
  const path = `/graduation-plans/${draft._id}`
  await request(advisor, 'POST', `${path}/submit`, {}, 400)
  await request(advisor, 'PATCH', path, {
    assignments: [placement(courses[1], terms[1]), placement(courses[2], terms[2])],
  })
  await request(advisor, 'POST', `${path}/submit`, {})
  courses[0].creditHours = 3
  await courses[0].save()
})

test('notification failure rolls back the saved transition and history', async () => {
  const { saveWithGraduationEvent } = await import('../services/graduation-events.service.js')
  const draft = await createDraft()
  const doc = await GraduationPlan.findById(draft._id)
  doc.changeStatus('submitted', advisor, 'Test atomic notification')
  const originalCreate = Notification.create
  Notification.create = async () => {
    throw new Error('Injected notification failure')
  }
  try {
    await assert.rejects(
      saveWithGraduationEvent(doc, { submitted: true, message: 'Test' }),
      /Injected notification failure/,
    )
  } finally {
    Notification.create = originalCreate
  }
  const unchanged = await GraduationPlan.findById(draft._id)
  assert.equal(unchanged.status, 'draft')
  assert.equal(unchanged.history.length, 0)
})
