import { Router } from 'express'
import { EMAIL_DOMAINS, ROLES, ACCOUNT_STATUS } from '../constants/index.js'
import { User } from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { sendEmail } from '../services/email.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Adham (reqs 11–14). Mounted at /api/advisors in app.js.
const router = Router()

const COORDINATOR = [ROLES.COORDINATOR]

function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

function validateAdvisorEmail(value) {
  const email = normalizeEmail(value)
  if (!email || !email.endsWith(EMAIL_DOMAINS.STAFF) || !/^[^@\s]+@guc\.edu\.eg$/.test(email)) {
    throw new AppError(400, 'Enter a valid GUC advisor email ending in @guc.edu.eg')
  }
  return email
}

function advisorSummary(advisor, assignedStudentCount = 0) {
  return {
    _id: advisor._id,
    fullName: advisor.fullName,
    email: advisor.email,
    role: advisor.role,
    accountStatus: advisor.accountStatus,
    assignedStudentCount,
    updatedAt: advisor.updatedAt ?? null,
  }
}

async function advisorList() {
  const advisors = await User.find({ role: ROLES.ADVISOR })
    .select('fullName email role accountStatus updatedAt')
    .sort({ fullName: 1 })
    .lean()
  const counts = await User.aggregate([
    {
      $match: {
        role: ROLES.ADVISING_STUDENT,
        assignedAdvisor: { $ne: null },
      },
    },
    { $group: { _id: '$assignedAdvisor', count: { $sum: 1 } } },
  ])
  const countByAdvisor = new Map(counts.map((item) => [String(item._id), item.count]))
  return advisors.map((advisor) =>
    advisorSummary(advisor, countByAdvisor.get(String(advisor._id)) ?? 0),
  )
}

async function findAdvisorByEmail(email) {
  const advisor = await User.findOne({ email, role: ROLES.ADVISOR })
  if (!advisor) throw new AppError(404, 'No advisor exists with that GUC email')
  return advisor
}

function closeCurrentAdvisorHistory(student, advisorId, unassignedAt) {
  const history = student.advisorHistory ?? []
  const current = [...history]
    .reverse()
    .find((entry) => String(entry.advisor) === String(advisorId) && !entry.unassignedAt)
  if (current) current.unassignedAt = unassignedAt
  return history
}

async function notifyAdvisor(advisor, subject, message) {
  await sendEmail(advisor.email, subject, `<p>${message}</p>`)
}

// Req 11: list every advisor, including an inactive advisor who can be added back.
router.get('/', authenticate, requireRole(...COORDINATOR), async (_req, res) => {
  respond.success(res, { data: await advisorList() })
})

// Req 14: the coordinator's assignment form needs the advising roster. This
// module-local endpoint avoids changing the shared students module owned by the
// student-directory team.
router.get('/students', authenticate, requireRole(...COORDINATOR), async (_req, res) => {
  const students = await User.find({ role: ROLES.ADVISING_STUDENT })
    .select('fullName email studentId assignedAdvisor advisorHistory')
    .populate('assignedAdvisor', 'fullName email accountStatus')
    .sort({ fullName: 1 })
    .lean()
  respond.success(res, { data: students })
})

// Req 11 and 13: adding an existing inactive advisor restores the account and
// sends the advisor the notification email. The full name comes from the User record.
router.post('/', authenticate, requireRole(...COORDINATOR), async (req, res) => {
  const email = validateAdvisorEmail(req.body?.email)
  const advisor = await findAdvisorByEmail(email)
  if (advisor.accountStatus === ACCOUNT_STATUS.ACTIVE) {
    throw new AppError(409, 'That advisor is already active in the advising system')
  }

  advisor.accountStatus = ACCOUNT_STATUS.ACTIVE
  await advisor.save()
  await notifyAdvisor(
    advisor,
    'You were added to the advising system',
    `Hello ${advisor.fullName}, your advisor account is active again.`,
  )
  respond.success(res, {
    data: advisorSummary(advisor),
    message: 'Advisor added and notification email sent',
    status: 201,
  })
})

// Req 12 and 13: removing an advisor keeps the User document and all historical
// references. Current student assignments are cleared with advisorHistory entries
// closed, so schedules and other student records are not modified or deleted.
async function removeAdvisor(req, res, emailValue) {
  const email = validateAdvisorEmail(emailValue)
  const advisor = await findAdvisorByEmail(email)
  if (advisor.accountStatus === ACCOUNT_STATUS.INACTIVE) {
    throw new AppError(409, 'That advisor is already removed from the advising system')
  }

  const now = new Date()
  const students = await User.find({
    role: ROLES.ADVISING_STUDENT,
    assignedAdvisor: advisor._id,
  })
  await Promise.all(
    students.map(async (student) => {
      student.assignedAdvisor = undefined
      student.advisorHistory = closeCurrentAdvisorHistory(student, advisor._id, now)
      await student.save()
    }),
  )

  advisor.accountStatus = ACCOUNT_STATUS.INACTIVE
  await advisor.save()
  await notifyAdvisor(
    advisor,
    'You were removed from the advising system',
    `Hello ${advisor.fullName}, your advisor account was removed from active advising.`,
  )
  respond.success(res, {
    data: { ...advisorSummary(advisor), unassignedStudentCount: students.length },
    message: 'Advisor removed and notification email sent',
  })
}

router.delete('/', authenticate, requireRole(...COORDINATOR), async (req, res) => {
  await removeAdvisor(req, res, req.body?.email ?? req.query?.email)
})

router.delete('/:email', authenticate, requireRole(...COORDINATOR), async (req, res) => {
  await removeAdvisor(req, res, req.params.email)
})

// Req 14: assigning or reassigning changes only advisor fields. Schedule,
// requests and plans remain untouched, while every transition is appended to
// advisorHistory and the previous open entry is closed.
router.patch(
  '/assignments/:studentId',
  authenticate,
  requireRole(...COORDINATOR),
  async (req, res) => {
    const student = await User.findOne({
      _id: req.params.studentId,
      role: ROLES.ADVISING_STUDENT,
    })
    if (!student) throw new AppError(404, 'Advising student not found')

    const advisorId = req.body?.advisorId
    const advisorEmail = req.body?.advisorEmail
    const advisor = advisorId
      ? await User.findOne({ _id: advisorId, role: ROLES.ADVISOR })
      : await findAdvisorByEmail(validateAdvisorEmail(advisorEmail))
    if (!advisor) throw new AppError(404, 'Advisor not found')
    if (advisor.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
      throw new AppError(409, 'Only an active advisor can be assigned')
    }
    if (student.assignedAdvisor && String(student.assignedAdvisor) === String(advisor._id)) {
      throw new AppError(409, 'That advisor is already assigned to this student')
    }

    const now = new Date()
    if (student.assignedAdvisor) {
      closeCurrentAdvisorHistory(student, student.assignedAdvisor, now)
    }
    student.assignedAdvisor = advisor._id
    student.advisorHistory = [
      ...(student.advisorHistory ?? []),
      { advisor: advisor._id, assignedAt: now, assignedBy: req.user._id },
    ]
    await student.save()

    respond.success(res, {
      data: {
        student: {
          _id: student._id,
          fullName: student.fullName,
          email: student.email,
          studentId: student.studentId,
          assignedAdvisor: advisorSummary(advisor),
          advisorHistory: student.advisorHistory,
        },
        advisor: advisorSummary(advisor),
      },
      message: 'Advisor assignment saved',
    })
  },
)

export default router
