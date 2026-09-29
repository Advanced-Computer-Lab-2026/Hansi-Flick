import env from './config/env.js'
import app from './app.js'

app.listen(env.port, (error) => {
  if (error) {
    console.error(`Could not start the API on port ${env.port}: ${error.message}`)
    process.exit(1)
  }
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`)
})
