import bcrypt from 'bcryptjs'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExitExamRequest,
  GraduationPlan,
  Term,
  User,
} from '../../models/index.js'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  REQUEST_DECISION as EXIT_EXAM_STATUS,
  MAJORS,
  PUBLICATION_STATUS,
  ROLES,
  SEASONS,
} from '../../constants/index.js'
import { nextTerms, toPlacements } from '../../services/graduation-plans.service.js'

// Invoked only by the repository's explicit seed command. Never run at startup.
export default async function seedGraduationPlans(base) {
  if (await User.exists({ studentId: '99-9103' })) return
  const now = new Date(),
    year = now.getUTCFullYear()
  for (const y of [year - 1, year, year + 1]) {
    for (const [season, start, end, ay] of [
      [SEASONS.WINTER, `${y}-09-01`, `${y + 1}-01-31`, `${y}/${y + 1}`],
      [SEASONS.SPRING, `${y}-02-01`, `${y}-06-30`, `${y - 1}/${y}`],
      [SEASONS.SUMMER, `${y}-07-01`, `${y}-08-31`, `${y - 1}/${y}`],
    ]) {
      if (new Date(end) < now || (await Term.exists({ academicYear: ay, season }))) continue
      await new Term({
        academicYear: ay,
        season,
        termStart: new Date(start),
        termEnd: new Date(end),
        teachingStart: new Date(start),
        teachingEnd: new Date(end),
        advisingDeadline: new Date(start),
        swapDeadline: new Date(start),
      }).save()
    }
  }
  const terms = await nextTerms()
  const curriculum = await Course.find({ 'curriculum.major': MAJORS.CSEN })
  const offerings = await CourseOffering.find({ term: { $in: terms.map((t) => t._id) } })
  const candidates = curriculum.filter(
    (c) =>
      c.courseType !== COURSE_TYPES.ELECTIVE &&
      !c.prerequisites.length &&
      c.creditHours > 0 &&
      c.creditHours <= 10,
  )
  // Prefer courses that already have a published offering in the term, in code order,
  // so the demo rarely has to create one and always picks the same courses. Creating
  // offerings for other courses broke fixtures that need them unoffered (req 70's
  // CSEN 102, req 63's PHYS 101), depending on the database's return order.
  const publishedIn = (course, term) =>
    offerings.some(
      (o) =>
        o.course.equals(course._id) &&
        o.term.equals(term._id) &&
        o.publicationStatus === PUBLICATION_STATUS.PUBLISHED,
    )
  const preferOffered = (term) =>
    [...candidates].sort(
      (a, b) =>
        Number(publishedIn(b, term)) - Number(publishedIn(a, term)) || a.code.localeCompare(b.code),
    )
  const first = preferOffered(terms[0]).find(
    (c) =>
      c.offeringSeasons.includes(terms[0].season) &&
      !offerings.some(
        (o) =>
          o.course.equals(c._id) &&
          o.term.equals(terms[0]._id) &&
          o.publicationStatus !== PUBLICATION_STATUS.PUBLISHED,
      ),
  )
  const second = preferOffered(terms[1]).find(
    (c) => !c.equals(first) && c.offeringSeasons.includes(terms[1].season),
  )
  candidates.sort((a, b) => a.code.localeCompare(b.code))
  const failed = candidates.find(
    (c) => !c.equals(first) && !c.equals(second) && !offerings.some((o) => o.course.equals(c._id)),
  )
  if (!first || !second || !failed)
    throw new Error(
      'Graduation demo needs three introductory courses, including one without a current/future offering',
    )
  const completedElectives = curriculum
    .filter((c) => c.courseType === COURSE_TYPES.ELECTIVE)
    .slice(0, 4)
  const demoCurriculum = curriculum.filter(
    (c) => c.courseType !== COURSE_TYPES.ELECTIVE || completedElectives.some((e) => e.equals(c)),
  )
  const advisor = base.users.advisors[0]
  const student = await new User({
    fullName: 'Graduation Demo Student',
    email: 'graduation.demo@student.guc.edu.eg',
    passwordHash: await bcrypt.hash('Password123', 10),
    role: ROLES.ADVISING_STUDENT,
    studentId: '99-9103',
    major: MAJORS.CSEN,
    currentSemester: 10,
    gpa: 2,
    assignedAdvisor: advisor._id,
    completedHours: demoCurriculum
      .filter((c) => ![first, second, failed].some((x) => x.equals(c)))
      .reduce((n, c) => n + c.creditHours, 0),
  }).save()
  for (const course of demoCurriculum) {
    if (course.equals(first) || course.equals(second)) continue
    await new AcademicRecord({
      student: student._id,
      course: course._id,
      academicYear: `${year - 1}/${year}`,
      season:
        completedElectives.findIndex((c) => c.equals(course)) >= 2
          ? SEASONS.SPRING
          : SEASONS.WINTER,
      status: course.equals(failed) ? COURSE_RECORD_STATUS.FAILED : COURSE_RECORD_STATUS.PASSED,
      grade: course.equals(failed) ? 5 : 2,
    }).save()
  }
  for (const [course, term] of [
    [first, terms[0]],
    [second, terms[1]],
  ]) {
    if (!(await CourseOffering.exists({ course: course._id, term: term._id })))
      await new CourseOffering({
        course: course._id,
        term: term._id,
        publicationStatus: PUBLICATION_STATUS.PUBLISHED,
        publishedAt: new Date(),
      }).save()
  }
  const assignments = [
    { course: first._id, term: terms[0]._id },
    { course: second._id, term: terms[1]._id },
  ]
  await new GraduationPlan({
    student: student._id,
    createdBy: advisor._id,
    title: 'Graduation demonstration plan',
    terms: terms.map((t) => t._id),
    placements: toPlacements(assignments, terms),
    notes:
      'Private draft: request and obtain approval for the failed course’s exit exam, then select it here and submit.',
  }).save()
  await new ExitExamRequest({
    student: student._id,
    requestedBy: advisor._id,
    course: failed._id,
    terms: terms.map((t) => t._id),
    reason:
      'The remaining failed course has no published repeat offering in the next three planning terms.',
    status: EXIT_EXAM_STATUS.PENDING,
  }).save()
}
