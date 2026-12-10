import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  EMAIL_DOMAINS,
  EXTRA_HOURS_DECISION,
  GRADUATION_PLAN_STATUS,
  MAJORS,
  MANDATORY_REMOVAL_REASONS,
  MEETING_FREQUENCIES,
  PUBLICATION_STATUS,
  REFERENCE_PREFIXES,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_ACTIVITY_ACTIONS,
  SCHEDULE_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
  SWAP_REQUEST_STATUS,
  TIME_SLOTS,
  DAYS,
  getCreditAllowance,
} from '../../constants/index.js'
import {
  AcademicRecord,
  CourseOffering,
  ExitExamRequest,
  ExtraHoursRequest,
  GraduationPlan,
  MandatoryRemovalRequest,
  ScheduleActivity,
  Slot,
  SlotChangeRequest,
  StudentSchedule,
  SwapRequest,
  User,
  Wallet,
} from '../../models/index.js'
import { validateFinalPlan } from '../../services/graduation-plans.service.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Goda. Evaluation demo cases (Sprint 2 evaluation checklist). Runs in the
// full seed AND in `npm run seed:eval`, after every other module. Everything here
// belongs to NEW students, so no existing fixture or Postman collection changes:
// - normal students: a matching swap pair (with Farida), an open request nobody can
//   complete, a completed swap and a withdrawn one (reqs 35-39);
// - advising students with schedules ready for review, for pending, approved and
//   rejected slot-change requests (reqs 40-48);
// - pending, approved and rejected mandatory-removal requests (reqs 64-69);
// - pending and rejected extra-hours requests (reqs 83-87);
// - submitted and accepted graduation plans, an approved and a rejected exit exam,
//   and a second pending one (reqs 103-115);
// - processed and reopened schedule history over many dates, students and every
//   Advisor, for search, filters and export (reqs 123-126);
// - more offerings in the previous term (req 23).
// Every password is Password123, like the rest of the seed.

const { CSEN, DMET } = MAJORS
const { LECTURE, TUTORIAL, LAB } = SLOT_TYPES

const date = (value) => new Date(value)
const stamped = (when) => ({ createdAt: date(when), updatedAt: date(when) })
const saveWithDates = (Model, docs) =>
  Promise.all(docs.map((doc) => new Model(doc).save({ timestamps: false })))
const step = (status, by, when, note) => ({ status, by: by._id ?? by, at: date(when), note })
const staffCopy = (user) => ({
  user: user._id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
})
const emailOf = (fullName) =>
  `${fullName.toLowerCase().replace(/\s+/g, '.')}${EMAIL_DOMAINS.STUDENT}`
const idOf = (value) => String(value?._id ?? value)

