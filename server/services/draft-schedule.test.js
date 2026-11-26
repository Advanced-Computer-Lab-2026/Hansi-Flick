import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  ADVISING_WORKFLOW_STATUS,
  DAYS,
  PREFERENCE_CATEGORIES,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Preference,
  SlotChangeRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import {
  ALLOW_DEACTIVATED_STUDENT,
  BLOCK_ENDED_TERM,
  DRAFT_STATUS,
  MESSAGES,
  ONLY_ASSIGNED_ADVISOR,
  createDraftSchedule,
  creationBlockReason,
  getDraftSchedule,
  isDuplicateKeyError,
  isTermEnded,
  resolveTerm,
  termBlockReason,
  toPreferenceResult,
  toScheduleSummary,
  toStudentSummary,
  toTermSummary,
} from './draft-schedule.service.js'

// Req 62 (Mohy). Pure checks plus the service with a stubbed Mongoose query
// boundary. No database connection; the real double-click proof runs on acl_mohy.
const id = () => new mongoose.Types.ObjectId()
const NOW = new Date('2026-11-12T10:00:00Z')

// A thenable query stub supporting the chain methods the service uses.
const query = (result) => {
  const chain = {
    select: () => chain,
    populate: () => chain,
    lean: () => chain,
    sort: () => chain,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  }
  return chain
}

const advisorId = id()
const otherAdvisorId = id()
const advisor = { _id: advisorId, role: ROLES.ADVISOR }
const otherAdvisor = { _id: otherAdvisorId, role: ROLES.ADVISOR }
const coordinator = { _id: id(), role: ROLES.COORDINATOR }
const student = (overrides = {}) => ({
  _id: id(),
  fullName: 'Req 62 Student',
  studentId: '62-10001',
  role: ROLES.ADVISING_STUDENT,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  assignedAdvisor: advisorId,
  ...overrides,
})
const term = (overrides = {}) => ({
  _id: id(),
  academicYear: '2026/2027',
  season: SEASONS.WINTER,
  termStart: new Date('2026-09-01'),
  termEnd: new Date('2027-01-31'),
  advisingDeadline: new Date('2026-12-15'),
  ...overrides,
})

afterEach(() => mock.restoreAll())

describe('assumption constants', () => {
  test('B3, B8, B9 and B10 hold their approved values', () => {
    assert.equal(ONLY_ASSIGNED_ADVISOR, true)
    assert.equal(BLOCK_ENDED_TERM, true)
    assert.equal(ALLOW_DEACTIVATED_STUDENT, true)
    assert.equal(DRAFT_STATUS, SCHEDULE_STATUS.DRAFT)
  })
})

describe('creationBlockReason (B6, B8, B10)', () => {
  test('the assigned Advisor may create', () => {
    assert.equal(creationBlockReason(advisor, student()), null)
  })

  test('a Coordinator may create, including for an unassigned student', () => {
    assert.equal(creationBlockReason(coordinator, student()), null)
    assert.equal(creationBlockReason(coordinator, student({ assignedAdvisor: undefined })), null)
  })

  test('another Advisor is refused with the clear message', () => {
    assert.equal(creationBlockReason(otherAdvisor, student()), MESSAGES.NOT_ASSIGNED_ADVISOR)
  })

  test('an Advisor on an unassigned student is refused', () => {
    assert.equal(
      creationBlockReason(advisor, student({ assignedAdvisor: null })),
      MESSAGES.NO_ASSIGNED_ADVISOR,
    )
  })

  test('IDs compare as strings: ObjectId vs string and the reverse are allowed', () => {
    assert.equal(
      creationBlockReason({ _id: String(advisorId), role: ROLES.ADVISOR }, student()),
      null,
    )
    assert.equal(
      creationBlockReason(advisor, student({ assignedAdvisor: String(advisorId) })),
      null,
    )
    // A different ObjectId instance with the same value is also the same advisor.
    assert.equal(
      creationBlockReason(
        { _id: new mongoose.Types.ObjectId(String(advisorId)), role: ROLES.ADVISOR },
        student(),
      ),
      null,
    )
  })

  test('a populated assignedAdvisor is matched by its _id', () => {
    assert.equal(
      creationBlockReason(advisor, student({ assignedAdvisor: { _id: advisorId } })),
      null,
    )
  })

  test('Administrator and students are refused (B6)', () => {
    for (const role of [ROLES.ADMINISTRATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT]) {
      assert.equal(creationBlockReason({ _id: id(), role }, student()), MESSAGES.ROLE_NOT_ALLOWED)
    }
    assert.equal(creationBlockReason(undefined, student()), MESSAGES.ROLE_NOT_ALLOWED)
  })

  test('a deactivated student is allowed (B8)', () => {
    const inactive = student({ accountStatus: ACCOUNT_STATUS.INACTIVE })
    assert.equal(creationBlockReason(advisor, inactive), null)
    assert.equal(creationBlockReason(coordinator, inactive), null)
  })
})

