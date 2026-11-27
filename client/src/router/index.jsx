import { createBrowserRouter } from 'react-router'
import AppShell from '@/layout/AppShell'
import AuthLayout from '@/layout/AuthLayout'
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage'
import LoginPage from '@/pages/auth/LoginPage'
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage'
import { DEV_TOOLS } from '@/components/dev/dev-tools'
import ComponentsPage from '@/pages/_examples/ComponentsPage'
import { ROUTED_PAGES } from './pages'
import { HomeRedirect, NotFound, RequireAuth, RequireRole } from './ProtectedRoute'

// Routes come from pages.js; add or change pages there, not here.
const router = createBrowserRouter([
  {
    element: <AuthLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <HomeRedirect /> },
          ...ROUTED_PAGES.map(({ path, roles, element: Page }) => ({
            path,
            element: (
              <RequireRole roles={roles}>
                <Page />
              </RequireRole>
            ),
          })),
          // Development only: every shared component with example data.
          ...(DEV_TOOLS ? [{ path: '/dev/components', element: <ComponentsPage /> }] : []),
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
])

export default router