export default async function seedEvalDemo(base) {
  const { coordinator, advisors, advisingStudents, normalStudents } = base.users
  const { passwordHash } = normalStudents[0]
  const term = base.terms.current
  const entry = entryBuilder(base.offerings.winter)
  const csenGroup = (group) =>
    ['CSEN 701', 'DMET 502', 'CSEN 703', 'CSEN 702', 'CSEN 704'].map((code) => entry(code, group))

  await seedPreviousTermOfferings(base)
  await seedSwaps(base, passwordHash)

  // --- Advising students -----------------------------------------------------
  const byStudentId = (studentId) => advisingStudents.find((s) => s.studentId === studentId)
  const [rania, omarKhaled, salmaYoussef, hanySamir, mariamEzzat] = advisors
  const ali = byStudentId('58-10877')
  const karim = byStudentId('58-13390')
  const ahmed = byStudentId('58-12034')
  const salmaHesham = byStudentId('61-10245')

  const createAdvisingStudent = async ({ name, studentId, advisor, from, gpa, reasons }) => {
    const student = await User.create({
      fullName: name,
      email: emailOf(name),
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      studentId,
      major: CSEN,
      currentSemester: 7,
      gpa,
      academicStanding: ACADEMIC_STANDING.GOOD,
      advisingReasons: reasons,
      assignedAdvisor: advisor._id,
      advisorHistory: [
        { advisor: advisor._id, assignedAt: date('2026-09-14'), assignedBy: coordinator._id },
      ],
      completedHours: from.completedHours,
    })
    await cloneRecords(from, student)
    await Wallet.create({ student: student._id, balance: 0 })
    return student
  }
  const { MORE_THAN_TWO_FAILED, TRANSFER, UNATTENDED_COURSES } = ADVISING_REASONS
  // Ready for review: slot-change requests can only be made on these (req 40).
  const nourhan = await createAdvisingStudent({
    name: 'Nourhan Adel',
    studentId: '58-15021',
    advisor: salmaYoussef,
    from: karim,
    gpa: 2.6,
    reasons: [TRANSFER],
  })
  const mahmoud = await createAdvisingStudent({
    name: 'Mahmoud Saber',
    studentId: '58-15134',
    advisor: hanySamir,
    from: ali,
    gpa: 2.3,
    reasons: [MORE_THAN_TWO_FAILED],
  })
  // Processed by different Advisors, for the activity history (reqs 123-126).
  const reem = await createAdvisingStudent({
    name: 'Reem Wael',
    studentId: '58-15247',
    advisor: mariamEzzat,
    from: karim,
    gpa: 3.2,
    reasons: [TRANSFER],
  })
  const hazem = await createAdvisingStudent({
    name: 'Hazem Tarek',
    studentId: '58-15360',
    advisor: salmaYoussef,
    from: karim,
    gpa: 2.9,
    reasons: [UNATTENDED_COURSES],
  })
  // Exactly two failed courses (CSEN 601, CSEN 604): eligible for the makeup.
  const dina = await createAdvisingStudent({
    name: 'Dina Samir',
    studentId: '58-15473',
    advisor: hanySamir,
    from: ahmed,
    gpa: 2.8,
    reasons: [MORE_THAN_TWO_FAILED],
  })

  const readySchedule = (student, entries, advisor, when) => ({
    student: student._id,
    term: term._id,
    entries,
    status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
    createdBy: advisor._id,
    readyForReviewAt: date(when),
    readyForReviewBy: advisor._id,
  })
  // `version` follows the app: +1 on every process and reopen.
  const processedSchedule = (student, entries, advisor, when, version = 2) => ({
    student: student._id,
    term: term._id,
    entries,
    status: SCHEDULE_STATUS.PROCESSED,
    version,
    createdBy: advisor._id,
    readyForReviewAt: date(when),
    readyForReviewBy: advisor._id,
    processedAt: date(when),
    processedBy: advisor._id,
  })
  const [nourhanSchedule, mahmoudSchedule, reemSchedule, hazemSchedule, dinaSchedule] =
    await StudentSchedule.create([
      readySchedule(nourhan, csenGroup(1), salmaYoussef, '2026-09-30T12:00:00'),
      readySchedule(mahmoud, csenGroup(2), hanySamir, '2026-09-29T12:00:00'),
      processedSchedule(reem, csenGroup(3), mariamEzzat, '2026-10-03T11:00:00'),
      processedSchedule(hazem, csenGroup(1), salmaYoussef, '2026-10-08T10:00:00', 4),
      // Without CSEN 702: its prerequisite CSEN 601 is failed.
      processedSchedule(
        dina,
        csenGroup(2).filter((_, index) => index !== 3),
        hanySamir,
        '2026-10-06T13:00:00',
      ),
    ])

  // --- Slot-change requests (reqs 40-48) ----------------------------------------
  const slotOf = (schedule, code, type) => {
    const { offering, slots } = base.offerings.winter[code]
    const scheduleEntry = schedule.entries.find((e) => idOf(e.offering) === idOf(offering._id))
    const slot = slots.find(
      (s) => s.slotType === type && scheduleEntry.slots.some((id) => idOf(id) === idOf(s._id)),
    )
    return { offering, slot, course: offering.course }
  }
  const slotChange = (student, schedule, code, type, fields) => {
    const { offering, slot, course } = slotOf(schedule, code, type)
    return {
      student: student._id,
      term: term._id,
      schedule: schedule._id,
      course,
      offering: offering._id,
      slotType: type,
      currentSlot: slot._id,
      advisor: student.assignedAdvisor,
      ...fields,
    }
  }
  const pendingChange = (student, when, preferenceNote) => ({
    preferenceNote,
    status: SLOT_CHANGE_STATUS.PENDING,
    history: [step(SLOT_CHANGE_STATUS.PENDING, student, when)],
    ...stamped(when),
  })
  // Mahmoud was moved from tutorial 1 of CSEN 702 into tutorial 2, to match his lab.
  const csen702 = base.offerings.winter['CSEN 702']
  const mahmoud702Tutorial = slotOf(mahmoudSchedule, 'CSEN 702', TUTORIAL).slot
  const oldTutorial =
    csen702.slots.find(
      (s) =>
        s.slotType === TUTORIAL &&
        s.groupNumber !== mahmoud702Tutorial.groupNumber &&
        s.lectureGroup === mahmoud702Tutorial.lectureGroup,
    ) ?? csen702.slots.find((s) => s.slotType === TUTORIAL && !s._id.equals(mahmoud702Tutorial._id))
  await saveWithDates(SlotChangeRequest, [
    slotChange(
      nourhan,
      nourhanSchedule,
      'CSEN 701',
      TUTORIAL,
      pendingChange(nourhan, '2026-10-12T10:30:00', 'Any tutorial on Sunday or Tuesday, please.'),
    ),
    slotChange(
      mahmoud,
      mahmoudSchedule,
      'CSEN 704',
      LAB,
      pendingChange(mahmoud, '2026-10-13T09:15:00', 'A later lab group; I commute from Tanta.'),
    ),
    slotChange(
      mahmoud,
      mahmoudSchedule,
      'DMET 502',
      TUTORIAL,
      pendingChange(mahmoud, '2026-10-14T16:40:00', 'Any group that avoids Thursday.'),
    ),
    slotChange(nourhan, nourhanSchedule, 'CSEN 703', TUTORIAL, {
      preferenceNote: 'Tutorial group 2 if possible.',
      status: SLOT_CHANGE_STATUS.REJECTED,
      decidedBy: salmaYoussef._id,
      decidedAt: date('2026-10-02T14:00:00'),
      responseNote: 'Every other CSEN 703 tutorial that fits your schedule is full.',
      history: [
        step(SLOT_CHANGE_STATUS.PENDING, nourhan, '2026-10-01T09:00:00'),
        step(
          SLOT_CHANGE_STATUS.REJECTED,
          salmaYoussef,
          '2026-10-02T14:00:00',
          'Every other CSEN 703 tutorial that fits your schedule is full.',
        ),
      ],
      ...stamped('2026-10-01T09:00:00'),
    }),
    {
      ...slotChange(mahmoud, mahmoudSchedule, 'CSEN 702', TUTORIAL, {}),
      currentSlot: oldTutorial._id,
      replacementSlot: mahmoud702Tutorial._id,
      preferenceNote: 'Please put my tutorial in the same group as my lab.',
      status: SLOT_CHANGE_STATUS.APPROVED,
      decidedBy: hanySamir._id,
      decidedAt: date('2026-10-01T11:00:00'),
      responseNote: `Moved to tutorial ${mahmoud702Tutorial.groupNumber}.`,
      history: [
        step(SLOT_CHANGE_STATUS.PENDING, mahmoud, '2026-09-30T08:45:00'),
        step(
          SLOT_CHANGE_STATUS.APPROVED,
          hanySamir,
          '2026-10-01T11:00:00',
          `Moved to tutorial ${mahmoud702Tutorial.groupNumber}.`,
        ),
      ],
      ...stamped('2026-09-30T08:45:00'),
    },
  ])

  // --- Mandatory removal (reqs 64-69) -------------------------------------------
  const removal = (student, code, reason, explanation, when, decision) => ({
    student: student._id,
    course: base.courses[code]._id,
    term: term._id,
    requestedBy: student.assignedAdvisor,
    reason,
    explanation,
    status: decision?.status ?? REQUEST_DECISION.PENDING,
    ...(decision && {
      decidedBy: coordinator._id,
      decidedAt: date(decision.when),
      responseNote: decision.note,
    }),
    history: [
      step(REQUEST_DECISION.PENDING, student.assignedAdvisor, when),
      ...(decision ? [step(decision.status, coordinator, decision.when, decision.note)] : []),
    ],
    ...stamped(when),
  })
  const { MAKEUP_ELIGIBILITY, RESTRICTED_PAIR } = MANDATORY_REMOVAL_REASONS
  await saveWithDates(MandatoryRemovalRequest, [
    removal(
      mahmoud,
      'CSEN 603',
      RESTRICTED_PAIR,
      'CSEN 602 and CSEN 603 are a restricted CS pair, so CSEN 603 moves to the next Spring term.',
      '2026-10-09T10:00:00',
    ),
    removal(
      salmaHesham,
      'COMM 401',
      MAKEUP_ELIGIBILITY,
      'Salma has exactly two failed courses, so she can sit the COMM 401 makeup instead of retaking it.',
      '2026-10-10T12:30:00',
    ),
    removal(
      dina,
      'CSEN 604',
      MAKEUP_ELIGIBILITY,
      'Dina has exactly two failed courses, so she can sit the CSEN 604 makeup.',
      '2026-09-25T09:00:00',
      {
        status: REQUEST_DECISION.APPROVED,
        when: '2026-09-26T13:00:00',
        note: 'Confirmed: two failed courses, eligible for the makeup.',
      },
    ),
    removal(
      mahmoud,
      'MNGT 601',
      MAKEUP_ELIGIBILITY,
      'MNGT 601 could be taken as a makeup exam.',
      '2026-09-27T11:00:00',
      {
        status: REQUEST_DECISION.REJECTED,
        when: '2026-09-28T15:00:00',
        note: 'Mahmoud has three failed courses, so he is not eligible for the makeup.',
      },
    ),
  ])

  // --- Extra hours (reqs 83-87) -------------------------------------------------
  await seedExtraHours(base, [
    { student: nourhan, when: '2026-10-11T10:00:00' },
    { student: mahmoud, when: '2026-10-12T11:30:00', preferRepeat: true },
    {
      student: reem,
      when: '2026-10-04T09:00:00',
      decision: EXTRA_HOURS_DECISION.REJECTED,
      decidedAt: '2026-10-05T12:00:00',
      note: 'Reem is a transfer student; finish this term at the standard allowance first.',
    },
  ])

  // --- Schedule activity history (reqs 123-126) ----------------------------------
  const activity = (student, schedule, action, version, staff, when, reason) => ({
    student: student._id,
    schedule: schedule._id,
    action,
    scheduleVersion: version,
    staff: staffCopy(staff),
    reason,
    ...stamped(when),
  })
  const { PROCESSED, REOPENED } = SCHEDULE_ACTIVITY_ACTIONS
  // Base processes every normal student's schedule on 15 September (req 30).
  const normalSchedules = await StudentSchedule.find({
    term: term._id,
    status: SCHEDULE_STATUS.PROCESSED,
    student: {
      $in: (await User.find({ role: ROLES.NORMAL_STUDENT }).select('_id')).map((u) => u._id),
    },
  }).populate('student', 'fullName studentId')
  normalSchedules.sort((a, b) => a.student.studentId.localeCompare(b.student.studentId))
  const minutes = (index) =>
    `2026-09-15T${String(9 + Math.floor((index * 7) / 60)).padStart(2, '0')}:${String(
      (index * 7) % 60,
    ).padStart(2, '0')}:00`
  const reopenReason = 'The CSEN 704 lab moved to Thursday; choose another lab group.'
  await saveWithDates(ScheduleActivity, [
    ...normalSchedules.map((schedule, index) =>
      activity(
        schedule.student,
        schedule,
        PROCESSED,
        schedule.version,
        coordinator,
        minutes(index),
      ),
    ),
    activity(reem, reemSchedule, PROCESSED, 2, mariamEzzat, '2026-10-03T11:00:00'),
    activity(dina, dinaSchedule, PROCESSED, 2, hanySamir, '2026-10-06T13:00:00'),
    activity(hazem, hazemSchedule, PROCESSED, 2, salmaYoussef, '2026-09-29T10:00:00'),
    activity(hazem, hazemSchedule, REOPENED, 3, coordinator, '2026-10-05T15:20:00', reopenReason),
    activity(hazem, hazemSchedule, PROCESSED, 4, salmaYoussef, '2026-10-08T10:00:00'),
  ])

  await seedGraduation(base, { rania, omarKhaled, salmaYoussef, hanySamir }, passwordHash)
}

