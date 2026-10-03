import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import api, { getErrorMessage } from '@/lib/api'
import { TRANSACTION_TYPE_LABELS, TRANSACTION_TYPES } from '@/constants'

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
})

function formatDate(value) {
  return value ? DATE_FORMAT.format(new Date(value)) : 'Not available'
}

export default function WalletPage() {
  const [wallet, setWallet] = useState({ balance: 0, currency: 'EGP', transactions: [] })
  const [loading, setLoading] = useState(true)

  const loadWallet = async () => {
    setLoading(true)
    try {
      const response = await api.get('/me/wallet')
      setWallet(response.data ?? { balance: 0, currency: 'EGP', transactions: [] })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load your wallet'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Data loading is intentionally performed once when the page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWallet()
  }, [])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ getValue }) => formatDate(getValue()),
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ getValue }) => (
          <StatusBadge
            label={TRANSACTION_TYPE_LABELS[getValue()] ?? getValue()}
            tone={getValue() === TRANSACTION_TYPES.REFUND_CREDIT ? 'success' : 'danger'}
          />
        ),
      },
      {
        accessorKey: 'amount',
        header: 'Amount',
        cell: ({ row }) => {
          const credit = row.original.type === TRANSACTION_TYPES.REFUND_CREDIT
          return (
            <span
              className={`font-mono ${credit ? 'text-success-foreground' : 'text-danger-foreground'}`}
            >
              {credit ? '+' : '-'}
              {row.original.amount.toFixed(2)} {wallet.currency}
            </span>
          )
        },
      },
      {
        accessorKey: 'resultingBalance',
        header: 'Balance after',
        cell: ({ getValue }) => (
          <span className="font-mono">
            {getValue().toFixed(2)} {wallet.currency}
          </span>
        ),
      },
      {
        accessorKey: 'description',
        header: 'Description',
        cell: ({ getValue }) =>
          getValue() || <span className="text-muted-foreground">No description</span>,
      },
    ],
    [wallet.currency],
  )

  return (
    <>
      <PageHeader
        title="Wallet"
        meta={
          <>
            <span>Advising student</span>
            <span>Transaction history</span>
          </>
        }
      />
      <StatGroup>
        <StatCard
          label="Available balance"
          value={wallet.balance.toFixed(2)}
          suffix={wallet.currency}
        />
        <StatCard label="Transactions" value={wallet.transactions.length} />
        <StatCard label="Record" value="Read-only history" />
      </StatGroup>
      <DataTable
        columns={columns}
        data={wallet.transactions}
        loading={loading}
        searchPlaceholder="Search wallet history"
        emptyState={{
          title: 'No wallet transactions',
          description:
            'Refund credits and payment debits will appear here with their resulting balance.',
        }}
      />
    </>
  )
}
