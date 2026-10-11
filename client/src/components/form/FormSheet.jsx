import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { FormError } from './FormDialog'
import { useSchemaForm } from './use-schema-form'

// A longer form in a panel from the right (e.g. a course offering with many fields),
// keeping the page behind it visible. Same props as FormDialog.
export default function FormSheet({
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
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <form onSubmit={submit} noValidate className="flex h-full flex-col">
          <SheetHeader className="border-b p-6">
            <SheetTitle className="font-display text-2xl">{title}</SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
            {children(form)}
            <FormError message={formError} />
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t p-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {submitLabel}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
