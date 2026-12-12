import {
  EMAIL_DOMAINS,
  MAJORS,
  PUBLICATION_STATUS,
  ROLES,
  SLOT_TYPES,
} from '../../constants/index.js'
import { ScheduleTemplate, Slot, User } from '../../models/index.js'
import seedEvalDemo from './eval-demo.js'
import seedAppointments from './goda-appointments.js'
import seedAutoScheduler from './goda-auto-scheduler.js'
import seedDemo from './goda-demo.js'
import seedRecoveryFixtures from './mohy-recovery.js'
import seedWhatIfFixtures from './mohy-what-if.js'

// Owner: Goda. Extra seed data for schedule templates and schedules (reqs 28–34, 49).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
//
// Base already seeds the Winter 2026 semester 7 templates and assigns every normal
// student to one. This adds:
// - a published Spring 2026 template, so the templates page has a second term;
// - two CSEN semester 7 normal students with no group yet, to assign (req 30);
// - a full DMET 703 tutorial, for slot assignment (reqs 75-78, below);
// - the Sprint 2 evaluation demo cases (eval-demo.js), in both seed modes;
// - Sprint 3 advising appointments (goda-appointments.js), in both seed modes;
// - the Sprint 3 auto-scheduler demo student (goda-auto-scheduler.js), in both seed modes;
// - extra Sprint 3 demo students, meetings and make-ups, plus a printed demo logins list
//   (goda-demo.js), in both seed modes;
// - in the evaluation seed only, Mohy's MS3 What-if and Recovery demo students (the full
//   seed already runs them from mohy.js), so the presentation has every plan state.
export default async function seed(base) {
  const { spring } = base.offerings
  const entry = (code, slotTypes) => {
    const { offering, slots } = spring[code]
    return {
      course: offering.course,
      offering: offering._id,
      slots: slotTypes.map(
        (type) => slots.find((slot) => slot.slotType === type && slot.groupNumber === 1)._id,
      ),
    }
  }

  await ScheduleTemplate.create({
    term: base.terms.previous._id,
    major: MAJORS.CSEN,
    semester: 6,
    studyGroup: 1,
    status: PUBLICATION_STATUS.PUBLISHED,
    entries: [
      entry('CSEN 602', [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL]),
      entry('CSEN 604', [SLOT_TYPES.LECTURE, SLOT_TYPES.LAB]),
    ],
  })

  // Same password as every seeded user.
  const { passwordHash } = base.users.normalStudents[0]
  await User.create(
    [
      ['Kareem Sameh', 'kareem.sameh', '58-24001'],
      ['Lina Fouad', 'lina.fouad', '58-24017'],
    ].map(([fullName, emailName, studentId]) => ({
      fullName,
      email: `${emailName}${EMAIL_DOMAINS.STUDENT}`,
      passwordHash,
      role: ROLES.NORMAL_STUDENT,
      studentId,
      major: MAJORS.CSEN,
      currentSemester: 7,
      gpa: 2.3,
      completedHours: 170,
    })),
  )

  // Slot assignment (reqs 75-78) uses Yasmin's draft from base: DMET 703 still needs
  // a tutorial. Tutorial 5 is made full by lowering its capacity to the students
  // already in it, so "no seats left" can be shown without changing anyone's
  // schedule. Tutorials 6-8 keep their seats.
  const dmet703Tutorial5 = base.offerings.winter['DMET 703'].slots.find(
    (slot) => slot.slotType === SLOT_TYPES.TUTORIAL && slot.groupNumber === 5,
  )
  const tutorial = await Slot.findById(dmet703Tutorial5._id)
  tutorial.maxCapacity = Math.max(1, tutorial.assignedCount)
  await tutorial.save()

  await seedEvalDemo(base)
  await seedAppointments(base)
  await seedAutoScheduler(base)
  await seedDemo(base)
  if (process.argv.includes('--eval')) {
    await seedRecoveryFixtures()
    await seedWhatIfFixtures()
  }
}
