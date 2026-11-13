import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  GraduationPlan,
  ExitExamRequest,
  Term,
  User,
} from '../../models/index.js'
import {
  ROLES,
  COURSE_TYPES,
  SEASONS,
  PUBLICATION_STATUS,
  COURSE_RECORD_STATUS,
} from '../../constants/index.js'

if (!process.env.TEST_MONGO_URI)
  throw new Error('Set TEST_MONGO_URI to an isolated replica-set MongoDB server')
process.env.MONGO_URI = process.env.TEST_MONGO_URI
process.env.MONGO_DB = 'acl_requirement_tests'
process.env.JWT_SECRET = 'isolated-requirement-regression-tests'
process.env.NODE_ENV = 'test'
const { default: app } = await import('../../app.js')

// Each requirement gets its own database and HTTP server. Never selects .env data.
export async function withFixture(run) {
  const dbName = `acl_req_test_${randomUUID().replaceAll('-', '')}`
  let server
  try {
    await mongoose.connect(process.env.TEST_MONGO_URI, { dbName })
    const makeStaff = (name, role) =>
      new User({
        fullName: name,
        role,
        email: `${name.toLowerCase()}@guc.edu.eg`,
        passwordHash: 'test',
      }).save()
    const advisor = await makeStaff('Advisor', ROLES.ADVISOR)
    const otherAdvisor = await makeStaff('Other', ROLES.ADVISOR)
    const coordinator = await makeStaff('Coordinator', ROLES.COORDINATOR)
    const makeStudent = (id, owner) =>
      new User({
        fullName: `Student ${id}`,
        role: ROLES.ADVISING_STUDENT,
        email: `s${id}@student.guc.edu.eg`,
        passwordHash: 'test',
        studentId: `99-${id}`,
        major: 'CSEN',
        currentSemester: 8,
        gpa: 2,
        assignedAdvisor: owner._id,
      }).save()
    const student = await makeStudent('9201', advisor)
    const otherStudent = await makeStudent('9202', otherAdvisor)
    const now = new Date(),
      year = now.getUTCFullYear(),
      day = 86400000
    const terms = []
    for (const [season, start, end] of [
      [SEASONS.WINTER, -1, 60],
      [SEASONS.SPRING, 61, 180],
      [SEASONS.SUMMER, 181, 270],
    ]) {
      const termStart = new Date(+now + start * day),
        termEnd = new Date(+now + end * day)
      terms.push(
        await new Term({
          season,
          academicYear: `${year}/${year + 1}`,
          termStart,
          termEnd,
          teachingStart: termStart,
          teachingEnd: termEnd,
          advisingDeadline: termStart,
          swapDeadline: termStart,
        }).save(),
      )
    }
    const courses = [],
      offerings = []
    for (let i = 0; i < 3; i++) {
      const course = await new Course({
        code: `REQ ${101 + i}`,
        name: `Required course ${i}`,
        creditHours: 3,
        courseType: COURSE_TYPES.CORE,
        curriculum: [{ major: 'CSEN', semester: 8 }],
        offeringSeasons: [terms[i].season],
        prerequisites: i === 1 ? [courses[0]._id] : [],
      }).save()
      courses.push(course)
      offerings.push(
        await new CourseOffering({
          course: course._id,
          term: terms[i]._id,
          publicationStatus: PUBLICATION_STATUS.PUBLISHED,
        }).save(),
      )
    }
    for (let i = 0; i < 4; i++) {
      const course = await new Course({
        code: `ELEC ${901 + i}`,
        name: `Completed elective ${i}`,
        creditHours: 4,
        courseType: COURSE_TYPES.ELECTIVE,
        curriculum: [{ major: 'CSEN' }],
        offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
      }).save()
      for (const person of [student, otherStudent])
        await new AcademicRecord({
          student: person._id,
          course: course._id,
          academicYear: `${year - 1}/${year}`,
          season: i < 2 ? SEASONS.WINTER : SEASONS.SPRING,
          grade: 2,
          status: COURSE_RECORD_STATUS.PASSED,
        }).save()
    }
    await Promise.all([GraduationPlan.init(), ExitExamRequest.init()])
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = `http://127.0.0.1:${server.address().port}/api`
    const call = async (user, method, path, body, expected = 200) => {
      const response = await fetch(origin + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(user
            ? { Cookie: `token=${jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)}` }
            : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const result = await response.json()
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`)
      return result.data
    }
    const assignments = courses.map((course, i) => ({
      course: String(course._id),
      term: String(terms[i]._id),
    }))
    const draft = (user = advisor, person = student, values = {}) =>
      call(
        user,
        'POST',
        '/graduation-plans',
        {
          student: String(person._id),
          title: 'Requirement regression plan',
          assignments,
          ...values,
        },
        201,
      )
    const submit = (plan, user = advisor) =>
      call(user, 'POST', `/graduation-plans/${plan._id}/submit`, {})
    const decide = (
      plan,
      decision = 'accepted',
      note = 'Completes all remaining requirements within one year',
    ) => call(coordinator, 'POST', `/graduation-plans/${plan._id}/decision`, { decision, note })
    const prepareExam = async () => {
      await new AcademicRecord({
        student: student._id,
        course: courses[2]._id,
        academicYear: `${year - 1}/${year}`,
        season: SEASONS.SUMMER,
        status: COURSE_RECORD_STATUS.FAILED,
        grade: 5,
      }).save()
      offerings[2].publicationStatus = PUBLICATION_STATUS.DRAFT
      await offerings[2].save()
      return call(
        advisor,
        'POST',
        '/exit-exams',
        {
          student: String(student._id),
          course: String(courses[2]._id),
          reason: 'No published repeat offering in any planning term',
        },
        201,
      )
    }
    await run({
      call,
      draft,
      submit,
      decide,
      prepareExam,
      assignments,
      advisor,
      otherAdvisor,
      coordinator,
      student,
      otherStudent,
      courses,
      terms,
      offerings,
      year,
    })
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (
      mongoose.connection.readyState &&
      mongoose.connection.name === dbName &&
      dbName.startsWith('acl_req_test_')
    )
      await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  }
}