describe('isTermEnded and termBlockReason (B4, B9)', () => {
  test('a term that ended before now is ended and blocked', () => {
    const ended = term({ termEnd: new Date('2026-06-30') })
    assert.equal(isTermEnded(ended, NOW), true)
    assert.equal(termBlockReason(ended, NOW), MESSAGES.TERM_ENDED)
  })

  test('a running or future term is not blocked', () => {
    assert.equal(termBlockReason(term(), NOW), null)
    assert.equal(termBlockReason(term({ termEnd: new Date('2027-07-01') }), NOW), null)
  })

  test('a term with no termEnd does not crash and is not ended', () => {
    for (const termEnd of [undefined, null]) {
      const open = term({ termEnd })
      assert.equal(isTermEnded(open, NOW), false)
      assert.equal(termBlockReason(open, NOW), null)
    }
    assert.equal(isTermEnded(undefined, NOW), false)
    assert.equal(isTermEnded(term({ termEnd: 'not a date' }), NOW), false)
  })

  test('a passed advising deadline does not block (B4)', () => {
    assert.equal(termBlockReason(term({ advisingDeadline: new Date('2026-10-01') }), NOW), null)
  })
})

describe('response shapes', () => {
  test('student, term and schedule summaries never carry sensitive fields', () => {
    const full = {
      ...student(),
      email: 'x@student.guc.edu.eg',
      passwordHash: 'hash',
      passwordChangedAt: new Date(),
    }
    const studentOut = toStudentSummary(full)
    const scheduleOut = toScheduleSummary({
      _id: id(),
      student: full,
      term: term(),
      status: SCHEDULE_STATUS.DRAFT,
      entries: [],
      version: 1,
      createdBy: { _id: advisorId, fullName: 'Rania', role: ROLES.ADVISOR, passwordHash: 'h' },
    })
    const text = JSON.stringify({ studentOut, scheduleOut, termOut: toTermSummary(term()) })
    for (const key of ['email', 'passwordHash', 'passwordChangedAt', 'token']) {
      assert.equal(text.includes(key), false, `${key} leaked`)
    }
    assert.deepEqual(Object.keys(scheduleOut.createdBy).sort(), ['_id', 'fullName', 'role'])
    assert.equal(String(scheduleOut.student), String(full._id))
  })

  test('preferences keep priority order and last update time (B5)', () => {
    const updatedAt = new Date('2026-11-01T09:30:00Z')
    const priorities = [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_DAYS,
    ]
    const { preference, preferencesSubmitted } = toPreferenceResult({
      _id: id(),
      student: id(),
      term: id(),
      preferredDays: [DAYS.SUNDAY],
      priorities,
      note: 'Mornings',
      updatedAt,
    })
    assert.equal(preferencesSubmitted, true)
    assert.deepEqual(preference.priorities, priorities)
    assert.notEqual(preference.priorities, priorities, 'priorities are copied, not shared')
    assert.equal(preference.updatedAt, updatedAt)
    assert.equal('student' in preference || '_id' in preference, false)
  })

  test('the schedule summary carries reopen details only when reopened (F1)', () => {
    const reopenedAt = new Date('2026-10-12T10:00:00Z')
    const reopened = toScheduleSummary({
      _id: id(),
      status: SCHEDULE_STATUS.DRAFT,
      reopenedAt,
      reopenReason: 'Lab clash',
    })
    assert.equal(reopened.reopenedAt, reopenedAt)
    assert.equal(reopened.reopenReason, 'Lab clash')
    const fresh = toScheduleSummary({ _id: id(), status: SCHEDULE_STATUS.DRAFT })
    assert.equal(fresh.reopenedAt, null)
    assert.equal(fresh.reopenReason, null)
  })

  test('no preferences gives an explicit empty state (B5)', () => {
    assert.deepEqual(toPreferenceResult(null), { preference: null, preferencesSubmitted: false })
  })

  test('only error code 11000 is a duplicate key', () => {
    assert.equal(isDuplicateKeyError({ code: 11000 }), true)
    assert.equal(isDuplicateKeyError({ code: 121 }), false)
    assert.equal(isDuplicateKeyError(undefined), false)
  })
})

