import { useState } from 'react'
import { AlertCircle, Calendar, CreditCard, DollarSign, Loader2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { PAYMENT_METHODS, PAYMENT_STATUS, SETTLEMENT_OPTIONS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const hoursLabel = (hours) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`

export default function SettleRequestDialog({
  open,
  onOpenChange,
  request,
  walletBalance = 0,
  onSuccess,
}) {
  const [settlementOption, setSettlementOption] = useState(SETTLEMENT_OPTIONS.PAY_NOW)
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.WALLET)
  const [gatewayOutcome, setGatewayOutcome] = useState('approve')
  const [confirmDefer, setConfirmDefer] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  if (!request) return null

  const totalAmount = request.totalAmount ?? 0
  const hasSufficientWallet = walletBalance >= totalAmount

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      let response
      if (settlementOption === SETTLEMENT_OPTIONS.PAY_NOW) {
        response = await api.post(`/extra-hours-payments/requests/${request._id}/pay-now`, {
          method: paymentMethod,
          gatewayOutcome: paymentMethod === PAYMENT_METHODS.GATEWAY ? gatewayOutcome : undefined,
        })
      } else {
        if (!confirmDefer) {
          toast.error('Please confirm adding the charge to your next installment')
          setSubmitting(false)
          return
        }
        response = await api.post(`/extra-hours-payments/requests/${request._id}/defer`, {
          confirm: true,
        })
      }

      // A declined or cancelled gateway attempt is saved, but it is not a success.
      const unsuccessful = [PAYMENT_STATUS.FAILED, PAYMENT_STATUS.CANCELLED].includes(
        response.data?.payment?.status,
      )
      ;(unsuccessful ? toast.error : toast.success)(
        response.message || 'Settlement processed successfully',
      )
      onOpenChange(false)
      if (onSuccess) onSuccess(response.data)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not complete settlement'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="pr-8">
            <div className="flex items-center gap-2">
              <DollarSign className="size-5 text-primary" aria-hidden="true" />
              <DialogTitle className="text-xl">
                Settle Extra Hours · <span className="whitespace-nowrap">{request.reference}</span>
              </DialogTitle>
            </div>
            <DialogDescription>
              Choose whether to pay the approved cost now or defer the amount to your next
              university tuition installment.
            </DialogDescription>
          </DialogHeader>

          {/* Cost Overview */}
          <div className="my-4 rounded-lg border bg-card p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs text-muted-foreground">Extra credit hours</span>
                <p className="font-mono font-medium">{hoursLabel(request.totalHours)}</p>
              </div>
              <div className="text-right">
                <span className="text-xs text-muted-foreground">Total amount</span>
                <p className="font-mono text-lg font-semibold text-primary">
                  {totalAmount.toFixed(2)} EGP
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {/* Step 1: Option Selection */}
            <div className="flex flex-col gap-2">
              <Label className="text-xs font-semibold text-muted-foreground uppercase">
                Settlement option
              </Label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSettlementOption(SETTLEMENT_OPTIONS.PAY_NOW)}
                  className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                    settlementOption === SETTLEMENT_OPTIONS.PAY_NOW
                      ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <CreditCard className="size-4" aria-hidden="true" />
                    <span>Pay now</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Settle immediately via wallet or card
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettlementOption(SETTLEMENT_OPTIONS.NEXT_INSTALLMENT)}
                  className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                    settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
                      ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <Calendar className="size-4" aria-hidden="true" />
                    <span>Next installment</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Defer payment to upcoming term
                  </span>
                </button>
              </div>
            </div>

            {/* Pay Now Details */}
            {settlementOption === SETTLEMENT_OPTIONS.PAY_NOW && (
              <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3.5">
                <Label className="text-xs font-medium">Choose payment method</Label>

                {/* Method Radio */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod(PAYMENT_METHODS.WALLET)}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                      paymentMethod === PAYMENT_METHODS.WALLET
                        ? 'border-primary bg-background text-primary shadow-xs'
                        : 'border-border bg-background text-muted-foreground'
                    }`}
                  >
                    <Wallet className="size-3.5" aria-hidden="true" />
                    <span>Student wallet</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod(PAYMENT_METHODS.GATEWAY)}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                      paymentMethod === PAYMENT_METHODS.GATEWAY
                        ? 'border-primary bg-background text-primary shadow-xs'
                        : 'border-border bg-background text-muted-foreground'
                    }`}
                  >
                    <CreditCard className="size-3.5" aria-hidden="true" />
                    <span>Payment gateway</span>
                  </button>
                </div>

                {/* Wallet Details */}
                {paymentMethod === PAYMENT_METHODS.WALLET && (
                  <div className="text-xs">
                    <div className="flex items-center justify-between rounded border bg-background p-2.5">
                      <span className="text-muted-foreground">Your wallet balance:</span>
                      <span className="font-mono font-medium">{walletBalance.toFixed(2)} EGP</span>
                    </div>
                    {!hasSufficientWallet && (
                      <div className="mt-2 flex items-start gap-1.5 text-destructive">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Insufficient balance ({walletBalance.toFixed(2)} EGP). Please select
                          payment gateway or add it to your next installment.
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Gateway Details */}
                {paymentMethod === PAYMENT_METHODS.GATEWAY && (
                  <div className="flex flex-col gap-2 text-xs">
                    <p className="text-muted-foreground">
                      Test-mode sandbox gateway. No card numbers or passwords are ever stored.
                    </p>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="gatewayOutcome" className="text-xs">
                        Simulated transaction outcome
                      </Label>
                      <Select value={gatewayOutcome} onValueChange={setGatewayOutcome}>
                        <SelectTrigger id="gatewayOutcome" className="h-8 text-xs">
                          <SelectValue placeholder="Select outcome" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="approve">Approve (Successful payment)</SelectItem>
                          <SelectItem value="decline">Decline (Simulate card decline)</SelectItem>
                          <SelectItem value="cancel">
                            Cancel (Simulate user cancellation)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Deferral Details */}
            {settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT && (
              <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3.5 text-xs">
                <p className="text-muted-foreground">
                  The charge of{' '}
                  <strong className="font-mono font-semibold text-foreground">
                    {totalAmount.toFixed(2)} EGP
                  </strong>{' '}
                  will be added to your next university tuition installment. Approved extra credit
                  hours will be immediately activated in your schedule.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Checkbox
                    id="confirmDefer"
                    checked={confirmDefer}
                    onCheckedChange={(checked) => setConfirmDefer(Boolean(checked))}
                  />
                  <Label htmlFor="confirmDefer" className="cursor-pointer text-xs">
                    I confirm adding this extra-hours charge to my next installment
                  </Label>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                submitting ||
                (settlementOption === SETTLEMENT_OPTIONS.PAY_NOW &&
                  paymentMethod === PAYMENT_METHODS.WALLET &&
                  !hasSufficientWallet) ||
                (settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT && !confirmDefer)
              }
            >
              {submitting && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              {settlementOption === SETTLEMENT_OPTIONS.PAY_NOW ? 'Pay now' : 'Confirm deferral'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
