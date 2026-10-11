import { Link, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import FormField from '@/components/form/FormField'
import { useSchemaForm } from '@/components/form/use-schema-form'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/context/auth-context'
import api from '@/lib/api'
import AuthCard from './AuthCard'
import { gucEmail } from './auth-schemas'

// Owner: Arwa (req 1). No sign-up: accounts already exist, and only active ones
// may log in (the server checks).
const schema = z.object({
  email: gucEmail,
  password: z.string().min(1, 'Enter your password'),
})

export default function LoginPage() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const { form, submit, formError, submitting } = useSchemaForm({
    open: true,
    schema,
    defaultValues: { email: location.state?.email ?? '', password: '' },
    onSubmit: async (values) => {
      const { data } = await api.post('/auth/login', values)
      setUser(data)
    },
    // Back to the page that asked for a login, or the role's home page.
    onDone: () => navigate(location.state?.from?.pathname ?? '/', { replace: true }),
  })

  return (
    <AuthCard
      title="Log in"
      description="Use your GUC email and password."
      onSubmit={submit}
      submitLabel="Log in"
      submitting={submitting}
      error={formError}
      footer={
        <Link to="/forgot-password" className="text-primary underline-offset-4 hover:underline">
          Forgot your password?
        </Link>
      }
    >
      <FormField form={form} name="email" label="GUC email">
        {(field) => (
          <Input type="email" autoComplete="username" placeholder="name@guc.edu.eg" {...field} />
        )}
      </FormField>
      <FormField form={form} name="password" label="Password">
        {(field) => <Input type="password" autoComplete="current-password" {...field} />}
      </FormField>
    </AuthCard>
  )
}
