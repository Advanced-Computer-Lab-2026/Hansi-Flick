import { useState } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PAYMENT_METHODS, SETTLEMENT_OPTIONS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { downloadReceiptPdf } from './receipt-download'

function formatDate(date) {
  if (!date) return '—'
  return new Date(date).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export default function ReceiptViewDialog({ open, onOpenChange, paymentData }) {
  const [downloading, setDownloading] = useState(false)

  if (!paymentData) return null

  const { payment, request, student, installmentTerm } = paymentData
  const isDeferred = payment?.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT

  const handleDownload = async () => {
    setDownloading(true)
    try {
      const filename = isDeferred
        ? `deferred-confirmation-${payment.deferredReference || payment._id}.pdf`
        : `payment-receipt-${payment.transactionReference || payment._id}.pdf`
      await downloadReceiptPdf(api, payment._id, filename)
      toast.success(
        isDeferred ? 'Deferred payment confirmation downloaded' : 'Payment receipt downloaded',
      )
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not download the document'))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader className="pr-8">
          <div className="flex items-center gap-2">
            <FileText className="size-5 text-primary" aria-hidden="true" />
            <DialogTitle className="text-xl">
              {isDeferred ? 'Deferred Payment Confirmation' : 'Payment Receipt'}
            </DialogTitle>
          </div>
          <DialogDescription>
            {isDeferred
              ? 'Official confirmation of extra credit hours added to your next tuition installment. This is not a paid receipt.'
              : 'Official receipt confirming that your extra credit hours payment was received in full.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 text-sm">
          {/* Key Reference Callout */}
          <div
            className={`rounded-lg border p-4 ${
              isDeferred ? 'border-border bg-card' : 'border-border bg-card'
            }`}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <span className="text-xs text-muted-foreground">Document type</span>
                <p className="font-medium">
                  {isDeferred ? 'Deferred confirmation' : 'Payment receipt'}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  {isDeferred ? 'Deferred reference' : 'Transaction reference'}
                </span>
                <p className="font-mono font-medium">
                  {isDeferred ? payment.deferredReference : payment.transactionReference}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Status</span>
                <div className="mt-0.5">
                  <StatusBadge
                    label={isDeferred ? 'Outstanding' : 'Paid'}
                    tone={isDeferred ? 'info' : 'success'}
                  />
                </div>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  {isDeferred ? 'Confirmation date' : 'Date paid'}
                </span>
                <p>
                  {formatDate(isDeferred ? payment.createdAt : payment.paidAt || payment.createdAt)}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  {isDeferred ? 'Settlement channel' : 'Payment method'}
                </span>
                <p>
                  {isDeferred
                    ? 'Next installment'
                    : payment.method === PAYMENT_METHODS.WALLET
                      ? 'Student wallet'
                      : 'Payment gateway (Card)'}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  {isDeferred ? 'Total amount due' : 'Total amount paid'}
                </span>
                <p className="font-mono text-base font-semibold">
                  {payment.amount?.toFixed(2)} EGP
                </p>
              </div>
            </div>
          </div>

          {/* Student & Request Meta */}
          <div className="rounded-lg border bg-card p-3.5">
            <h4 className="mb-2 font-medium">Student and request information</h4>
            <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <div>
                Student name:{' '}
                <span className="font-medium text-foreground">{student?.fullName || '—'}</span>
              </div>
              <div>
                Student ID:{' '}
                <span className="font-mono font-medium text-foreground">
                  {student?.studentId || '—'}
                </span>
              </div>
              <div>
                Request reference:{' '}
                <span className="font-mono font-medium text-foreground">
                  {request?.reference || '—'}
                </span>
              </div>
              {isDeferred && installmentTerm && (
                <div>
                  Installment term:{' '}
                  <span className="font-medium text-foreground">
                    {installmentTerm.academicYear} {installmentTerm.season}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Courses table */}
          <div>
            <h4 className="mb-2 font-medium">Approved courses and rate breakdown</h4>
            <div className="overflow-hidden rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Course</th>
                    <th className="px-2 py-2 font-medium">Type</th>
                    <th className="px-2 py-2 text-right font-medium">Hours</th>
                    <th className="px-2 py-2 text-right font-medium">Price/hr</th>
                    <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(request?.items ?? []).map((item, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <span className="font-mono font-medium">{item.course?.code || '—'}</span>
                        <span className="ml-1.5 text-muted-foreground">
                          {item.course?.name || ''}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-muted-foreground">
                        {item.isRepeat ? 'Repeated' : 'New course'}
                      </td>
                      <td className="px-2 py-2 text-right font-mono">{item.creditHours}</td>
                      <td className="px-2 py-2 text-right font-mono">{item.pricePerHour} EGP</td>
                      <td className="px-3 py-2 text-right font-mono font-medium">
                        {item.subtotal?.toFixed(2)} EGP
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={handleDownload} disabled={downloading}>
            {downloading ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="mr-1.5 size-4" aria-hidden="true" />
            )}
            Download PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
