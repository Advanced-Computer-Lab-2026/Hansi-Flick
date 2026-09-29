import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The single .env file lives in the repo root, shared with the server.
  const env = loadEnv(mode, '..', '')
  const apiPort = env.PORT || 5001

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      // Same origin in development, so the httpOnly auth cookie just works.
      proxy: {
        '/api': `http://localhost:${apiPort}`,
      },
    },
  }
})
