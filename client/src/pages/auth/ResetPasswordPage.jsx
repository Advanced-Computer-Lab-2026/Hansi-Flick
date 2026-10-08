import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import FormField from '@/components/form/FormField'
import { useSchemaForm } from '@/components/form/use-schema-form'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'
import AuthCard from './AuthCard'
import { MIN_PASSWORD_LENGTH, gucEmail } from './auth-schemas'

// Owner: Arwa (req 2). Step 2 of 2: the emailed code and a new password.
const schema = z
  .object({
    email: gucEmail,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code from the email'),
    newPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`),
    confirmPassword: z.string(),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ['confirmPassword'],
    message: "The passwords don't match",
  })

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { form, submit, formError, submitting } = useSchemaForm({
    open: true,
    schema,
    defaultValues: {
      email: location.state?.email ?? '',
      code: '',
      newPassword: '',
      confirmPassword: '',
    },
    onSubmit: async (values) => {
      const { message } = await api.post('/auth/reset-password-verify', {
        email: values.email,
        code: values.code,
        newPassword: values.newPassword,
      })
      toast.success(message)
      navigate('/login', { state: { email: values.email } })
    },
    onDone: () => {},
  })

  return (
    <AuthCard
      title="Choose a new password"
      description="Enter the code we emailed you. It expires after 15 minutes."
      onSubmit={submit}
      submitLabel="Change password"
      submitting={submitting}
      error={formError}
      footer={
        <>
          <Link to="/login" className="text-primary underline-offset-4 hover:underline">
            Back to log in
          </Link>
          <Link to="/forgot-password" className="text-primary underline-offset-4 hover:underline">
            Send a new code
          </Link>
        </>
      }
    >
      <FormField form={form} name="email" label="GUC email">
        {(field) => <Input type="email" autoComplete="username" {...field} />}
      </FormField>
      <FormField form={form} name="code" label="Code">
        {(field) => (
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            className="font-mono tracking-widest"
            {...field}
          />
        )}
      </FormField>
      <FormField
        form={form}
        name="newPassword"
        label="New password"
        description={`At least ${MIN_PASSWORD_LENGTH} characters.`}
      >
        {(field) => <Input type="password" autoComplete="new-password" {...field} />}
      </FormField>
      <FormField form={form} name="confirmPassword" label="Repeat new password">
        {(field) => <Input type="password" autoComplete="new-password" {...field} />}
      </FormField>
    </AuthCard>
  )
}
