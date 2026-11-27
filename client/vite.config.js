import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The single .env file lives in the repo root, shared with the server.
  const env = loadEnv(mode, '..', '')
  const apiPort = env.PORT || 5001

  return {
    // VITE_* settings (e.g. VITE_DEV_TOOLS) come from the same root .env.
    envDir: '..',
    plugins: [react(), tailwindcss()],
    resolve: {
      // import { Button } from '@/components/ui/button'
      alias: { '@': path.resolve(import.meta.dirname, 'src') },
    },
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