// ---- Service with stubbed queries ----

function stubWorld({ studentDoc, termDoc, currentTerm, existing = null, preference = null }) {
  const created = []
  mock.method(User, 'findById', () => query(studentDoc))
  mock.method(Term, 'findById', () => query(termDoc ?? null))
  mock.method(Term, 'findCurrent', async () => currentTerm ?? null)
  // The workflow status also reads the student's requests; none here.
  for (const model of [ExtraHoursRequest, MandatoryRemovalRequest, SlotChangeRequest]) {
    mock.method(model, 'find', () => query([]))
  }
  mock.method(Term, 'find', () => query([]))
  let saved = existing
  mock.method(StudentSchedule, 'findOne', () => query(saved))
  mock.method(StudentSchedule, 'create', async (doc) => {
    created.push(doc)
    saved = { _id: id(), version: 1, createdAt: NOW, updatedAt: NOW, ...doc }
    return saved
  })
  const prefFind = mock.method(Preference, 'findOne', () => query(preference))
  return { created, prefFind }
}

const rejectsWith = (promise, status, message) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, status)
    if (message) assert.equal(error.message, message)
    return true
  })

describe('resolveTerm (B7, B9)', () => {
  test('malformed term ID → 400, nonexistent → 404', async () => {
    stubWorld({ termDoc: null })
    await rejectsWith(resolveTerm('not-an-id'), 400, MESSAGES.INVALID_TERM)
    await rejectsWith(resolveTerm(String(id())), 404, MESSAGES.TERM_NOT_FOUND)
  })

  test('no term configured → 404', async () => {
    stubWorld({ currentTerm: null })
    await rejectsWith(resolveTerm(undefined), 404, MESSAGES.NO_TERM)
  })
})

