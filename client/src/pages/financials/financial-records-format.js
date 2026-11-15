import { PAYMENT_STATUS } from '@/constants'

// Owner: Arwa. Formatting shared by the financial-records list, details and CSV export.

// Status pill colors, the same as the extra-hours payments page.
export function paymentTone(status) {
  switch (status) {
    case PAYMENT_STATUS.PAID:
      return 'success'
    case PAYMENT_STATUS.OUTSTANDING:
      return 'info'
    case PAYMENT_STATUS.PENDING:
      return 'warning'
    case PAYMENT_STATUS.FAILED:
      return 'danger'
    default:
      return 'neutral'
  }
}

export function formatRecordDate(value) {
  if (value == null || value === '') return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB')
}

// "YYYY-MM-DD" in local time, to compare with a date input's value.
export function toLocalDateInputValue(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
