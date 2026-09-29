import { CircleAlert, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useSchemaForm } from './use-schema-form'

// A short form in a centered dialog (create or edit one thing).
//
//   const termSchema = z.object({ academicYear: z.string().regex(/^\d{4}\/\d{4}$/, 'Use 2026/2027') })
//
//   <FormDialog
//     open={open}
//     onOpenChange={setOpen}
//     title="Create term"
//     schema={termSchema}
//     defaultValues={{ academicYear: '' }}
//     submitLabel="Create term"
//     successMessage="Term created"
//     onSubmit={(values) => api.post('/terms', values)}
//   >
//     {(form) => (
//       <FormField form={form} name="academicYear" label="Academic year">
//         {(field) => <Input {...field} />}
//       </FormField>
//     )}
//   </FormDialog>
//
// onSubmit may throw: server field errors appear under their fields, others above
// the buttons, and the dialog stays open. On success it toasts and closes.
export default function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  schema,
  defaultValues,
  onSubmit,
  submitLabel = 'Save',
  successMessage,
  children,
}) {
  const { form, submit, formError, submitting } = useSchemaForm({
    open,
    schema,
    defaultValues,
    onSubmit,
    successMessage,
    onDone: () => onOpenChange(false),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-xl">{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="flex flex-col gap-4">{children(form)}</div>
          <FormError message={formError} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function FormError({ message }) {
  if (!message) return null
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-danger px-3 py-2 text-sm text-danger-foreground"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  )
}
