import { z } from 'zod'
import { COURSE_TYPES, MAJORS, PUBLICATION_STATUS, SLOT_TYPE_LABELS, SLOT_TYPES } from '@/constants'
import { describeMeeting, entryCalendarItems } from '@/pages/schedules/schedule-helpers'

// Shared by the templates page, its form sheet and its dialogs (reqs 28-30).

export const TEMPLATE_MAJORS = [MAJORS.CSEN, MAJORS.DMET]
export const SEMESTERS = Array.from({ length: 10 }, (_, i) => String(i + 1))
export const SLOT_TYPE_ORDER = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]
export const NOT_CHOSEN = 'none'

// "Group 1 · Saturday 10:00–11:30, H12 + Tuesday 11:45–13:15, H12 (every other week, odd weeks)"
// A group can meet more than once; choosing it means attending every meeting.
export const describeSlot = (slot) =>
  `Group ${slot.groupNumber} · ${slot.meetings.map(describeMeeting).join(' + ')}`

// Core courses follow the study group (reqs 28-30, as at the GUC): group N takes
// tutorial and lab N plus the lecture group they belong to. Electives mix
// students from different groups, so the coordinator picks their groups.
export const followsStudyGroup = (offering) => offering.course.courseType !== COURSE_TYPES.ELECTIVE

// The lecture group study group N belongs to, from its tutorial or lab groups in
// any of the batch's core courses (null when no course has group N yet).
export const lectureGroupOf = (offerings, studyGroup) =>
  offerings
    .filter(followsStudyGroup)
    .flatMap((offering) => offering.slots)
    .find((slot) => slot.slotType !== SLOT_TYPES.LECTURE && slot.groupNumber === studyGroup)
    ?.lectureGroup ?? null

// The groups study group N takes in one core course: { lecture, tutorial, lab }
// as slots, or null where the course has none for this group.
export function studyGroupSlots(offering, studyGroup, lectureGroup) {
  const find = (type, number) =>
    offering.slots.find((slot) => slot.slotType === type && slot.groupNumber === number) ?? null
  return {
    [SLOT_TYPES.LECTURE]: lectureGroup == null ? null : find(SLOT_TYPES.LECTURE, lectureGroup),
    [SLOT_TYPES.TUTORIAL]: find(SLOT_TYPES.TUTORIAL, studyGroup),
    [SLOT_TYPES.LAB]: find(SLOT_TYPES.LAB, studyGroup),
  }
}

export const EMPTY_TEMPLATE = {
  term: '',
  major: '',
  semester: '',
  studyGroup: '',
  status: PUBLICATION_STATUS.DRAFT,
  courses: {},
  // The offerings shown in the picker, set by the form when they load.
  availableOfferings: [],
}

// A saved template (with populated slots) as form values, for editing (req 29).
export function templateToFormValues(template) {
  const courses = {}
  for (const entry of template.entries) {
    const picks = { included: true }
    for (const type of SLOT_TYPE_ORDER) {
      picks[type] = entry.slots.find((slot) => slot.slotType === type)?._id ?? NOT_CHOSEN
    }
    courses[entry.offering] = picks
  }
  return {
    term: template.term._id,
    major: template.major,
    semester: String(template.semester),
    studyGroup: String(template.studyGroup),
    status: template.status,
    courses,
    availableOfferings: [],
  }
}

// "CSEN semester 7 · group 2"
export const templateTitle = (template) =>
  `${template.major} semester ${template.semester} · group ${template.studyGroup}`

// The template's meetings in the shape WeekCalendar expects (one item per meeting).
export const templateCalendarSlots = (template) =>
  template.entries.flatMap((entry) => entryCalendarItems(entry.course, entry.slots))

// The chosen courses as { offering, course, slots } using the loaded offerings.
export function chosenCourses(courses = {}, offerings = []) {
  return offerings
    .filter((offering) => courses[offering._id]?.included)
    .map((offering) => {
      const picks = courses[offering._id]
      const slots = SLOT_TYPE_ORDER.map((type) => picks[type])
        .filter((id) => id && id !== NOT_CHOSEN)
        .map((id) => offering.slots.find((slot) => slot._id === id))
        .filter(Boolean)
      return { offering, course: offering.course, slots }
    })
}

// Client-side checks mirror the server's, so most mistakes show before saving.
// The courses are checked against the offerings the form loaded (availableOfferings).
export function buildTemplateSchema() {
  return z
    .object({
      term: z.string().min(1, 'Choose a term'),
      major: z.enum(TEMPLATE_MAJORS, { message: 'Choose a major' }),
      semester: z.coerce.number().int().min(1, 'Choose a semester').max(10),
      studyGroup: z.coerce
        .number({ message: 'Enter a group number' })
        .int('Use a whole number')
        .min(1, 'Enter a group number of 1 or more'),
      status: z.enum(Object.values(PUBLICATION_STATUS)),
      availableOfferings: z.array(z.any()),
      courses: z.record(
        z.string(),
        z.object({
          included: z.boolean().optional(),
          lecture: z.string().optional(),
          tutorial: z.string().optional(),
          lab: z.string().optional(),
        }),
      ),
    })
    .superRefine((values, ctx) => {
      if (values.status !== PUBLICATION_STATUS.PUBLISHED) return
      const chosen = chosenCourses(values.courses, values.availableOfferings)
      if (chosen.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['courses'],
          message: 'Add at least one course before publishing',
        })
        return
      }
      for (const { offering, course, slots } of chosen) {
        const missing = offering.requiredSlotTypes.filter(
          (type) => !slots.some((slot) => slot.slotType === type),
        )
        if (missing.length) {
          const names = missing.map((type) => SLOT_TYPE_LABELS[type].toLowerCase()).join(' and ')
          ctx.addIssue({
            code: 'custom',
            path: ['courses'],
            message: `${course.code} needs a ${names} group before the template can be published`,
          })
          return
        }
      }
    })
}

// The request body the server expects.
export const toTemplatePayload = (values) => ({
  term: values.term,
  major: values.major,
  semester: Number(values.semester),
  studyGroup: Number(values.studyGroup),
  status: values.status,
  entries: chosenCourses(values.courses, values.availableOfferings).map(({ offering, slots }) => ({
    offering: offering._id,
    slots: slots.map((slot) => slot._id),
  })),
})
