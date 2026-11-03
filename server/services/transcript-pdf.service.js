import { fileURLToPath } from 'node:url'
import bidiFactory from 'bidi-js'
import { openSync } from 'fontkit'
import PDFDocument from 'pdfkit'
import {
  TRANSCRIPT_HEADINGS,
  cumulativeGpaLine,
  transcriptCells,
  transcriptSections,
} from './transcript-format.js'
import AppError from '../utils/app-error.js'

const bidi = bidiFactory()
const regular = fileURLToPath(new URL('./transcript-fonts/DejaVuSans.ttf', import.meta.url))
const bold = fileURLToPath(new URL('./transcript-fonts/DejaVuSans-Bold.ttf', import.meta.url))
const coverage = openSync(regular)
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
// Semester | Course name | Numeric | Grade | Hours, as on the GUC transcript.
const widths = [70, 251, 66, 64, 60]
const headings = TRANSCRIPT_HEADINGS
const left = 42
const lineHeight = 15
// Shape entire directional runs. PDFKit's default word cache otherwise lays out
// RTL words separately, losing their order and the spaces between them.
const shaping = { features: [] }

// Arrange directional runs visually while leaving each Arabic run in logical
// order for PDFKit/fontkit's contextual shaping. Never reverse Arabic letters.
function visualRuns(text) {
  const embedding = bidi.getEmbeddingLevels(text)
  const indices = Array.from({ length: text.length }, (_, i) => i)
  for (const [start, end] of bidi.getReorderSegments(text, embedding)) {
    const reversed = indices.slice(start, end + 1).reverse()
    indices.splice(start, reversed.length, ...reversed)
  }
  const mirrored = bidi.getMirroredCharactersMap(text, embedding)
  const runs = []
  for (let i = 0; i < indices.length;) {
    const rtl = embedding.levels[indices[i]] % 2 === 1
    const run = [indices[i++]]
    while (
      i < indices.length &&
      indices[i] === run.at(-1) + (rtl ? -1 : 1) &&
      (embedding.levels[indices[i]] % 2 === 1) === rtl
    )
      run.push(indices[i++])
    if (rtl) run.reverse()
    runs.push(run.map((index) => mirrored.get(index) ?? text[index]).join(''))
  }
  return { runs, rtl: embedding.paragraphs[0]?.level % 2 === 1 }
}

