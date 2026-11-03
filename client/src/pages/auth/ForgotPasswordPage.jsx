import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import FormField from '@/components/form/FormField'
import { useSchemaForm } from '@/components/form/use-schema-form'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'
import AuthCard from './AuthCard'
import { gucEmail } from './auth-schemas'

// Owner: Arwa (req 2). Step 1 of 2: email a one-time code to the GUC email.
const schema = z.object({ email: gucEmail })

export default function ForgotPasswordPage() {
  const navigate = useNavigate()
  const { form, submit, formError, submitting } = useSchemaForm({
    open: true,
    schema,
    defaultValues: { email: '' },
    onSubmit: async ({ email }) => {
      const { data, message } = await api.post('/auth/reset-password-request', { email })
      toast.success(message)
      // The reset page counts down to this moment (the code lasts 1 minute).
      const expiresAt = Date.now() + data.expiresInSeconds * 1000
      navigate('/reset-password', { state: { email, expiresAt } })
    },
    onDone: () => {},
  })

  return (
    <AuthCard
      title="Reset your password"
      description="We'll email a 6-digit code to your GUC email."
      onSubmit={submit}
      submitLabel="Send code"
      submitting={submitting}
      error={formError}
      footer={
        <>
          <Link to="/login" className="text-primary underline-offset-4 hover:underline">
            Back to log in
          </Link>
          <Link to="/reset-password" className="text-primary underline-offset-4 hover:underline">
            I already have a code
          </Link>
        </>
      }
    >
      <FormField form={form} name="email" label="GUC email">
        {(field) => (
          <Input type="email" autoComplete="username" placeholder="name@guc.edu.eg" {...field} />
        )}
      </FormField>
    </AuthCard>
  )
}