describe('createDraftSchedule', () => {
  test('creates an empty draft linked to student and term with createdBy (B3, B5)', async () => {
    const s = student()
    const t = term()
    const { created } = stubWorld({ studentDoc: s, currentTerm: t })
    const result = await createDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW })
    assert.equal(created.length, 1)
    assert.deepEqual(created[0], {
      student: s._id,
      term: t._id,
      status: SCHEDULE_STATUS.DRAFT,
      entries: [],
      createdBy: advisorId,
    })
    assert.equal(result.schedule.status, SCHEDULE_STATUS.DRAFT)
    assert.deepEqual(result.schedule.entries, [])
    assert.equal(String(result.term._id), String(t._id))
    assert.equal(result.preference, null)
    assert.equal(result.preferencesSubmitted, false)
    assert.equal(result.workflow.status, ADVISING_WORKFLOW_STATUS.DRAFT)
  })

  test('returns the student’s preferences without writing to them', async () => {
    const s = student()
    const priorities = [PREFERENCE_CATEGORIES.PREFERRED_GROUPS, PREFERENCE_CATEGORIES.AVOIDED_DAYS]
    const pref = { preferredGroups: [2], priorities, updatedAt: NOW }
    const saveSpy = mock.method(Preference.prototype, 'save')
    stubWorld({ studentDoc: s, currentTerm: term(), preference: pref })
    const result = await createDraftSchedule({
      user: coordinator,
      studentId: String(s._id),
      now: NOW,
    })
    assert.equal(result.preferencesSubmitted, true)
    assert.deepEqual(result.preference.priorities, priorities)
    assert.equal(saveSpy.mock.callCount(), 0)
  })

  test('the current-term fallback returning an ended term → 400 (B9)', async () => {
    const s = student()
    const { created } = stubWorld({
      studentDoc: s,
      currentTerm: term({ termEnd: new Date('2026-06-30') }),
    })
    await rejectsWith(
      createDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW }),
      400,
      MESSAGES.TERM_ENDED,
    )
    assert.equal(created.length, 0)
  })

  test('a chosen term without termEnd is accepted', async () => {
    const s = student()
    const t = term({ termEnd: undefined })
    const { created } = stubWorld({ studentDoc: s, termDoc: t })
    await createDraftSchedule({
      user: advisor,
      studentId: String(s._id),
      termId: String(t._id),
      now: NOW,
    })
    assert.equal(created.length, 1)
  })

  test('an existing schedule of any status → 409 and nothing is created (B1)', async () => {
    const statuses = [
      { status: SCHEDULE_STATUS.DRAFT },
      { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW },
      { status: SCHEDULE_STATUS.PROCESSED },
      { status: SCHEDULE_STATUS.DRAFT, reopenedAt: NOW },
    ]
    for (const existing of statuses) {
      mock.restoreAll()
      const s = student()
      const { created } = stubWorld({ studentDoc: s, currentTerm: term(), existing })
      await rejectsWith(
        createDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW }),
        409,
        MESSAGES.ALREADY_EXISTS,
      )
      assert.equal(created.length, 0)
    }
  })

  test('a duplicate-key race on create → the same clear 409', async () => {
    const s = student()
    stubWorld({ studentDoc: s, currentTerm: term() })
    mock.method(StudentSchedule, 'create', async () => {
      throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
    })
    await rejectsWith(
      createDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW }),
      409,
      MESSAGES.ALREADY_EXISTS,
    )
  })

  test('other create errors are not hidden', async () => {
    const s = student()
    stubWorld({ studentDoc: s, currentTerm: term() })
    mock.method(StudentSchedule, 'create', async () => {
      throw new Error('network down')
    })
    await assert.rejects(
      createDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW }),
      /network down/,
    )
  })

  test('wrong students: malformed → 400, missing or normal → 404 (B2)', async () => {
    stubWorld({ studentDoc: null, currentTerm: term() })
    await rejectsWith(
      createDraftSchedule({ user: advisor, studentId: 'bad', now: NOW }),
      400,
      MESSAGES.INVALID_STUDENT,
    )
    await rejectsWith(
      createDraftSchedule({ user: advisor, studentId: String(id()), now: NOW }),
      404,
      MESSAGES.STUDENT_NOT_FOUND,
    )
    mock.restoreAll()
    stubWorld({ studentDoc: student({ role: ROLES.NORMAL_STUDENT }), currentTerm: term() })
    await rejectsWith(
      createDraftSchedule({ user: coordinator, studentId: String(id()), now: NOW }),
      404,
      MESSAGES.STUDENT_NOT_FOUND,
    )
  })

  test('another Advisor → 403 and nothing is created (B10)', async () => {
    const s = student()
    const { created } = stubWorld({ studentDoc: s, currentTerm: term() })
    await rejectsWith(
      createDraftSchedule({ user: otherAdvisor, studentId: String(s._id), now: NOW }),
      403,
      MESSAGES.NOT_ASSIGNED_ADVISOR,
    )
    assert.equal(created.length, 0)
  })
})

describe('getDraftSchedule', () => {
  test('any Advisor may view; canCreate explains why not', async () => {
    const s = student()
    stubWorld({ studentDoc: s, currentTerm: term() })
    const view = await getDraftSchedule({ user: otherAdvisor, studentId: String(s._id), now: NOW })
    assert.equal(view.schedule, null)
    assert.deepEqual(view.canCreate, { allowed: false, reason: MESSAGES.NOT_ASSIGNED_ADVISOR })
  })

  test('the assigned Advisor sees allowed, then "already exists" once a schedule exists', async () => {
    const s = student()
    stubWorld({ studentDoc: s, currentTerm: term() })
    const before = await getDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW })
    assert.deepEqual(before.canCreate, { allowed: true, reason: null })
    mock.restoreAll()
    stubWorld({
      studentDoc: s,
      currentTerm: term(),
      existing: { _id: id(), status: SCHEDULE_STATUS.DRAFT, entries: [], version: 1 },
    })
    const after = await getDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW })
    assert.equal(after.schedule.status, SCHEDULE_STATUS.DRAFT)
    assert.deepEqual(after.canCreate, { allowed: false, reason: MESSAGES.ALREADY_EXISTS })
  })

  test('an ended term is viewable but not creatable', async () => {
    const s = student()
    stubWorld({ studentDoc: s, currentTerm: term({ termEnd: new Date('2026-06-30') }) })
    const view = await getDraftSchedule({ user: advisor, studentId: String(s._id), now: NOW })
    assert.deepEqual(view.canCreate, { allowed: false, reason: MESSAGES.TERM_ENDED })
  })
})
