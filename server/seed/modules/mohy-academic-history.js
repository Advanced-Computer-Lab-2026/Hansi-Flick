import bcrypt from 'bcryptjs'
import { COURSE_RECORD_STATUS, MAJORS, RECORD_SEASONS, ROLES } from '../../constants/index.js'
import { AcademicRecord, User } from '../../models/index.js'
import { SEED_PASSWORD } from '../base.js'

// Additive Req 54 examples. Called only by Mohy's approved seed module.
// Never overwrite existing fixture users or any other student's records.
export default async function seedAcademicHistory(base) {
  const { PASSED, FAILED, CURRENT } = COURSE_RECORD_STATUS
  const examples = [
    ['CSEN 102', PASSED, 1.3, RECORD_SEASONS.SPRING],
    ['MATH 103', FAILED, 5, RECORD_SEASONS.SPRING],
    ['MATH 103', PASSED, 2.3, RECORD_SEASONS.FIRST_MAKEUP],
    ['MATH 203', CURRENT, null, base.terms.current.season],
    ['CSEN 911', PASSED, 2, RECORD_SEASONS.SPRING],
    ['CSEN 912', CURRENT, null, base.terms.current.season],
  ]
  for (const [code] of examples) {
    if (!base.courses[code]) throw new Error(`Req 54 fixture requires ${code}`)
  }
  for (const [studentId, fullName, email, populated] of [
    ['54-54001', 'Academic History Example', 'academic.history.example@student.guc.edu.eg', true],
    ['54-54002', 'Academic History Empty', 'academic.history.empty@student.guc.edu.eg', false],
  ]) {
    if (await User.exists({ $or: [{ studentId }, { email }] })) continue
    const student = await User.create({
      studentId,
      fullName,
      email,
      passwordHash: await bcrypt.hash(SEED_PASSWORD, 10),
      role: ROLES.ADVISING_STUDENT,
      major: MAJORS.CSEN,
      currentSemester: 9,
      ...(populated && { gpa: 2.3, assignedAdvisor: base.users.advisors[1]?._id }),
      completedHours: populated
        ? examples
            .filter(([, status]) => status === PASSED)
            .reduce((sum, [code]) => sum + base.courses[code].creditHours, 0)
        : 0,
    })
    if (!populated) continue
    await AcademicRecord.create(
      examples.map(([code, status, grade, season]) => ({
        student: student._id,
        course: base.courses[code]._id,
        academicYear:
          status === CURRENT ? base.terms.current.academicYear : base.terms.previous.academicYear,
        season,
        status,
        grade,
      })),
    )
  }
}
