import mongoose from 'mongoose'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  EMAIL_DOMAINS,
  FACULTIES,
  GPA_SCALE,
  MAJORS,
  ROLES,
  STUDENT_ID_PATTERN,
  STUDENT_ROLES,
  STUDENT_TYPES,
} from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const advisorHistorySchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, default: Date.now },
    assignedBy: { type: ObjectId, ref: 'User' },
    unassignedAt: Date,
  },
  { _id: false },
)

// One collection for every role. Student-only fields are left empty on staff.
const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Never returned by queries; use .select('+passwordHash') when checking a login.
    passwordHash: { type: String, required: true, select: false },
    // JWTs issued before this are rejected (set on password reset).
    passwordChangedAt: Date,
    role: { type: String, enum: Object.values(ROLES), required: true },
    // Inactive users cannot log in; nothing is deleted (reqs 1, 10).
    accountStatus: {
      type: String,
      enum: Object.values(ACCOUNT_STATUS),
      default: ACCOUNT_STATUS.ACTIVE,
    },

    // Advisors only: whether the coordinator has them in the advising system
    // (reqs 11-12). A removed advisor keeps their account and can still log in as
    // GUC staff, but loses every advisor function (see requireRole).
    inAdvisingSystem: Boolean,

    // Students only
    studentId: { type: String, trim: true, match: STUDENT_ID_PATTERN },
    faculty: { type: String, enum: Object.values(FACULTIES) },
    major: { type: String, enum: Object.values(MAJORS) },
    currentSemester: { type: Number, min: 1, max: 10 },
    gpa: { type: Number, min: GPA_SCALE.BEST, max: GPA_SCALE.WORST },
    academicStanding: { type: String, enum: Object.values(ACADEMIC_STANDING) },
    completedHours: { type: Number, min: 0 },
    // Standard schedule group within major + semester (reqs 28-30, 34).
    studyGroup: { type: Number, min: 1 },

    // Advising students only
    assignedAdvisor: { type: ObjectId, ref: 'User' },
    // Every assignment, kept on reassignment (req 14).
    advisorHistory: { type: [advisorHistorySchema], default: undefined },
    advisingReasons: {
      type: [{ type: String, enum: Object.values(ADVISING_REASONS) }],
      default: undefined,
    },
    // Drives the probation warning email (req 118).
    consecutiveProbationSemesters: { type: Number, min: 0 },
  },
  schemaOptions({
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash
        return ret
      },
    },
  }),
)

userSchema.virtual('studentType').get(function () {
  if (this.role === ROLES.NORMAL_STUDENT) return STUDENT_TYPES.NORMAL
  if (this.role === ROLES.ADVISING_STUDENT) return STUDENT_TYPES.ADVISING
  return null
})

userSchema.pre('validate', function () {
  const isStudent = STUDENT_ROLES.includes(this.role)

  const domain = isStudent ? EMAIL_DOMAINS.STUDENT : EMAIL_DOMAINS.STAFF
  if (this.email && !this.email.endsWith(domain)) {
    this.invalidate('email', `Email must end with ${domain}`)
  }

  if (isStudent) {
    this.faculty ??= FACULTIES.MET
    this.academicStanding ??= ACADEMIC_STANDING.GOOD
    this.completedHours ??= 0
    for (const field of ['studentId', 'major', 'currentSemester']) {
      if (this[field] == null) this.invalidate(field, `${field} is required for students`)
    }
  }

  if (this.role === ROLES.ADVISOR) {
    this.inAdvisingSystem ??= true
  } else if (this.inAdvisingSystem != null) {
    this.invalidate('inAdvisingSystem', 'Only advisors are in the advising system')
  }

  if (this.role === ROLES.ADVISING_STUDENT) {
    this.advisingReasons ??= []
    this.advisorHistory ??= []
    this.consecutiveProbationSemesters ??= 0
  } else if (this.assignedAdvisor) {
    this.invalidate('assignedAdvisor', 'Only advising students have an assigned advisor')
  }
})

userSchema.index(
  { studentId: 1 },
  { unique: true, partialFilterExpression: { studentId: { $type: 'string' } } },
)
userSchema.index({ role: 1, accountStatus: 1 })
userSchema.index({ role: 1, major: 1, currentSemester: 1 })
userSchema.index({ assignedAdvisor: 1 })

export default mongoose.model('User', userSchema)
