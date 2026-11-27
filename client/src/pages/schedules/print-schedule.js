import {
  DAY_LABELS,
  DAY_ORDER,
  MEETING_FREQUENCIES,
  meetingFrequencyLabel,
  SLOT_TYPE_LABELS,
  TIME_SLOTS,
  formatTimeRange,
} from '@/constants'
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

// One item per meeting: a group that meets twice a week prints twice.
const meetingsOf = (schedule) =>
  schedule.entries.flatMap((entry) =>
    entry.slots.flatMap((s) => s.meetings.map((meeting) => ({ entry, slot: s, meeting }))),
  )

const everyOtherWeek = (meeting) =>
  meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
    ? ` (${meetingFrequencyLabel(meeting).toLowerCase()})`
    : ''

function weekGrid(schedule) {
  const all = meetingsOf(schedule)
  const classesAt = (day, timeSlot) =>
    all
      .filter(
        ({ meeting }) =>
          meeting.day === day &&
          meeting.startTime >= timeSlot.startTime &&
          meeting.startTime < timeSlot.endTime,
      )
      .map(
        ({ entry, slot, meeting }) =>
          `<div><span class="code">${escapeHtml(entry.course.code)}</span><br>${escapeHtml(SLOT_TYPE_LABELS[slot.slotType])} ${escapeHtml(slot.groupNumber)} · ${escapeHtml(meeting.room)}${escapeHtml(everyOtherWeek(meeting))}</div>`,
      )
  const busyDays = new Set(all.map(({ meeting }) => meeting.day))
  const header = TIME_SLOTS.map(
    (timeSlot) =>
      `<th scope="col">Slot ${timeSlot.number}<br>${formatTimeRange(timeSlot.startTime, timeSlot.endTime)}</th>`,
  ).join('')
  const rows = DAY_ORDER.map(
    (day) =>
      `<tr><th scope="row">${DAY_LABELS[day]}${busyDays.has(day) ? '' : ' (off)'}</th>${TIME_SLOTS.map(
        (timeSlot) =>
          `<td class="${busyDays.has(day) ? '' : 'off'}">${classesAt(day, timeSlot).join('')}</td>`,
      ).join('')}</tr>`,
  ).join('')
  return `<table><thead><tr><th scope="col">Day</th>${header}</tr></thead><tbody>${rows}</tbody></table>`
}

function courseList(schedule) {
  const rows = schedule.entries
    .map(
      (entry) =>
        `<tr><td class="code">${escapeHtml(entry.course.code)}</td><td>${escapeHtml(entry.course.name)}</td><td>${entry.slots
          .flatMap((s) =>
            s.meetings.map(
              (meeting) =>
                `${escapeHtml(SLOT_TYPE_LABELS[s.slotType])} ${escapeHtml(s.groupNumber)}: ${escapeHtml(DAY_LABELS[meeting.day])} ${escapeHtml(formatTimeRange(meeting.startTime, meeting.endTime))}, ${escapeHtml(meeting.room)}${escapeHtml(everyOtherWeek(meeting))}`,
            ),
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