// The study-group entry of a winter course, as base builds it: tutorial and lab
// `group` plus the lecture group they belong to.
function entryBuilder(winterOfferings) {
  return (code, group) => {
    const { offering, slots } = winterOfferings[code]
    const own = slots.filter((slot) => slot.slotType !== LECTURE && slot.groupNumber === group)
    const lecture = slots.find(
      (slot) => slot.slotType === LECTURE && slot.groupNumber === own[0]?.lectureGroup,
    )
    return {
      course: offering.course,
      offering: offering._id,
      slots: [lecture, ...own].filter(Boolean).map((slot) => slot._id),
    }
  }
}

// A new student gets an existing student's grade history (not this term's courses).
export async function cloneRecords(from, to, change = (record) => record) {
  const records = await AcademicRecord.find({
    student: from._id,
    status: { $ne: COURSE_RECORD_STATUS.CURRENT },
  }).lean()
  await AcademicRecord.create(
    // eslint-disable-next-line no-unused-vars
    records.map(({ _id, __v, createdAt, updatedAt, ...record }) =>
      change({ ...record, student: to._id }),
    ),
  )
}

// Previous term (Spring 2025/2026): a few more offerings for the term selector (req 23).
async function seedPreviousTermOfferings(base) {
  const previous = base.terms.previous
  const template = await CourseOffering.findOne({ term: previous._id }).lean()
  const meeting = (day, slotNumber, room) => ({
    day,
    startTime: TIME_SLOTS[slotNumber - 1].startTime,
    endTime: TIME_SLOTS[slotNumber - 1].endTime,
    room,
    frequency: MEETING_FREQUENCIES.WEEKLY,
  })
  const layouts = [
    ['CSEN 601', DAYS.SUNDAY, [TUTORIAL, LAB]],
    ['CSEN 603', DAYS.MONDAY, [TUTORIAL]],
    ['MNGT 601', DAYS.TUESDAY, [TUTORIAL]],
    ['DMET 601', DAYS.WEDNESDAY, [TUTORIAL, LAB]],
    ['DMET 602', DAYS.THURSDAY, [TUTORIAL]],
  ]
  for (const [index, [code, day, parts]] of layouts.entries()) {
    const course = base.courses[code]
    const offering = await CourseOffering.create({
      course: course._id,
      term: previous._id,
      instructors: template?.instructors ?? [],
      eligibleGroups: course.curriculum
        .filter((placement) => placement.semester)
        .map(({ major, semester }) => ({ major, semester })),
      publicationStatus: PUBLICATION_STATUS.PUBLISHED,
      publishedAt: previous.termStart,
    })
    await Slot.create({
      offering: offering._id,
      term: previous._id,
      slotType: LECTURE,
      groupNumber: 1,
      meetings: [meeting(day, 2, `H${14 + index}`)],
      maxCapacity: 250,
    })
    for (const [partIndex, slotType] of parts.entries()) {
      await Slot.create({
        offering: offering._id,
        term: previous._id,
        slotType,
        groupNumber: 1,
        lectureGroup: 1,
        meetings: [
          meeting(day, 3 + partIndex, slotType === LAB ? `C6.${110 + index}` : `C7.${210 + index}`),
        ],
        maxCapacity: 25,
      })
    }
  }
}

