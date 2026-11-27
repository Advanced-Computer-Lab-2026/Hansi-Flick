import { useEffect, useMemo, useState } from 'react'
import {
  Calendar,
  CreditCard,
  Download,
  Eye,
  FileText,
  History,
  Receipt,
  RefreshCw,
  Wallet as WalletIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS,
  PAYMENT_STATUS_LABELS,
  SETTLEMENT_OPTION_LABELS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  SETTLEMENT_STATUS_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import ReceiptViewDialog from './ReceiptViewDialog'
import RequestHistoryDialog from './RequestHistoryDialog'
import RetryPaymentDialog from './RetryPaymentDialog'
import SettleRequestDialog from './SettleRequestDialog'
import { downloadReceiptPdf } from './receipt-download'

const hoursLabel = (hours) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
})

function formatDate(value) {
  return value ? DATE_FORMAT.format(new Date(value)) : '—'
}

function resolveSettlementTone(status) {
  switch (status) {
    case SETTLEMENT_STATUS.PAID:
      return 'success'
    case SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE:
      return 'warning'
    case SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT:
      return 'info'
    case SETTLEMENT_STATUS.FAILED:
      return 'danger'
    case SETTLEMENT_STATUS.CANCELLED:
    case SETTLEMENT_STATUS.REFUNDED:
    default:
      return 'neutral'
  }
}

function resolvePaymentTone(status) {
  switch (status) {
    case PAYMENT_STATUS.PAID:
      return 'success'
    case PAYMENT_STATUS.OUTSTANDING:
      return 'info'
    case PAYMENT_STATUS.PENDING:
      return 'warning'
    case PAYMENT_STATUS.FAILED:
      return 'danger'
    case PAYMENT_STATUS.CANCELLED:
    case PAYMENT_STATUS.REFUNDED:
    default:
      return 'neutral'
  }
}

