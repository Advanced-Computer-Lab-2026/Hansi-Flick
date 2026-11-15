import bcrypt from 'bcryptjs'
import { AcademicRecord, CourseOffering, StudentSchedule, Term, User } from '../../models/index.js'
import {
  COURSE_RECORD_STATUS,
  MAJORS,
  PUBLICATION_STATUS,
  RECORD_SEASONS,
  ROLES,
  SCHEDULE_STATUS,
} from '../../constants/index.js'

// Real catalogue/offering references for builder checks. Additive, idempotent,
// and confined to a dedicated example student. No slots or seats are assigned.
export default async function seedBuilder(
  base,
  {
    email = 'layal.builder@student.guc.edu.eg',
    studentId = '71-74001',
    fullName = 'Layal schedule builder example',
  } = {},
) {
  const existing = await User.findOne({ email })
  if (existing) return { studentId: existing._id, created: false }
  const term = base?.terms.current ?? (await Term.findCurrent())
  const advisor =
    base?.users.advisors[0] ??
    (await User.findOne({ role: ROLES.ADVISOR, inAdvisingSystem: true }).sort({ _id: 1 }))
  if (!term || !advisor) throw new Error('The builder example needs a term and an Advisor')
  const offerings = (
    await CourseOffering.find({ term: term._id, publicationStatus: PUBLICATION_STATUS.PUBLISHED })
      .populate('course')
      .sort({ _id: 1 })
  ).filter(
    (offering) =>
      offering.course?.curriculum.some(
        (item) => item.major === MAJORS.CSEN && item.semester != null && item.semester <= 10,
      ) &&
      offering.course.offeringSeasons.includes(term.season) &&
      offering.course.creditHours <= 12 &&
      offering.eligibleGroups.some((item) => item.major === MAJORS.CSEN && item.semester <= 10),
  )
  const first = offerings.find((a) =>
    offerings.some(
      (b) =>
        String(a._id) !== String(b._id) &&
        !a.course.prerequisites.some((key) => String(key) === String(b.course._id)) &&
        !b.course.prerequisites.some((key) => String(key) === String(a.course._id)),
    ),
  )
  const second =
    first &&
    offerings.find(
      (b) =>
        String(first._id) !== String(b._id) &&
        !first.course.prerequisites.some((key) => String(key) === String(b.course._id)) &&
        !b.course.prerequisites.some((key) => String(key) === String(first.course._id)),
    )
  if (!first || !second)
    throw new Error('The builder example needs two independent published CSEN offerings')
  const student = await User.create({
    fullName,
    email,
    studentId,
    passwordHash: await bcrypt.hash('Password123', 10),
    role: ROLES.ADVISING_STUDENT,
    major: MAJORS.CSEN,
    currentSemester: 10,
    gpa: 2,
    completedHours: 0,
    assignedAdvisor: advisor._id,
  })
  const prerequisites = [
    ...new Set([first, second].flatMap((offering) => offering.course.prerequisites.map(String))),
  ]
  const year = Number(term.academicYear.slice(0, 4))
  if (prerequisites.length)
    await AcademicRecord.create(
      prerequisites.map((course) => ({
        student: student._id,
        course,
        academicYear: `${year - 1}/${year}`,
        season: RECORD_SEASONS.WINTER,
        status: COURSE_RECORD_STATUS.PASSED,
        grade: 2,
      })),
    )
  await StudentSchedule.create({
    student: student._id,
    term: term._id,
    status: SCHEDULE_STATUS.DRAFT,
    entries: [{ course: first.course._id, offering: first._id, slots: [], isMandatory: false }],
    createdBy: advisor._id,
  })
  return {
    created: true,
    studentId: student._id,
    termId: term._id,
    initialOffering: first._id,
    addOffering: second._id,
  }
}