// Reqs 35-39. Farida (group 1) already wants group 2; Omar Hisham (group 2) wants
// group 1, so each can complete the other's request. Lama wants group 1 or 2. Sara
// (DMET group 5) wants group 6, where nobody is, so nobody can complete hers.
async function seedSwaps(base, passwordHash) {
  const { coordinator, normalStudents } = base.users
  const term = base.terms.current
  const farida = normalStudents[0]
  const rana = normalStudents.find((s) => s.studentId === '58-23087')
  const templateOf = (major, studyGroup) =>
    base.templates.find(
      (t) =>
        t.major === major &&
        t.studyGroup === studyGroup &&
        t.status === PUBLICATION_STATUS.PUBLISHED,
    )
  const specs = [
    ['Omar Hisham', '58-25011', CSEN, 2],
    ['Lama Khaled', '58-25124', CSEN, 3],
    ['Yara Nasser', '58-25237', CSEN, 1],
    ['Tarek Saad', '58-25340', CSEN, 2],
    ['Mazen Fathy', '58-25453', CSEN, 1],
    ['Sara Mohsen', '58-25566', DMET, 5],
  ]
  const students = await User.create(
    specs.map(([fullName, studentId, major, studyGroup]) => ({
      fullName,
      email: emailOf(fullName),
      passwordHash,
      role: ROLES.NORMAL_STUDENT,
      studentId,
      major,
      currentSemester: 7,
      studyGroup,
      gpa: 2.4,
      completedHours: 170,
    })),
  )
  for (const student of students)
    await cloneRecords(student.major === DMET ? rana : farida, student)
  const schedules = await StudentSchedule.create(
    students.map((student) => {
      const groupTemplate = templateOf(student.major, student.studyGroup)
      return {
        student: student._id,
        term: term._id,
        template: groupTemplate._id,
        entries: groupTemplate.entries.map((e) => e.toObject()),
        status: SCHEDULE_STATUS.PROCESSED,
        createdBy: coordinator._id,
        processedAt: date('2026-09-15'),
        processedBy: coordinator._id,
      }
    }),
  )
  const [omar, lama, yara, tarek, mazen, sara] = students
  const scheduleOf = (student) => schedules.find((s) => s.student.equals(student._id))

  // Yara (group 1) and Tarek (group 2) already swapped: whole schedules and groups.
  const yaraSchedule = scheduleOf(yara)
  const tarekSchedule = scheduleOf(tarek)
  const yaraEntries = yaraSchedule.entries.map((e) => e.toObject())
  const yaraTemplate = yaraSchedule.template
  yaraSchedule.set({
    entries: tarekSchedule.entries.map((e) => e.toObject()),
    template: tarekSchedule.template,
  })
  tarekSchedule.set({ entries: yaraEntries, template: yaraTemplate })
  yara.studyGroup = 2
  tarek.studyGroup = 1
  await Promise.all([yaraSchedule.save(), tarekSchedule.save(), yara.save(), tarek.save()])

  const open = (student, group, desiredGroups, when) => ({
    student: student._id,
    term: term._id,
    schedule: scheduleOf(student)._id,
    currentGroup: group,
    desiredGroups,
    status: SWAP_REQUEST_STATUS.OPEN,
    history: [step(SWAP_REQUEST_STATUS.OPEN, student, when)],
    ...stamped(when),
  })
  await saveWithDates(SwapRequest, [
    open(omar, 2, [1], '2026-10-08T13:00:00'),
    open(lama, 3, [1, 2], '2026-10-09T18:20:00'),
    open(sara, 5, [6], '2026-10-10T11:10:00'),
    {
      ...open(yara, 1, [2], '2026-10-03T10:00:00'),
      status: SWAP_REQUEST_STATUS.COMPLETED,
      swappedGroup: 2,
      decidedBy: tarek._id,
      decidedAt: date('2026-10-04T12:30:00'),
      history: [
        step(SWAP_REQUEST_STATUS.OPEN, yara, '2026-10-03T10:00:00'),
        step(
          SWAP_REQUEST_STATUS.COMPLETED,
          tarek,
          '2026-10-04T12:30:00',
          'Swapped with a student in group 2',
        ),
      ],
    },
    {
      ...open(mazen, 1, [3], '2026-10-01T09:30:00'),
      status: SWAP_REQUEST_STATUS.WITHDRAWN,
      history: [
        step(SWAP_REQUEST_STATUS.OPEN, mazen, '2026-10-01T09:30:00'),
        step(SWAP_REQUEST_STATUS.WITHDRAWN, mazen, '2026-10-06T17:00:00'),
      ],
    },
  ])
}

