import { useEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { getErrorMessage, getFieldErrors } from '@/lib/api'

// Shared by FormDialog and FormSheet: a zod-validated form that resets when it
// opens, and a submit handler that turns server errors into inline messages.
export function useSchemaForm({ open, schema, defaultValues, onSubmit, successMessage, onDone }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues })
  const [formError, setFormError] = useState(null)

  // Fresh values every time it opens (e.g. "Edit" on a different row).
  const defaultsKey = JSON.stringify(defaultValues ?? {})
  useEffect(() => {
    if (open) form.reset(JSON.parse(defaultsKey))
  }, [open, defaultsKey, form])

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await onSubmit(values, form)
      if (successMessage) toast.success(successMessage)
      onDone()
    } catch (error) {
      // Field errors from the server go under their fields; anything else above the buttons.
      const fieldErrors = getFieldErrors(error)
      const fields = Object.keys(fieldErrors).filter((name) => name in (defaultValues ?? {}))
      fields.forEach((name) => form.setError(name, { message: fieldErrors[name] }))
      if (!fields.length) setFormError(getErrorMessage(error))
    }
  })

  return { form, submit, formError, submitting: form.formState.isSubmitting }
}
