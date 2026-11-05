import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import FormField from '@/components/form/FormField'
import { useSchemaForm } from '@/components/form/use-schema-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api, { getErrorMessage } from '@/lib/api'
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

// Seconds left until `expiresAt` (a timestamp), ticking every second; null if unknown.
function useSecondsLeft(expiresAt) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!expiresAt) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [expiresAt])
  if (!expiresAt) return null
  return Math.max(0, Math.ceil((expiresAt - now) / 1000))
}

const formatCountdown = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const location = useLocation()
  // Set when arriving from "Send code"; unknown when opened through "I already have a code".
  const [expiresAt, setExpiresAt] = useState(location.state?.expiresAt ?? null)
  const [resending, setResending] = useState(false)
  const secondsLeft = useSecondsLeft(expiresAt)
  const expired = secondsLeft === 0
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

  // A new code replaces the old one, so the countdown starts again.
  async function sendNewCode() {
    const { success, data: email } = gucEmail.safeParse(form.getValues('email'))
    if (!success) {
      form.setError('email', { message: 'Enter your GUC email to get a new code' })
      return
    }
    setResending(true)
    try {
      const { data, message } = await api.post('/auth/reset-password-request', { email })
      setExpiresAt(Date.now() + data.expiresInSeconds * 1000)
      form.setValue('code', '')
      toast.success(message)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setResending(false)
    }
  }

  return (
    <AuthCard
      title="Choose a new password"
      description="Enter the code we emailed you. It expires after 1 minute."
      onSubmit={submit}
      submitLabel="Change password"
      submitting={submitting}
      error={formError}
      footer={
        <>
          <Link to="/login" className="text-primary underline-offset-4 hover:underline">
            Back to log in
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
      <div className="flex items-center justify-between gap-2 text-sm">
        <p role="status" className={expired ? 'text-destructive' : 'text-muted-foreground'}>
          {secondsLeft === null ? (
            "Didn't get a code, or it expired?"
          ) : expired ? (
            'This code has expired.'
          ) : (
            <>
              Code expires in <span className="font-mono">{formatCountdown(secondsLeft)}</span>
            </>
          )}
        </p>
        <Button
          type="button"
          variant={expired ? 'default' : 'outline'}
          size="sm"
          onClick={sendNewCode}
          disabled={resending}
        >
          Send a new code
        </Button>
      </div>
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
