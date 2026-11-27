// Development tools (Switch role menu, login-page role buttons, component examples).
// Off unless VITE_DEV_TOOLS=true in the root .env, and never in production builds, so
// a normal run shows only the real login. The server's /api/dev route stays on in
// development, because the Postman collections log in through it.
export const DEV_TOOLS = import.meta.env.DEV && import.meta.env.VITE_DEV_TOOLS === 'true'
