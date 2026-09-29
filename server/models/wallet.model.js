import mongoose from 'mongoose'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// An advising student's wallet (req 89). Every balance change also writes a
// WalletTransaction with the resulting balance.
const walletSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true, unique: true },
    balance: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'EGP', immutable: true },
  },
  schemaOptions(),
)

export default mongoose.model('Wallet', walletSchema)
