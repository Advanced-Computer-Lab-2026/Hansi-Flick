import { PAYMENT_STATUS_LABELS, SETTLEMENT_OPTION_LABELS } from '@/constants'
import { formatRecordDate } from './financial-records-format'

const HEADERS = [
  'Student ID',
  'Student',
  'Request',
  'Request ID',
  'Amount (EGP)',
  'Settlement',
  'Transaction reference',
  'Deferred reference',
  'Date',
  'Status',
]

function csvCell(value) {
  if (value == null) return ''
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)

  const text = String(value)
  // Keep spreadsheet programs from interpreting text fields as formulas.
  const needsTextPrefix = /^[=+\-@＝＋－＠]/u.test(text.trimStart()) || /^[\t\r\n]/u.test(text)
  const safeText = needsTextPrefix ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

export function buildFinancialRecordsCsv(records) {
  const rows = records.map((record) => [
    record.studentId,
    record.student,
    record.request,
    record.requestId,
    record.amount,
    SETTLEMENT_OPTION_LABELS[record.settlementOption] ?? record.settlementOption,
    record.transactionReference,
    record.deferredReference,
    formatRecordDate(record.date),
    PAYMENT_STATUS_LABELS[record.status] ?? record.status,
  ])

  const lines = [HEADERS, ...rows].map((row) => row.map(csvCell).join(','))
  // The UTF-8 marker helps Excel display names with non-ASCII characters.
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