export default function PaymentsPage() {
  const [requests, setRequests] = useState([])
  const [payments, setPayments] = useState([])
  const [wallet, setWallet] = useState({ balance: 0, currency: 'EGP' })
  const [loading, setLoading] = useState(true)

  // Dialog states
  const [settleRequest, setSettleRequest] = useState(null)
  const [retryPaymentItem, setRetryPaymentItem] = useState(null)
  const [viewReceiptData, setViewReceiptData] = useState(null)
  const [receiptDialogOpen, setReceiptDialogOpen] = useState(false)
  const [historyRequest, setHistoryRequest] = useState(null)
  const [costBreakdownRequest, setCostBreakdownRequest] = useState(null)
  const [downloadingId, setDownloadingId] = useState(null)

  const loadData = async () => {
    setLoading(true)
    try {
      const [reqsRes, payRes, walletRes] = await Promise.all([
        api.get('/extra-hours-payments/requests'),
        api.get('/extra-hours-payments/payments'),
        api.get('/me/wallet'),
      ])
      setRequests(reqsRes.data ?? [])
      setPayments(payRes.data ?? [])
      setWallet(walletRes.data ?? { balance: 0, currency: 'EGP' })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load payment information'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData()
  }, [])

  const awaitingChoiceCount = useMemo(() => requests.filter((r) => r.canChoose).length, [requests])
  const settledCount = useMemo(
    () =>
      payments.filter(
        (p) => p.status === PAYMENT_STATUS.PAID || p.status === PAYMENT_STATUS.OUTSTANDING,
      ).length,
    [payments],
  )

  const handleOpenReceipt = async (paymentId) => {
    try {
      const response = await api.get(`/extra-hours-payments/payments/${paymentId}/receipt`)
      setViewReceiptData(response.data)
      setReceiptDialogOpen(true)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load receipt details'))
    }
  }

  const handleDirectDownload = async (payment) => {
    setDownloadingId(payment._id)
    try {
      const isDeferred = payment.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
      const filename = isDeferred
        ? `deferred-confirmation-${payment.deferredReference || payment._id}.pdf`
        : `payment-receipt-${payment.transactionReference || payment._id}.pdf`
      await downloadReceiptPdf(api, payment._id, filename)
      toast.success(
        isDeferred ? 'Deferred payment confirmation downloaded' : 'Payment receipt downloaded',
      )
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not download receipt PDF'))
    } finally {
      setDownloadingId(null)
    }
  }

  // Requests Table Columns (Req 88, 90, 91, 92, 95)
  const requestColumns = useMemo(
    () => [
      {
        accessorKey: 'reference',
        header: 'Request Ref',
        cell: ({ getValue }) => <span className="font-mono font-medium">{getValue()}</span>,
      },
      {
        accessorKey: 'term',
        header: 'Term',
        cell: ({ row }) => {
          const term = row.original.term
          return term ? `${term.academicYear} ${term.season}` : '—'
        },
      },
      {
        accessorKey: 'totalHours',
        header: 'Hours',
        cell: ({ getValue }) => <span className="font-mono">{hoursLabel(getValue())}</span>,
      },
      {
        accessorKey: 'totalAmount',
        header: 'Total Cost',
        cell: ({ getValue }) => (
          <span className="font-mono font-semibold text-primary">{getValue()?.toFixed(2)} EGP</span>
        ),
      },
      {
        accessorKey: 'settlementStatus',
        header: 'Settlement Status',
        cell: ({ getValue }) => (
          <StatusBadge
            label={SETTLEMENT_STATUS_LABELS[getValue()] ?? getValue() ?? 'Not settled'}
            tone={resolveSettlementTone(getValue())}
          />
        ),
      },
      {
        accessorKey: 'hoursActive',
        header: 'Schedule Status',
        cell: ({ getValue }) =>
          getValue() ? (
            <StatusBadge label="Active in schedule" tone="success" />
          ) : (
            <StatusBadge label="Pending settlement" tone="warning" />
          ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const req = row.original
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              {req.canChoose && (
                <Button size="xs" onClick={() => setSettleRequest(req)}>
                  <CreditCard className="size-3.5" aria-hidden="true" />
                  Pay or defer
                </Button>
              )}
              {req.canRetry && req.latestPayment && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setRetryPaymentItem(req.latestPayment)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Retry
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setCostBreakdownRequest(req)}
                title="View courses and cost breakdown"
              >
                <Eye className="size-3.5" aria-hidden="true" />
                Cost details
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setHistoryRequest(req)}
                title="View request status and decision history"
              >
                <History className="size-3.5" aria-hidden="true" />
                History
              </Button>
            </div>
          )
        },
      },
    ],
    [],
  )

  // Payments Table Columns (Req 94, 97)
  // Req 93: only the latest failed or cancelled attempt of a still-unpaid request can
  // be retried; once the request is paid or deferred, old attempts stay as history.
  const canRetryPayment = (payment) => {
    if (![PAYMENT_STATUS.FAILED, PAYMENT_STATUS.CANCELLED].includes(payment.status)) return false
    const requestId = payment.extraHoursRequest?._id ?? payment.extraHoursRequest
    const request = requests.find((item) => item._id === requestId)
    return Boolean(request?.canRetry && request.latestPayment?._id === payment._id)
  }

  const paymentColumns = useMemo(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ getValue }) => formatDate(getValue()),
      },
      {
        id: 'requestRef',
        accessorFn: (p) => p.extraHoursRequest?.reference ?? '—',
        header: 'Request Ref',
        cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
      },
      {
        accessorKey: 'settlementOption',
        header: 'Option',
        cell: ({ getValue }) => (
          <StatusBadge
            label={SETTLEMENT_OPTION_LABELS[getValue()] ?? getValue()}
            tone={getValue() === SETTLEMENT_OPTIONS.PAY_NOW ? 'success' : 'info'}
          />
        ),
      },
      {
        accessorKey: 'method',
        header: 'Channel',
        cell: ({ row }) => {
          const p = row.original
          if (p.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT) {
            return (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Calendar className="size-3" aria-hidden="true" />
                Next installment
              </span>
            )
          }
          if (p.method === 'wallet') {
            return (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <WalletIcon className="size-3" aria-hidden="true" />
                Student wallet
              </span>
            )
          }
          return (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <CreditCard className="size-3" aria-hidden="true" />
              Gateway
            </span>
          )
        },
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        cell: ({ getValue }) => (
          <span className="font-mono font-medium">{getValue()?.toFixed(2)} EGP</span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => (
          <StatusBadge
            label={PAYMENT_STATUS_LABELS[getValue()] ?? getValue()}
            tone={resolvePaymentTone(getValue())}
          />
        ),
      },
      {
        id: 'reference',
        header: 'Reference',
        cell: ({ row }) => {
          const p = row.original
          const ref = p.deferredReference || p.transactionReference || '—'
          return <span className="font-mono text-xs">{ref}</span>
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original
          const canViewReceipt =
            p.status === PAYMENT_STATUS.PAID || p.status === PAYMENT_STATUS.OUTSTANDING
          const isDownloading = downloadingId === p._id

          return (
            <div className="flex flex-wrap items-center gap-1.5">
              {canViewReceipt && (
                <>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => handleOpenReceipt(p._id)}
                    title={
                      p.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
                        ? 'View deferred payment confirmation'
                        : 'View payment receipt'
                    }
                  >
                    <FileText className="size-3.5" aria-hidden="true" />
                    {p.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
                      ? 'Confirmation'
                      : 'Receipt'}
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => handleDirectDownload(p)}
                    disabled={isDownloading}
                    title="Download official PDF"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    PDF
                  </Button>
                </>
              )}
              {canRetryPayment(p) && (
                <Button size="xs" variant="outline" onClick={() => setRetryPaymentItem(p)}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Retry
                </Button>
              )}
            </div>
          )
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [downloadingId, requests],
  )

  return (
    <>
      <PageHeader
        title="Extra-hours payments"
        meta={
          <>
            <span>Advising student</span>
            <span>Settlement, receipts and history</span>
          </>
        }
      />

      <StatGroup>
        <StatCard
          label="Available wallet balance"
          value={wallet.balance.toFixed(2)}
          suffix={wallet.currency}
        />
        <StatCard label="Approved requests" value={requests.length} />
        <StatCard
          label="Awaiting payment choice"
          value={awaitingChoiceCount}
          tone={awaitingChoiceCount > 0 ? 'warning' : 'default'}
        />
        <StatCard label="Settled payments" value={settledCount} tone="success" />
      </StatGroup>

      <Tabs defaultValue="requests" className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="requests">Approved requests ({requests.length})</TabsTrigger>
          <TabsTrigger value="history">Payment & charge history ({payments.length})</TabsTrigger>
        </TabsList>

        {/* Tab 1: Approved requests (Req 88, 90, 91, 92, 95) */}
        <TabsContent value="requests" className="pt-2">
          <DataTable
            columns={requestColumns}
            data={requests}
            loading={loading}
            searchPlaceholder="Search approved requests"
            emptyState={{
              title: 'No approved extra-hours requests',
              description:
                'Coordinator-approved extra-hours requests will appear here for settlement.',
            }}
          />
        </TabsContent>

        {/* Tab 2: Payment and charge history (Req 94, 97) */}
        <TabsContent value="history" className="pt-2">
          <DataTable
            columns={paymentColumns}
            data={payments}
            loading={loading}
            searchPlaceholder="Search payment history by reference or amount"
            emptyState={{
              title: 'No payment records yet',
              description:
                'Paid transactions and deferred installment charges will appear here with downloadable receipts.',
            }}
          />
        </TabsContent>
      </Tabs>

      {/* Settle Request Dialog (Req 90, 91, 92) */}
      <SettleRequestDialog
        open={Boolean(settleRequest)}
        onOpenChange={(open) => !open && setSettleRequest(null)}
        request={settleRequest}
        walletBalance={wallet.balance}
        onSuccess={() => {
          loadData()
        }}
      />

      {/* Retry Payment Dialog (Req 93) */}
      <RetryPaymentDialog
        open={Boolean(retryPaymentItem)}
        onOpenChange={(open) => !open && setRetryPaymentItem(null)}
        payment={retryPaymentItem}
        onSuccess={() => {
          loadData()
        }}
      />

      {/* Receipt / Deferred Confirmation View Dialog (Req 94) */}
      <ReceiptViewDialog
        open={receiptDialogOpen}
        onOpenChange={setReceiptDialogOpen}
        paymentData={viewReceiptData}
      />

      {/* Request History Timeline Dialog (Req 95) */}
      <RequestHistoryDialog
        open={Boolean(historyRequest)}
        onOpenChange={(open) => !open && setHistoryRequest(null)}
        request={historyRequest}
      />

      {/* Cost Breakdown Dialog (Req 88) */}
      <Dialog
        open={Boolean(costBreakdownRequest)}
        onOpenChange={(open) => !open && setCostBreakdownRequest(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-xl">
              Course & Cost Breakdown ·{' '}
              <span className="whitespace-nowrap">{costBreakdownRequest?.reference}</span>
            </DialogTitle>
            <DialogDescription>
              Detailed credit hour allowance and pricing per course.
            </DialogDescription>
          </DialogHeader>

          {costBreakdownRequest && (
            <div className="flex flex-col gap-3 py-2 text-sm">
              <div className="overflow-hidden rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Course</th>
                      <th className="px-2 py-2 font-medium">Repeat?</th>
                      <th className="px-2 py-2 text-right font-medium">Hours</th>
                      <th className="px-2 py-2 text-right font-medium">Price/hr</th>
                      <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(costBreakdownRequest.items ?? []).map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-medium">{item.course?.code || '—'}</span>
                          <div className="text-muted-foreground">{item.course?.name || ''}</div>
                        </td>
                        <td className="px-2 py-2 text-muted-foreground">
                          {item.isRepeat ? 'Yes (1,000 EGP)' : 'No (800 EGP)'}
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{item.creditHours}</td>
                        <td className="px-2 py-2 text-right font-mono">{item.pricePerHour} EGP</td>
                        <td className="px-3 py-2 text-right font-mono font-medium">
                          {item.subtotal?.toFixed(2)} EGP
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t bg-muted/30 font-medium">
                    <tr>
                      <td colSpan={2} className="px-3 py-2">
                        Total
                      </td>
                      <td className="px-2 py-2 text-right font-mono">
                        {hoursLabel(costBreakdownRequest.totalHours)}
                      </td>
                      <td className="px-2 py-2" />
                      <td className="px-3 py-2 text-right font-mono font-semibold text-primary">
                        {costBreakdownRequest.totalAmount?.toFixed(2)} EGP
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setCostBreakdownRequest(null)}>
              Close
            </Button>
            {costBreakdownRequest?.canChoose && (
              <Button
                onClick={() => {
                  const req = costBreakdownRequest
                  setCostBreakdownRequest(null)
                  setSettleRequest(req)
                }}
              >
                Proceed to pay or defer
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
