import mongoose from 'mongoose'
import env from './env.js'

// Connects to the database named in MONGO_DB (acl_<yourname>, or acl_eval).
export async function connectDB() {
  await mongoose.connect(env.mongoUri, { dbName: env.mongoDb })
  console.log(`MongoDB connected: ${env.mongoDb}`)
}

export async function disconnectDB() {
  await mongoose.disconnect()
}
