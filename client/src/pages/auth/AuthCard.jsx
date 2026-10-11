import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Owner: Arwa. The card the login and password-reset pages share, inside AuthLayout.
export default function AuthCard({
  title,
  description,
  onSubmit,
  submitLabel,
  submitting,
  error,
  children,
  footer,
}) {
  return (
    <div className="flex flex-col gap-6 rounded-xl border bg-card p-6 sm:p-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {children}
        {error && (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          {submitLabel}
        </Button>
      </form>
      {footer && <div className="flex flex-wrap justify-between gap-2 text-sm">{footer}</div>}
    </div>
  )
}
