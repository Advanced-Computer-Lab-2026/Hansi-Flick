import dns from 'node:dns'
import mongoose from 'mongoose'
import env from './env.js'

// Some networks (phone hotspots especially) answer the mongodb+srv lookup in a
// way Node's DNS client rejects (querySrv EBADRESP/ECONNREFUSED), even though the
// Mac itself resolves it. Then we retry once through public DNS.
const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8']
const isSrvLookupError = (error) => /querySrv|queryTxt/.test(error?.message ?? '')

// Connects to the database named in MONGO_DB (acl_<yourname>, or acl_eval).
export async function connectDB() {
  const options = { dbName: env.mongoDb }
  try {
    await mongoose.connect(env.mongoUri, options)
  } catch (error) {
    if (!isSrvLookupError(error)) throw error
    console.warn('Database address lookup failed on this network; retrying with public DNS.')
    dns.setServers(PUBLIC_DNS)
    await mongoose.connect(env.mongoUri, options)
  }
  console.log(`MongoDB connected: ${env.mongoDb}`)
}

export async function disconnectDB() {
  await mongoose.disconnect()
}
