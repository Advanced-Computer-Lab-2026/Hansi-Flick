import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose from 'mongoose'
import { copiedGroup, copiedOffering, offeringConflicts } from './offerings-duplication.js'
import { duplicateOfferings } from './offerings.service.js'
import Slot from '../models/slot.model.js'
import { Course, CourseOffering, Term } from '../models/index.js'
import {
  DAYS,
  MAJORS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  PUBLICATION_STATUS,
  SLOT_TYPES,
  TIME_SLOTS,
} from '../constants/index.js'

const id = () => new mongoose.Types.ObjectId()
const meeting = (overrides = {}) => ({
  day: DAYS.SUNDAY,
  startTime: TIME_SLOTS[0].startTime,
  endTime: TIME_SLOTS[0].endTime,
  room: 'C7.201',
  frequency: MEETING_FREQUENCIES.WEEKLY,
  ...overrides,
})
const group = (offering, overrides = {}) => ({
  _id: id(),
  offering,
  slotType: SLOT_TYPES.LECTURE,
  groupNumber: 1,
  maxCapacity: 25,
  assignedCount: 19,
  meetings: [meeting()],
  ...overrides,
})

test('copy allowlists exclude identity, publication, enrollment and history', async () => {
  const source = {
    _id: id(),
    course: id(),
    term: id(),
    instructors: ['Dr A'],
    eligibleGroups: [{ major: MAJORS.CSEN, semester: 3 }],
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    publishedAt: new Date(),
    history: ['old'],
    createdAt: new Date(),
  }
  const target = id()
  const offering = copiedOffering(source, target)
  assert.deepEqual(
    Object.keys(offering).sort(),
    ['course', 'term', 'instructors', 'eligibleGroups', 'publicationStatus', 'copiedFrom'].sort(),
  )
  assert.equal(offering.publicationStatus, PUBLICATION_STATUS.DRAFT)
  assert.equal(offering.term, target)
  assert.equal(offering.copiedFrom, source._id)
  assert.deepEqual(offering.eligibleGroups, source.eligibleGroups)
  assert.notEqual(offering.eligibleGroups[0], source.eligibleGroups[0])
  const original = group(source._id, { remainingCapacity: 6, history: ['old'] })
  const values = copiedGroup(original, id(), target)
  assert.deepEqual(
    Object.keys(values).sort(),
    [
      'offering',
      'term',
      'slotType',
      'groupNumber',
      'maxCapacity',
      'assignedCount',
      'meetings',
    ].sort(),
  )
  const copy = new Slot(values)
  await copy.validate()
  assert.notEqual(String(copy._id), String(original._id))
  assert.equal(copy.assignedCount, 0)
  assert.equal(copy.remainingCapacity, 25)
  assert.deepEqual(values.meetings, original.meetings)
  assert.notEqual(values.meetings[0], original.meetings[0])
})

test('child group links and biweekly meeting parity are retained', () => {
  const original = group(id(), {
    slotType: SLOT_TYPES.LAB,
    groupNumber: 24,
    lectureGroup: 2,
    meetings: [meeting({ frequency: MEETING_FREQUENCIES.BIWEEKLY, weeks: MEETING_WEEKS.EVEN })],
  })
  const copy = copiedGroup(original, id(), id())
  assert.equal(copy.groupNumber, 24)
  assert.equal(copy.lectureGroup, 2)
  assert.deepEqual(copy.meetings, original.meetings)
})

test('flags room and potential instructor clashes using normalized names', () => {
  const a = {
    _id: id(),
    instructors: [' Dr A '],
    course: { code: 'CSEN 401', name: 'Test course' },
    term: { academicYear: '2026/2027', season: 'winter' },
  }
  const b = { _id: id(), instructors: ['dr a'] }
  const groups = [group(a._id), group(b._id, { meetings: [meeting({ room: ' c7.201 ' })] })]
  const conflicts = offeringConflicts([a, b], groups)
  assert.deepEqual(
    conflicts.map((c) => c.type),
    ['room', 'instructor'],
  )
  assert.deepEqual(conflicts[0].offeringIds, [String(a._id), String(b._id)])
  assert.equal(conflicts[0].groups[0].courseCode, 'CSEN 401')
  assert.equal(conflicts[0].groups[0].groupNumber, 1)
  assert.equal(conflicts[0].groups[0].term.academicYear, '2026/2027')
  assert.equal(conflicts[0].groups[1].meeting.room, ' c7.201 ')
  groups[1].meetings[0].room = 'C7.202'
  assert.deepEqual(
    offeringConflicts([a, b], groups).map((c) => c.type),
    ['instructor'],
  )
})

