import { Hammer } from 'lucide-react'
import PageHeader from './PageHeader'

// Shown on pages nobody has built yet. Owners replace their page file's contents.
export default function PagePlaceholder({ title, owner, reqs, file, breadcrumbs }) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={title} breadcrumbs={breadcrumbs} />
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-16 text-center">
        <Hammer className="size-6 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-xl font-semibold">Not built yet</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {owner} builds this page ({/[,–]/.test(reqs) ? 'reqs' : 'req'}{' '}
          <span className="font-mono">{reqs}</span>) in{' '}
          <span className="font-mono text-foreground">{file}</span>.
        </p>
      </div>
    </div>
  )
}
