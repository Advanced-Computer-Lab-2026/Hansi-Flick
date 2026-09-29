import express from 'express'

// Step 1 skeleton. Middleware, route mounting and error handling come in step 4.
const app = express()

app.use(express.json())

app.get('/api/health', (_req, res) => {
  res.json({ success: true, data: { status: 'ok' }, message: 'Server is running' })
})

export default app
