import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import { seedTranscriptFixtures } from './mohy.js'
import { AcademicRecord, Course, User } from '../../models/index.js'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  RECORD_SEASONS,
} from '../../constants/index.js'

test('req 56: fixtures validate, preserve earlier attempts, and rerun without editing history', async () => {
  const catalogue = [1, 2].map(
    (index) =>
      new Course({
        code: `CSEN ${index}01`,
        name: 'Catalogue course',
        creditHours: 6,
        courseType: COURSE_TYPES.CORE,
        curriculum: [{ major: MAJORS.CSEN, semester: 1 }],
      }),
  )
  const users = [],
    records = [],
    courses = [...catalogue]
  const originalExec = mongoose.Query.prototype.exec
  const creates = [User, Course, AcademicRecord].map((model) => [model, model.create])
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    if (this.model === Course)
      return this.op === 'find'
        ? catalogue
        : (courses.find((c) => String(c._id) === String(filter._id)) ?? null)
    if (this.model === User)
      return this.op === 'find' ? [] : (users.find((u) => u.email === filter.email) ?? null)
    if (this.model === AcademicRecord)
      return records.find((r) => String(r._id) === String(filter._id)) ?? null
    throw new Error('Unexpected fixture query')
  }
  for (const [model] of creates) {
    model.create = async (values) => {
      const document = new model(values)
      await document.validate()
      const target = model === User ? users : model === Course ? courses : records
      target.push(document)
      return document
    }
  }
  try {
    const first = await seedTranscriptFixtures()
    const pdfRows = records.filter((r) => String(r.student) === String(first.longStudentId))
    assert.equal(pdfRows.length, 56)
    assert.deepEqual([...new Set(pdfRows.map((r) => r.season))], Object.values(RECORD_SEASONS))
    assert.equal(new Set(pdfRows.map((r) => String(r._id))).size, 56)
    for (const status of Object.values(COURSE_RECORD_STATUS))
      assert.ok(pdfRows.some((r) => r.status === status))
    assert.ok(pdfRows.some((r) => r.grade === null))
    assert.ok(courses.find((c) => c.code === 'CSEN 956').name.includes('قواعد البيانات'))
    const before = JSON.stringify({ users, records, courses })
    const second = await seedTranscriptFixtures()
    assert.equal(String(second.longStudentId), String(first.longStudentId))
    assert.equal(JSON.stringify({ users, records, courses }), before)
    courses.find((c) => c.code === 'CSEN 956').code = 'CSEN 999'
    await assert.rejects(seedTranscriptFixtures(), /course ID is already in use/)
  } finally {
    mongoose.Query.prototype.exec = originalExec
    for (const [model, create] of creates) model.create = create
  }
})
