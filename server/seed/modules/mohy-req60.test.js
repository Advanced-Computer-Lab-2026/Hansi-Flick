import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import { ROLES, SCHEDULE_STATUS } from '../../constants/index.js'
import {
  AcademicRecord,
  Course,
  ExtraHoursRequest,
  Notification,
  StudentSchedule,
  Term,
  User,
} from '../../models/index.js'
import {
  BACHELOR_ELIGIBILITY,
  getBachelorEligibility,
  getProbation,
} from '../../services/advising-details.service.js'
import { CURRICULUM } from '../data/curriculum.js'
import seedBachelorProjectFixtures, { REQ60_FIXTURES, req60Email } from './mohy-bachelor-project.js'

// Req 60 seed, without a database: queries and saves are stubbed, every created
// document is validated by its real schema, and each fixture's records are run
// through req 59's eligibility rule to prove the fixture shows its case.
const catalogue = CURRICULUM.map((course) => ({ _id: new mongoose.Types.ObjectId(), ...course }))
const term = { _id: new mongoose.Types.ObjectId(), academicYear: '2026/2027', season: 'winter' }
const advisor = { _id: new mongoose.Types.ObjectId(), role: ROLES.ADVISOR }
const saved = { users: [], records: [], schedules: [] }
let existingUsers = []
const deleted = []
let originalExec
let originalSave
let original$Save

before(() => {
  originalExec = mongoose.Query.prototype.exec
  originalSave = mongoose.Model.prototype.save
  original$Save = mongoose.Model.prototype.$save
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    if (this.model === Term && this.op === 'findOne') return term
    if (this.model === Course && this.op === 'find') return catalogue
    if (this.model === User && this.op === 'findOne') {
      assert.equal(filter.role, ROLES.ADVISOR)
      return advisor
    }
    if (this.model === User && this.op === 'find') {
      const [byEmail, byStudentId] = filter.$or
      return existingUsers.filter(
        (u) =>
          byEmail.email.$in.includes(u.email) || byStudentId.studentId.$in.includes(u.studentId),
      )
    }
    if (this.op === 'deleteMany') {
      deleted.push({ model: this.model.modelName, filter })
      return { deletedCount: 0 }
    }
    throw new Error(`Unexpected query: ${this.model.modelName}.${this.op}`)
  }
  mongoose.Model.prototype.save = async function () {
    await this.validate()
    const target = {
      [User.modelName]: saved.users,
      [AcademicRecord.modelName]: saved.records,
      [StudentSchedule.modelName]: saved.schedules,
    }[this.constructor.modelName]
    if (!target) throw new Error(`Unexpected save: ${this.constructor.modelName}`)
    target.push(this.toObject())
    return this
  }
  // Model.create() calls $save, an alias captured when Mongoose loads.
  mongoose.Model.prototype.$save = mongoose.Model.prototype.save
})
after(() => {
  mongoose.Query.prototype.exec = originalExec
  mongoose.Model.prototype.save = originalSave
  mongoose.Model.prototype.$save = original$Save
})

const EXPECTED = {
  eligible: { eligible: true, probation: false, schedule: SCHEDULE_STATUS.DRAFT },
  'one.failed': { eligible: true, failed: 1 },
  'two.failed': { eligible: true, failed: 2 },
  'three.failed': { eligible: false, reason: /3 unresolved failed/ },
  'no.rpw': { eligible: false, reason: /English course not completed: RPW 401/ },
  'english.missing': { eligible: false, reason: /English course not completed: SM 101/ },
  probation: { eligible: true, probation: true },
  processed: { eligible: true, schedule: SCHEDULE_STATUS.PROCESSED },
  'no.draft': { eligible: true, schedule: null },
}

test('every fixture is valid and shows its bachelor-project case', async () => {
  const created = await seedBachelorProjectFixtures()
  assert.equal(created.length, REQ60_FIXTURES.length)
  assert.deepEqual(Object.keys(EXPECTED).sort(), REQ60_FIXTURES.map((f) => f.label).sort())

  for (const fixture of REQ60_FIXTURES) {
    const expected = EXPECTED[fixture.label]
    const user = saved.users.find((u) => u.email === req60Email(fixture.label))
    assert.ok(user, fixture.label)
    assert.equal(user.role, ROLES.ADVISING_STUDENT)
    const records = saved.records.filter((r) => String(r.student) === String(user._id))
    const eligibility = getBachelorEligibility({ major: user.major, records, courses: catalogue })
    assert.equal(
      eligibility.status === BACHELOR_ELIGIBILITY.ELIGIBLE,
      expected.eligible,
      `${fixture.label}: ${eligibility.reasons.join('; ')}`,
    )
    if (expected.failed !== undefined) assert.equal(eligibility.failedCount, expected.failed)
    if (expected.reason) assert.ok(eligibility.reasons.some((r) => expected.reason.test(r)))
    if (expected.probation !== undefined) {
      assert.equal(getProbation(user.currentSemester, user.gpa).probation, expected.probation)
    }
    if ('schedule' in expected) {
      const schedule = saved.schedules.find((s) => String(s.student) === String(user._id))
      assert.equal(schedule?.status ?? null, expected.schedule, fixture.label)
      if (schedule) assert.equal(String(schedule.term), String(term._id))
    }
  }
})

test('the eligible fixture has core and humanities courses left to pick', () => {
  const user = saved.users.find((u) => u.email === req60Email('two.failed'))
  const passed = new Set(
    saved.records
      .filter((r) => String(r.student) === String(user._id) && r.status === 'passed')
      .map((r) => String(r.course)),
  )
  const open = catalogue.filter(
    (c) => c.curriculum.some((p) => p.major === 'CSEN') && !passed.has(String(c._id)),
  )
  const huma = open.filter((c) => c.courseType === 'huma').map((c) => c.code)
  const core = open.filter((c) => c.courseType === 'core').map((c) => c.code)
  assert.deepEqual(huma.sort(), ['DE 404', 'HUMA 1001', 'MNGT 601', 'SEM 1001'])
  assert.ok(core.includes('CSEN 701') && core.includes('CSEN 901'))
})

test('re-running resets the fixtures: leftover projects and requests are removed', async () => {
  existingUsers = saved.users.map(({ _id, email, studentId }) => ({ _id, email, studentId }))
  const ids = existingUsers.map((u) => String(u._id))
  saved.users = []
  saved.schedules = []
  deleted.length = 0

  assert.equal((await seedBachelorProjectFixtures()).length, REQ60_FIXTURES.length)
  const removedFrom = (model, field) =>
    deleted.find((d) => d.model === model.modelName && d.filter[field])?.filter[field].$in
  for (const [model, field] of [
    [StudentSchedule, 'student'],
    [ExtraHoursRequest, 'student'],
    [AcademicRecord, 'student'],
    [Notification, 'user'],
    [User, '_id'],
  ]) {
    assert.deepEqual(removedFrom(model, field)?.map(String), ids, model.modelName)
  }
  // Recreated fresh: one schedule per fixture with a draft or processed state, none
  // carrying a bachelor project.
  assert.equal(saved.users.length, REQ60_FIXTURES.length)
  assert.ok(saved.schedules.every((s) => !s.bachelorProject?.season))
})

test('a stray student with a fixture ID (different email) is removed too', async () => {
  existingUsers = [{ _id: new mongoose.Types.ObjectId(), email: 'x@y', studentId: '60-60001' }]
  deleted.length = 0
  await seedBachelorProjectFixtures()
  assert.deepEqual(deleted.find((d) => d.model === User.modelName).filter._id.$in, [
    existingUsers[0]._id,
  ])
})
