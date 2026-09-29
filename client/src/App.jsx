import { useEffect, useState } from 'react'

// Temporary step 1 page: proves the client reaches the server through the
// Vite proxy. Replaced by the router and app shell in step 6.
export default function App() {
  const [status, setStatus] = useState('Checking server...')

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((body) => setStatus(body.message))
      .catch(() => setStatus('Server not reachable'))
  }, [])

  return (
    <main>
      <h1>GUC Schedule Management</h1>
      <p>API: {status}</p>
    </main>
  )
}