// Reqs 83-87: eligibility is computed from the student's real schedule and records,
// like the app does. One course each, never passed and not already in the schedule.
async function seedExtraHours(base, examples) {
  const { coordinator } = base.users
  const term = base.terms.current
  const offeredCodes = new Set([
    ...Object.keys(base.offerings.winter),
    ...Object.keys(base.offerings.winterElectives),
  ])
  for (const example of examples) {
    const { student } = example
    const [schedule, records] = await Promise.all([
      StudentSchedule.findOne({ student: student._id, term: term._id }).populate(
        'entries.course',
        'creditHours',
      ),
      AcademicRecord.find({ student: student._id }).select('course status').lean(),
    ])
    const hoursBefore = (schedule?.entries ?? []).reduce(
      (total, e) => total + (e.course?.creditHours ?? 0),
      0,
    )
    const passed = new Set(
      records.filter((r) => r.status === COURSE_RECORD_STATUS.PASSED).map((r) => idOf(r.course)),
    )
    const attempted = new Set(records.map((r) => idOf(r.course)))
    const inSchedule = new Set((schedule?.entries ?? []).map((e) => idOf(e.course)))
    const options = Object.values(base.courses).filter(
      (course) =>
        offeredCodes.has(course.code) &&
        course.creditHours > 0 &&
        !passed.has(idOf(course)) &&
        !inSchedule.has(idOf(course)),
    )
    const course =
      (example.preferRepeat && options.find((c) => attempted.has(idOf(c)))) ||
      options.find((c) => !attempted.has(idOf(c)))
    if (!course) throw new Error(`No extra-hours course for ${student.studentId}`)
    const allowance = getCreditAllowance(student.currentSemester, student.academicStanding)
    const decided = example.decision && {
      decision: example.decision,
      decidedBy: coordinator._id,
      decidedAt: date(example.decidedAt),
      responseNote: example.note,
    }
    await saveWithDates(ExtraHoursRequest, [
      {
        reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
        student: student._id,
        term: term._id,
        requestedBy: student.assignedAdvisor,
        items: [{ course: course._id, creditHours: 1, isRepeat: attempted.has(idOf(course)) }],
        eligibility: {
          standardAllowance: allowance,
          hoursBefore,
          hoursAfter: hoursBefore + 1,
          graduatingWithinYear: student.currentSemester >= 9,
          probation: false,
        },
        decision: EXTRA_HOURS_DECISION.PENDING,
        ...decided,
        history: [
          step(EXTRA_HOURS_DECISION.PENDING, student.assignedAdvisor, example.when),
          ...(decided
            ? [step(example.decision, coordinator, example.decidedAt, example.note)]
            : []),
        ],
        ...stamped(example.when),
      },
    ])
  }
}

