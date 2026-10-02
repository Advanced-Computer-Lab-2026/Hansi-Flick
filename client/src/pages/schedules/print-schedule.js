import { DAY_LABELS, DAY_ORDER, SLOT_TYPE_LABELS, TIME_SLOTS } from '@/constants'
import { formatDate } from './schedule-helpers'

// Req 49: opens a printable copy of a processed schedule in a new window and
// starts printing; the browser's print dialog also offers "Save as PDF".
// It's a separate plain document, so the app's sidebar and top bar aren't printed.

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  )

const PRINT_STYLES = `
  body { font-family: Georgia, 'Times New Roman', serif; color: black; margin: 24px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  p.meta { margin: 0 0 16px; font-size: 12px; color: dimgray; }
  table { border-collapse: collapse; width: 100%; font-size: 11px; margin-bottom: 18px; }
  th, td { border: 1px solid gray; padding: 5px; text-align: left; vertical-align: top; }
  th { background: whitesmoke; }
  .code { font-family: 'Courier New', monospace; font-weight: bold; }
  .off { background: whitesmoke; color: gray; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  @page { size: landscape; margin: 12mm; }
`

function weekGrid(schedule) {
  const classesAt = (day, slot) =>
    schedule.entries.flatMap((entry) =>
      entry.slots
        .filter((s) => s.day === day && s.startTime >= slot.startTime && s.startTime < slot.endTime)
        .map(
          (s) =>
            `<div><span class="code">${escapeHtml(entry.course.code)}</span><br>${escapeHtml(SLOT_TYPE_LABELS[s.slotType])} ${escapeHtml(s.groupNumber)} · ${escapeHtml(s.room)}</div>`,
        ),
    )
  const busyDays = new Set(schedule.entries.flatMap((e) => e.slots.map((s) => s.day)))
  const header = DAY_ORDER.map(
    (day) => `<th>${DAY_LABELS[day]}${busyDays.has(day) ? '' : ' (off)'}</th>`,
  ).join('')
  const rows = TIME_SLOTS.map(
    (slot) =>
      `<tr><th>${slot.startTime}–${slot.endTime}</th>${DAY_ORDER.map(
        (day) =>
          `<td class="${busyDays.has(day) ? '' : 'off'}">${classesAt(day, slot).join('')}</td>`,
      ).join('')}</tr>`,
  ).join('')
  return `<table><thead><tr><th>Time</th>${header}</tr></thead><tbody>${rows}</tbody></table>`
}

function courseList(schedule) {
  const rows = schedule.entries
    .map(
      (entry) =>
        `<tr><td class="code">${escapeHtml(entry.course.code)}</td><td>${escapeHtml(entry.course.name)}</td><td>${entry.slots
          .map(
            (s) =>
              `${escapeHtml(SLOT_TYPE_LABELS[s.slotType])} ${escapeHtml(s.groupNumber)}: ${escapeHtml(DAY_LABELS[s.day])} ${escapeHtml(s.startTime)}–${escapeHtml(s.endTime)}, ${escapeHtml(s.room)}`,
          )
          .join('<br>')}</td><td>${escapeHtml(entry.course.creditHours)}</td></tr>`,
    )
    .join('')
  return `<table><thead><tr><th>Code</th><th>Course</th><th>Lecture, tutorial and lab</th><th>Credit hours</th></tr></thead><tbody>${rows}<tr><th colspan="3">Total</th><th>${escapeHtml(schedule.totalCreditHours)}</th></tr></tbody></table>`
}

export function printSchedule({ schedule, term, student }) {
  const title = `${student.fullName} – ${term.label} schedule`
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_STYLES}</style></head><body>
    <h1>${escapeHtml(term.label)} schedule</h1>
    <p class="meta">${escapeHtml(student.fullName)} · ${escapeHtml(student.studentId)}${schedule.studyGroup !== null ? ` · Group ${escapeHtml(schedule.studyGroup)}` : ''} · Final since ${escapeHtml(formatDate(schedule.processedAt))} · Printed ${escapeHtml(formatDate(new Date()))}</p>
    ${weekGrid(schedule)}
    <h2>Registered courses</h2>
    ${courseList(schedule)}
  </body></html>`

  const printWindow = window.open('', '_blank')
  if (!printWindow) return false
  printWindow.document.write(html)
  printWindow.document.close()
  printWindow.focus()
  printWindow.print()
  return true
}
