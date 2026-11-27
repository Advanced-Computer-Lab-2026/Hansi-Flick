import { useState } from 'react'
import { AlertCircle, CreditCard, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { PAYMENT_STATUS } from '@/constants'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import api, { getErrorMessage } from '@/lib/api'

export default function RetryPaymentDialog({ open, onOpenChange, payment, onSuccess }) {
  const [gatewayOutcome, setGatewayOutcome] = useState('approve')
  const [submitting, setSubmitting] = useState(false)

  if (!payment) return null

  const handleRetry = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      const response = await api.post(`/extra-hours-payments/payments/${payment._id}/retry`, {
        gatewayOutcome,
      })
      // A declined or cancelled gateway attempt is saved, but it is not a success.
      const unsuccessful = [PAYMENT_STATUS.FAILED, PAYMENT_STATUS.CANCELLED].includes(
        response.data?.payment?.status,
      )
      ;(unsuccessful ? toast.error : toast.success)(response.message || 'Payment retry processed')
      onOpenChange(false)
      if (onSuccess) onSuccess(response.data)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not retry payment'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleRetry}>
          <DialogHeader className="pr-8">
            <div className="flex items-center gap-2">
              <RefreshCw className="size-5 text-primary" aria-hidden="true" />
              <DialogTitle className="text-xl">Retry Payment</DialogTitle>
            </div>
            <DialogDescription>
              Retry your previous {payment.status} payment gateway transaction.
            </DialogDescription>
          </DialogHeader>

          <div className="my-3 flex flex-col gap-3 rounded-lg border bg-card p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Amount due</span>
              <span className="font-mono text-base font-semibold">
                {payment.amount?.toFixed(2)} EGP
              </span>
            </div>
            {payment.failureReason && (
              <div className="flex items-start gap-1.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>Previous failure: {payment.failureReason}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 py-2">
            <Label htmlFor="retryOutcome" className="text-xs font-medium">
              Simulated sandbox gateway outcome
            </Label>
            <Select value={gatewayOutcome} onValueChange={setGatewayOutcome}>
              <SelectTrigger id="retryOutcome" className="h-9 text-xs">
                <SelectValue placeholder="Select outcome" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="approve">Approve (Successful payment)</SelectItem>
                <SelectItem value="decline">Decline (Simulate card decline)</SelectItem>
                <SelectItem value="cancel">Cancel (Simulate cancellation)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              A new payment attempt will be recorded. If approved, your extra hours will be
              activated.
            </p>
          </div>

          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              <CreditCard className="mr-1.5 size-4" aria-hidden="true" />
              Retry payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