// Reqs 103-115. Built from 7amo's graduation demo student, Karim Ramzy (99-9103): the same
// curriculum, the same two courses left to place and the same failed course with no
// repeat offering. Submitted and accepted plans are checked with the app's own final
// validation, so the seed fails loudly if they would not be valid.
async function seedGraduation(base, advisors, passwordHash) {
  const { coordinator } = base.users
  const demo = await User.findOne({ studentId: '99-9103' })
  const demoPlan = await GraduationPlan.findOne({ student: demo._id }).lean()
  const demoExam = await ExitExamRequest.findOne({ student: demo._id }).lean()
  if (!demoPlan || !demoExam) throw new Error('Eval demo needs the graduation demo student')
  const failedCourse = base.courses[
    Object.keys(base.courses).find((code) => base.courses[code]._id.equals(demoExam.course))
  ] ?? { _id: demoExam.course, creditHours: 0 }

  const createGraduate = async (fullName, studentId, advisor, { passedFailed }) => {
    const student = await User.create({
      fullName,
      email: emailOf(fullName),
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      studentId,
      major: demo.major,
      currentSemester: demo.currentSemester,
      gpa: 2.4,
      assignedAdvisor: advisor._id,
      completedHours: demo.completedHours + (passedFailed ? failedCourse.creditHours : 0),
    })
    await cloneRecords(demo, student, (record) =>
      passedFailed && idOf(record.course) === idOf(demoExam.course)
        ? { ...record, status: COURSE_RECORD_STATUS.PASSED, grade: 2.3 }
        : record,
    )
    return student
  }
  const { rania, omarKhaled, salmaYoussef, hanySamir } = advisors
  const mona = await createGraduate('Mona Saeed', '99-9104', omarKhaled, { passedFailed: true })
  const tamer = await createGraduate('Tamer Fouad', '99-9105', salmaYoussef, {
    passedFailed: true,
  })
  const rana = await createGraduate('Rana Khalil', '99-9106', hanySamir, { passedFailed: false })
  const youssef = await createGraduate('Youssef Magdy', '99-9107', rania, { passedFailed: false })

  const exam = (student, when, reason, decision) => ({
    student: student._id,
    requestedBy: student.assignedAdvisor,
    course: demoExam.course,
    terms: demoExam.terms,
    reason,
    status: decision?.status ?? REQUEST_DECISION.PENDING,
    ...(decision && {
      decidedBy: coordinator._id,
      decidedAt: date(decision.when),
      responseNote: decision.note,
    }),
    history: [
      step(REQUEST_DECISION.PENDING, student.assignedAdvisor, when),
      ...(decision ? [step(decision.status, coordinator, decision.when, decision.note)] : []),
    ],
    ...stamped(when),
  })
  const noRepeat =
    'The remaining failed course has no published repeat offering in the next three planning terms.'
  const [ranaExam] = await saveWithDates(ExitExamRequest, [
    exam(rana, '2026-10-20T10:00:00', noRepeat, {
      status: REQUEST_DECISION.APPROVED,
      when: '2026-10-22T12:00:00',
      note: 'Approved: no repeat offering is planned before graduation.',
    }),
    exam(youssef, '2026-10-15T09:00:00', 'He would like to graduate sooner.', {
      status: REQUEST_DECISION.REJECTED,
      when: '2026-10-17T11:00:00',
      note: 'The reason must say why the course cannot be repeated in the next three terms.',
    }),
    exam(youssef, '2026-10-25T09:30:00', noRepeat),
  ])

  const plan = (student, fields) => ({
    student: student._id,
    createdBy: student.assignedAdvisor,
    title: 'Graduation plan',
    terms: demoPlan.terms,
    placements: demoPlan.placements,
    ...fields,
  })
  const submitted = (student, when) =>
    step(
      GRADUATION_PLAN_STATUS.SUBMITTED,
      student.assignedAdvisor,
      when,
      'Submitted for Coordinator review',
    )
  const accepted = (when, note) => ({
    status: GRADUATION_PLAN_STATUS.ACCEPTED,
    acceptedAt: date(when),
    decidedBy: coordinator._id,
    decidedAt: date(when),
    responseNote: note,
  })
  const plans = await saveWithDates(GraduationPlan, [
    plan(mona, {
      status: GRADUATION_PLAN_STATUS.SUBMITTED,
      submittedAt: date('2026-11-02T10:00:00'),
      notes: 'Both remaining courses fit the next two terms.',
      history: [submitted(mona, '2026-11-02T10:00:00')],
      ...stamped('2026-10-30T15:00:00'),
    }),
    plan(tamer, {
      submittedAt: date('2026-10-28T10:00:00'),
      notes: 'Both remaining courses fit the next two terms.',
      ...accepted('2026-10-30T12:00:00', 'All remaining courses fit the planning terms.'),
      history: [
        submitted(tamer, '2026-10-28T10:00:00'),
        step(
          GRADUATION_PLAN_STATUS.ACCEPTED,
          coordinator,
          '2026-10-30T12:00:00',
          'All remaining courses fit the planning terms.',
        ),
      ],
      ...stamped('2026-10-26T09:00:00'),
    }),
    plan(rana, {
      exitExamRequest: ranaExam._id,
      submittedAt: date('2026-10-24T10:00:00'),
      notes: 'The failed course is replaced by the approved exit exam.',
      ...accepted('2026-10-27T13:00:00', 'Accepted with the approved exit exam.'),
      history: [
        submitted(rana, '2026-10-24T10:00:00'),
        step(
          GRADUATION_PLAN_STATUS.ACCEPTED,
          coordinator,
          '2026-10-27T13:00:00',
          'Accepted with the approved exit exam.',
        ),
      ],
      ...stamped('2026-10-23T09:00:00'),
    }),
  ])
  for (const saved of plans) await validateFinalPlan(saved)
}