export async function generateTranscriptPdf(transcript) {
  // The result stays in memory, and the controller sends headers only after success.
  const doc = new PDFDocument({
    size: 'A4',
    margin: left,
    bufferPages: true,
    info: { Title: `Transcript ${transcript.academicYear}` },
  })
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  // Attach a handler immediately, including when layout fails before doc.end().
  finished.catch(() => {})
  try {
    doc.registerFont('Body', regular).registerFont('Heading', bold).font('Body').fontSize(10)
    const bottom = doc.page.height - 65
    let y = left
    const measure = (text) =>
      visualRuns(text).runs.reduce((sum, run) => sum + doc.widthOfString(run, shaping), 0)
    const lines = (value, width) => {
      const text = String(value).replace(/\r\n?/g, '\n')
      for (const character of text) {
        if (!/\s/u.test(character) && !coverage.hasGlyphForCodePoint(character.codePointAt(0))) {
          throw new AppError(
            422,
            'The transcript contains a character unsupported by the PDF font. Please contact the coordinator',
          )
        }
      }
      const result = []
      for (const paragraph of text.split('\n')) {
        let line = ''
        for (const word of paragraph.split(/\s+/u)) {
          const candidate = line ? `${line} ${word}` : word
          if (measure(candidate) <= width) {
            line = candidate
            continue
          }
          if (line) {
            result.push(line)
            line = ''
          }
          for (const { segment } of graphemes.segment(word)) {
            if (measure(line + segment) > width && line) {
              result.push(line)
              line = ''
            }
            line += segment
          }
        }
        result.push(line)
      }
      return result
    }
    const draw = (text, x, baseline, width) => {
      const { runs, rtl } = visualRuns(text)
      let offset = rtl ? width - measure(text) : 0
      for (const run of runs) {
        doc.text(run, x + offset, baseline, { ...shaping, lineBreak: false })
        offset += doc.widthOfString(run, shaping)
      }
    }
    const paragraph = (value, size = 10, heading = false) => {
      doc.font(heading ? 'Heading' : 'Body').fontSize(size)
      for (const line of lines(value, 511)) {
        if (y + size + 7 > bottom) {
          doc.addPage()
          y = left
        }
        draw(line, left, y, 511)
        y += size + 7
      }
    }
    const identity = () => {
      paragraph('Transcript', 18, true)
      paragraph(transcript.student.fullName, 12)
      paragraph(`Student ID: ${transcript.student.studentId}`)
      paragraph(`Academic year: ${transcript.academicYear}`)
      y += 12
    }
    identity()
    if (transcript.issues.length) {
      paragraph('Academic data needs attention', 11, true)
      for (const issue of transcript.issues) {
        paragraph(`${issue.message}${issue.recordId ? ` (record ${issue.recordId})` : ''}`)
      }
      y += 12
    }
    for (const section of transcriptSections(transcript)) {
      const tableHeader = (continued = false) => {
        paragraph(`${section.label}${continued ? ' (continued)' : ''}`, 12, true)
        doc.font('Heading').fontSize(10)
        const cells = headings.map((value, index) => lines(value, widths[index] - 12))
        const height = Math.max(...cells.map((cell) => cell.length)) * lineHeight + 12
        doc.rect(left, y, 511, height).fill('#eeeeee')
        doc.fillColor('#222222')
        let x = left
        cells.forEach((cell, index) => {
          cell.forEach((line, n) => draw(line, x + 6, y + 6 + n * lineHeight, widths[index] - 12))
          x += widths[index]
        })
        y += height
        doc.font('Body').fontSize(10)
      }
      if (y + 105 > bottom) {
        doc.addPage()
        y = left
        identity()
      }
      tableHeader()
      for (const record of section.records) {
        const cells = transcriptCells(record, transcript.student).map((value, index) =>
          lines(value, widths[index] - 12),
        )
        const height = Math.max(...cells.map((cell) => cell.length)) * lineHeight + 16
        if (y + height > bottom) {
          doc.addPage()
          y = left
          identity()
          tableHeader(true)
        }
        // Keep each attempt intact and readable; never shrink, truncate or lose it.
        if (y + height > bottom) {
          throw new AppError(
            422,
            'A transcript record is too long to fit on a PDF page. Please contact the coordinator',
          )
        }
        let x = left
        cells.forEach((cell, index) => {
          cell.forEach((line, n) => draw(line, x + 6, y + 8 + n * lineHeight, widths[index] - 12))
          x += widths[index]
        })
        y += height
        doc
          .moveTo(left, y)
          .lineTo(left + 511, y)
          .strokeColor('#cccccc')
          .stroke()
      }
      // "Semester GPA in Current Study Group" row, as on the GUC transcript.
      const summaryHeight = lineHeight + 16
      if (y + summaryHeight > bottom) {
        doc.addPage()
        y = left
        identity()
        tableHeader(true)
      }
      doc.rect(left, y, 511, summaryHeight).fill('#f5f5f5')
      doc.fillColor('#222222').font('Heading').fontSize(10)
      const summaryCells = [
        '',
        'Semester GPA in Current Study Group',
        section.summary.gpa,
        '',
        section.summary.hours,
      ]
      let summaryX = left
      summaryCells.forEach((value, index) => {
        draw(String(value), summaryX + 6, y + 8, widths[index] - 12)
        summaryX += widths[index]
      })
      doc.font('Body').fontSize(10)
      y += summaryHeight + 20
    }
    if (transcript.records.length) {
      paragraph(cumulativeGpaLine(transcript.student), 11, true)
      paragraph(new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo' }), 9)
    }
    const pages = doc.bufferedPageRange()
    for (let index = 0; index < pages.count; index++) {
      doc.switchToPage(index)
      doc.font('Body').fontSize(9).fillColor('#444444')
      doc.text(`Page ${index + 1} of ${pages.count}`, left, doc.page.height - 55, {
        width: 511,
        align: 'right',
        lineBreak: false,
      })
    }
    doc.end()
    return await finished
  } catch (error) {
    doc.destroy()
    throw error
  }
}
