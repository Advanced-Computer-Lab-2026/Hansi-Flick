import PDFDocument from 'pdfkit'
import { PAYMENT_METHODS, PAYMENT_STATUS, SETTLEMENT_OPTIONS } from '../constants/index.js'
import AppError from '../utils/app-error.js'

// Owner: Adham (req 94). Generates official PDF documents for settled extra-hours:
// - A "Payment Receipt" for pay-now payments (includes method and transaction reference).
// - A "Deferred Payment Confirmation" for deferred charges (includes the related
//   installment, amount due and confirmation date; strictly NOT labelled a paid receipt).

function formatDate(date) {
  if (!date) return '—'
  return new Date(date).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function receiptFilename(payment) {
  if (payment.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT) {
    const ref = payment.deferredReference || payment._id
    return `deferred-confirmation-${ref}.pdf`
  }
  const ref = payment.transactionReference || payment._id
  return `payment-receipt-${ref}.pdf`
}

export async function generatePaymentReceiptPdf({ payment, request, student, installmentTerm }) {
  if (
    payment.status !== PAYMENT_STATUS.PAID &&
    payment.settlementOption !== SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
  ) {
    throw new AppError(
      400,
      'A receipt or confirmation is only available for paid payments or confirmed deferred charges',
    )
  }

  const isDeferred = payment.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
  const doc = new PDFDocument({
    size: 'A4',
    margin: 45,
    info: {
      Title: isDeferred
        ? `Deferred Payment Confirmation - ${payment.deferredReference}`
        : `Payment Receipt - ${payment.transactionReference}`,
      Author: 'German University in Cairo',
    },
  })

  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  try {
    const pageWidth = doc.page.width
    const margin = 45
    const contentWidth = pageWidth - margin * 2

    // Header banner
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#111827')
    doc.text('GERMAN UNIVERSITY IN CAIRO', margin, 45)
    doc.font('Helvetica').fontSize(10).fillColor('#4B5563')
    doc.text('University Schedule Management System · Financial Affairs', margin, 65)

    // Document Title
    const title = isDeferred ? 'DEFERRED PAYMENT CONFIRMATION' : 'PAYMENT RECEIPT'
    const titleColor = isDeferred ? '#1E40AF' : '#065F46'
    doc.rect(margin, 85, contentWidth, 32).fill(isDeferred ? '#EFF6FF' : '#ECFDF5')
    doc.font('Helvetica-Bold').fontSize(13).fillColor(titleColor)
    doc.text(title, margin + 12, 95)
    // Starts after the title so the two never touch.
    const afterTitle = margin + 12 + doc.widthOfString(title) + 8

    if (isDeferred) {
      doc.font('Helvetica').fontSize(8).fillColor('#1E40AF')
      doc.text('(Official confirmation of tuition deferral — not a paid receipt)', afterTitle, 99)
    }

    // Metadata Grid
    let y = 130
    const col1 = margin
    const col2 = margin + 260

    doc.font('Helvetica-Bold').fontSize(9).fillColor('#374151')
    doc.text('Student Information', col1, y)
    doc.text('Document Details', col2, y)

    y += 15
    doc.font('Helvetica').fontSize(9).fillColor('#1F2937')
    doc.text(`Full Name: ${student.fullName || '—'}`, col1, y)
    doc.text(
      isDeferred
        ? `Deferred Ref: ${payment.deferredReference || '—'}`
        : `Transaction Ref: ${payment.transactionReference || '—'}`,
      col2,
      y,
    )

    y += 14
    doc.text(`Student ID: ${student.studentId || '—'}`, col1, y)
    doc.text(
      isDeferred
        ? `Confirmation Date: ${formatDate(payment.createdAt)}`
        : `Date Paid: ${formatDate(payment.paidAt || payment.createdAt)}`,
      col2,
      y,
    )

    y += 14
    doc.text(`Email: ${student.email || '—'}`, col1, y)
    doc.text(`Request Reference: ${request?.reference || '—'}`, col2, y)

    y += 14
    if (isDeferred) {
      const termLabel = installmentTerm
        ? `${installmentTerm.academicYear} ${installmentTerm.season}`
        : 'Next academic term'
      doc.text(`Installment Term: ${termLabel}`, col2, y)
    } else {
      const methodLabel =
        payment.method === PAYMENT_METHODS.WALLET ? 'Student Wallet' : 'Payment Gateway (Card)'
      doc.text(`Payment Method: ${methodLabel}`, col2, y)
    }

    // Course items breakdown table
    y += 30
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827')
    doc.text('Extra Credit Hours Breakdown', margin, y)

    y += 15
    // Table Header
    doc.rect(margin, y, contentWidth, 20).fill('#F3F4F6')
    doc.fillColor('#374151').font('Helvetica-Bold').fontSize(8)
    doc.text('Course Code', margin + 8, y + 6)
    doc.text('Course Name', margin + 90, y + 6)
    doc.text('Type', margin + 260, y + 6)
    doc.text('Hours', margin + 330, y + 6, { width: 40, align: 'right' })
    doc.text('Rate (EGP/h)', margin + 380, y + 6, { width: 60, align: 'right' })
    doc.text('Subtotal (EGP)', margin + 440, y + 6, { width: 60, align: 'right' })

    y += 20
    doc.font('Helvetica').fontSize(8).fillColor('#1F2937')
    const items = request?.items ?? []
    for (const item of items) {
      const code = item.course?.code || '—'
      const name = item.course?.name || '—'
      const typeLabel = item.isRepeat ? 'Repeated' : 'New'
      const hours = String(item.creditHours ?? '—')
      const rate = `${item.pricePerHour ?? 0}`
      const subtotal = `${(item.subtotal ?? 0).toFixed(2)}`

      doc.text(code, margin + 8, y + 5)
      doc.text(name, margin + 90, y + 5, { width: 160 })
      doc.text(typeLabel, margin + 260, y + 5)
      doc.text(hours, margin + 330, y + 5, { width: 40, align: 'right' })
      doc.text(rate, margin + 380, y + 5, { width: 60, align: 'right' })
      doc.text(subtotal, margin + 440, y + 5, { width: 60, align: 'right' })

      y += 18
      doc
        .moveTo(margin, y)
        .lineTo(margin + contentWidth, y)
        .strokeColor('#E5E7EB')
        .stroke()
    }

    // Totals row
    y += 8
    doc.rect(margin, y, contentWidth, 26).fill('#F9FAFB')
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827')
    doc.text(isDeferred ? 'Total Amount Due:' : 'Total Amount Paid:', margin + 260, y + 8)
    doc.text(`${payment.amount.toFixed(2)} EGP`, margin + 420, y + 8, {
      width: 80,
      align: 'right',
    })

    // Status Banner
    y += 40
    doc.rect(margin, y, contentWidth, 45).fill(isDeferred ? '#EFF6FF' : '#ECFDF5')
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor(isDeferred ? '#1E40AF' : '#065F46')
    doc.text(
      isDeferred ? 'STATUS: DEFERRED CHARGE OUTSTANDING' : 'STATUS: PAID IN FULL — HOURS ACTIVATED',
      margin + 12,
      y + 10,
    )
    doc.font('Helvetica').fontSize(8).fillColor('#374151')
    doc.text(
      isDeferred
        ? `This amount will be added to your university tuition installment for the designated term. The extra credit hours and registered courses are now activated in your advising schedule.`
        : `Your payment was processed successfully. The extra credit hours and registered courses are now activated in your advising schedule.`,
      margin + 12,
      y + 24,
      { width: contentWidth - 24 },
    )

    // Footer, inside the bottom margin: without lifting the margin PDFKit would
    // move it onto a second, otherwise empty page.
    doc.font('Helvetica').fontSize(7).fillColor('#9CA3AF')
    const bottomMargin = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    doc.text(
      `German University in Cairo · University Schedule Management System · Generated on ${new Date().toISOString()}`,
      margin,
      doc.page.height - 35,
      { width: contentWidth, align: 'center', lineBreak: false },
    )
    doc.page.margins.bottom = bottomMargin

    doc.end()
    return await finished
  } catch (error) {
    doc.destroy()
    throw error
  }
}
