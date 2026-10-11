import mongoose from 'mongoose'
import { TRANSACTION_TYPES } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// Models a transaction can point to. Both are Sprint 2 collections (reqs 91, 102).
const RELATED_MODELS = ['ExtraHoursRequest', 'Payment']

// One refund credit or payment debit (req 89). createdAt is the transaction date.
const walletTransactionSchema = new mongoose.Schema(
  {
    wallet: { type: ObjectId, ref: 'Wallet', required: true },
    student: { type: ObjectId, ref: 'User', required: true },
    type: { type: String, enum: Object.values(TRANSACTION_TYPES), required: true },
    amount: { type: Number, required: true, min: 0.01 },
    resultingBalance: { type: Number, required: true, min: 0 },
    relatedModel: { type: String, enum: RELATED_MODELS },
    relatedId: { type: ObjectId, refPath: 'relatedModel' },
    description: { type: String, trim: true },
  },
  schemaOptions(),
)

walletTransactionSchema.index({ student: 1, createdAt: -1 })
walletTransactionSchema.index({ wallet: 1, createdAt: -1 })

export default mongoose.model('WalletTransaction', walletTransactionSchema)