test('opposite biweekly parity and different days do not clash', () => {
  const a = { _id: id(), instructors: ['Dr A'] }
  const b = { _id: id(), instructors: ['Dr A'] }
  const groups = [
    group(a._id, {
      meetings: [meeting({ frequency: MEETING_FREQUENCIES.BIWEEKLY, weeks: MEETING_WEEKS.ODD })],
    }),
    group(b._id, {
      meetings: [meeting({ frequency: MEETING_FREQUENCIES.BIWEEKLY, weeks: MEETING_WEEKS.EVEN })],
    }),
  ]
  assert.deepEqual(offeringConflicts([a, b], groups), [])
  groups[1].meetings = [meeting({ day: DAYS.TUESDAY })]
  assert.deepEqual(offeringConflicts([a, b], groups), [])
})

test('same offering groups report room collisions without inventing instructor assignments', () => {
  const a = { _id: id(), instructors: ['Dr A'] }
  assert.deepEqual(
    offeringConflicts([a], [group(a._id), group(a._id)]).map((c) => c.type),
    ['room'],
  )
})

test('invalid duplication requests fail before database access', async () => {
  await assert.rejects(duplicateOfferings(null), /Send an object/)
  await assert.rejects(
    duplicateOfferings({ sourceTerm: 'bad', targetTerm: String(id()) }),
    /valid sourceTerm/,
  )
  const term = String(id())
  await assert.rejects(
    duplicateOfferings({ sourceTerm: term, targetTerm: term }),
    /different target/,
  )
  await assert.rejects(
    duplicateOfferings({
      sourceTerm: term,
      targetTerm: String(id()),
      publicationStatus: 'published',
    }),
    /cannot be supplied/,
  )
})

test('service copies published and draft offerings, skips existing courses, and is repeatable', async (t) => {
  const sourceTerm = String(id())
  const targetTerm = String(id())
  const sources = [PUBLICATION_STATUS.PUBLISHED, PUBLICATION_STATUS.DRAFT].map((status) => ({
    _id: id(),
    course: id(),
    term: sourceTerm,
    instructors: ['Dr A'],
    eligibleGroups: [{ major: MAJORS.CSEN, semester: 3 }],
    publicationStatus: status,
  }))
  const existingCourse = id()
  sources.push({ ...sources[0], _id: id(), course: existingCourse })
  const existing = { ...sources[0], _id: id(), course: existingCourse, term: targetTerm }
  const offerings = [...sources, existing]
  const groups = sources.map((offering) => group(offering._id, { term: sourceTerm }))
  const before = JSON.stringify({ sources, existing, groups })
  const query = (value) => ({
    session: () => query(value),
    populate: () => query(value),
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  })
  t.mock.method(mongoose, 'startSession', async () => ({
    withTransaction: async (work) => work(),
    endSession: async () => {},
  }))
  t.mock.method(Term, 'findById', (termId) =>
    query({
      _id: termId,
      termStart: new Date(termId === sourceTerm ? '2025-10-01' : '2026-10-01'),
      increment() {},
      async save() {},
    }),
  )
  t.mock.method(Course, 'findById', (courseId) => query({ _id: courseId }))
  t.mock.method(CourseOffering, 'find', ({ term }) =>
    query(offerings.filter((offering) => String(offering.term) === String(term))),
  )
  t.mock.method(Slot, 'find', (filter) =>
    query(
      groups.filter((slot) =>
        Object.entries(filter).every(([key, value]) => String(slot[key]) === String(value)),
      ),
    ),
  )
  t.mock.method(CourseOffering.prototype, 'save', async function () {
    await this.validate()
    offerings.push(this.toObject())
    return this
  })
  t.mock.method(Slot.prototype, 'save', async function () {
    await this.validate()
    groups.push(this.toObject())
    return this
  })
  const result = await duplicateOfferings({ sourceTerm, targetTerm })
  assert.equal(result.copied.length, 2)
  assert.equal(result.skipped.length, 1)
  assert.equal(result.conflicts.length, 2)
  const copies = offerings.filter((offering) => offering.copiedFrom)
  assert.equal(copies.length, 2)
  assert.ok(copies.every((offering) => offering.publicationStatus === PUBLICATION_STATUS.DRAFT))
  assert.ok(
    groups
      .filter((slot) => String(slot.term) === targetTerm)
      .every((slot) => slot.assignedCount === 0),
  )
  assert.equal(JSON.stringify({ sources, existing, groups: groups.slice(0, 3) }), before)
  const again = await duplicateOfferings({ sourceTerm, targetTerm })
  assert.equal(again.copied.length, 0)
  assert.equal(again.skipped.length, 3)
  assert.equal(offerings.length, 6)
})
