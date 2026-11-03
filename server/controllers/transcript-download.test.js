import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchTranscriptPdf } from '../../client/src/pages/student-workspace/transcript-download.js'
import { transcriptFilename } from '../../client/src/pages/student-workspace/transcript-format.js'

const transcript = {
  student: { studentId: '56-56001' },
  academicYear: '2025/2026',
  revision: 'revision',
}
test('req 56: the existing unwrapped API receives binary mode and the displayed revision', async () => {
  const signal = new AbortController().signal
  const pdf = new Blob(['%PDF-1.7\n'], { type: 'application/pdf' })
  const api = {
    get: async (url, options) => {
      assert.equal(url, '/students/me/transcripts/pdf')
      assert.deepEqual(options, {
        params: { academicYear: '2025/2026', revision: 'revision' },
        responseType: 'blob',
        signal,
      })
      return pdf
    },
  }
  assert.equal(await fetchTranscriptPdf(api, 'me', transcript, signal), pdf)
  assert.equal(transcriptFilename(transcript), 'transcript-56-56001-2025-2026.pdf')
  assert.equal(
    transcriptFilename({ ...transcript, student: { studentId: '../../bad\r\n"ID' } }).includes('/'),
    false,
  )
})
test('req 56: JSON, HTML and mislabeled error bodies are never treated as PDFs', async () => {
  for (const blob of [
    new Blob(['{}'], { type: 'application/json' }),
    new Blob(['<html>Error</html>'], { type: 'text/html' }),
    new Blob(['{}'], { type: 'application/pdf' }),
  ]) {
    await assert.rejects(
      fetchTranscriptPdf({ get: async () => blob }, 'me', transcript),
      /did not return a PDF/,
    )
  }
})
test('req 56: binary Axios errors retain the server message and refresh status', async () => {
  for (const [status, message] of [
    [401, 'Session expired'],
    [403, 'Access denied'],
    [409, 'Refresh transcript'],
    [500, 'Generation failed'],
  ]) {
    const api = {
      get: async () => {
        throw {
          response: {
            status,
            data: new Blob([JSON.stringify({ message })], { type: 'application/json' }),
          },
        }
      },
    }
    await assert.rejects(
      fetchTranscriptPdf(api, 'me', transcript),
      (error) => error.message === message && error.status === status,
    )
  }
  await assert.rejects(
    fetchTranscriptPdf(
      {
        get: async () => {
          throw { response: { data: new Blob(['<html>error</html>']) } }
        },
      },
      'me',
      transcript,
    ),
    /Could not download/,
  )
})

test('req 55–56: the server and client transcript formats stay identical', async () => {
  const client = await import('../../client/src/pages/student-workspace/transcript-format.js')
  const server = await import('../services/transcript-format.js')
  assert.deepEqual(Object.keys(server).sort(), Object.keys(client).sort())
  const course = { code: 'CSEN 102', name: 'Introduction', creditHours: 6 }
  const sample = {
    ...transcript,
    student: { studentId: '../../bad\r\n"ID' },
    records: [
      { season: 'spring', status: 'passed', grade: 1.3, course },
      { season: 'winter', status: 'failed', grade: 5, course },
      { season: 'custom', status: 'unknown', grade: null, courseId: 'x' },
    ],
  }
  for (const grade of [null, 1, 1.15, 5]) {
    assert.equal(server.formatTranscriptGrade(grade), client.formatTranscriptGrade(grade))
  }
  for (const record of sample.records) {
    assert.deepEqual(server.transcriptCells(record), client.transcriptCells(record))
  }
  assert.deepEqual(server.transcriptSections(sample), client.transcriptSections(sample))
  assert.equal(server.transcriptFilename(sample), client.transcriptFilename(sample))
})

test('transcript periods use GUC names in date order with a GPA and hours row', async () => {
  const format = await import('../services/transcript-format.js')
  const course = (creditHours, semester) => ({
    code: 'CSEN 101',
    name: 'Course',
    creditHours,
    curriculum: [{ major: 'CSEN', semester }],
  })
  const sections = format.transcriptSections({
    academicYear: '2026/2027',
    records: [
      { season: 'summer', status: 'passed', grade: 2, course: course(4, 2) },
      { season: 'firstMakeup', status: 'passed', grade: 3, course: course(4, 1) },
      { season: 'winter', status: 'passed', grade: 1, course: course(6, 1) },
      { season: 'winter', status: 'failed', grade: 5, course: course(2, 1) },
      { season: 'winter', status: 'current', grade: null, course: course(4, 1) },
    ],
  })
  assert.deepEqual(
    sections.map((section) => section.label),
    [
      'Winter 2026',
      'Spring 2027 February Makeup',
      'Spring 2027',
      'Summer 2027 Round 1',
      'Summer 2027 Second Makeup',
    ],
  )
  // (1 * 6 + 5 * 2) / 8 = 2.00; the current course adds hours but no grade.
  assert.deepEqual(sections[0].summary, { gpa: '2.00', hours: 12 })
  const student = { major: 'CSEN', faculty: 'MET', gpa: 1.2 }
  assert.deepEqual(format.transcriptCells(sections[0].records[0], student), [
    1,
    'CSEN 101 Course',
    '1.00',
    'A',
    6,
  ])
  assert.deepEqual(format.transcriptCells(sections[0].records[2], student).slice(2, 4), [
    '—',
    'Current',
  ])
  assert.equal(
    format.cumulativeGpaLine(student),
    'Current cumulative GPA for Media Engineering and Technology: 1.20',
  )
})

test('ungraded years retain all period tables with zero hours and no invented GPA', async () => {
  for (const module of [
    '../services/transcript-format.js',
    '../../client/src/pages/student-workspace/transcript-format.js',
  ]) {
    const { transcriptSections } = await import(module)
    const sections = transcriptSections({ academicYear: '2026/2027', records: [] })
    assert.equal(sections.length, 5)
    assert.equal(sections[0].label, 'Winter 2026')
    assert.equal(sections[1].label, 'Spring 2027 February Makeup')
    for (const section of sections) {
      assert.deepEqual(section.records, [])
      assert.deepEqual(section.summary, { gpa: '—', hours: 0 })
    }
  }
})
