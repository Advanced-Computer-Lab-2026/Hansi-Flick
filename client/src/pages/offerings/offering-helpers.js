import { z } from 'zod'
import {
  COURSE_TYPES,
  DAYS,
  DEFAULT_ELECTIVE_GROUPS,
  MAJORS,
  MEETING_FREQUENCIES,
  SLOT_TYPES,
  suggestedMeetingCount,
  MEETING_WEEKS,
  SEASON_LABELS,
} from '@/constants'

export const HOURS_FIELD = {
  [SLOT_TYPES.LECTURE]: 'lectureHours',
  [SLOT_TYPES.TUTORIAL]: 'tutorialHours',
  [SLOT_TYPES.LAB]: 'labHours',
}
export const termLabel = (term) => `${SEASON_LABELS[term.season]} ${term.academicYear}`
export const eligibleLabel = (groups) =>
  groups.map((g) => `${g.major} · Semester ${g.semester}`).join(', ')
export const isElective = (course) => course?.courseType === COURSE_TYPES.ELECTIVE
// Eligible groups as form values ("CSEN:9") and back.
export const groupKeys = (groups) => groups.map((g) => `${g.major}:${g.semester}`)
export const DEFAULT_ELECTIVE_KEYS = groupKeys(DEFAULT_ELECTIVE_GROUPS)
export const keysToGroups = (keys) =>
  keys.map((key) => {
    const [major, semester] = key.split(':')
    return { major, semester: Number(semester) }
  })
export const eligibleGroupsSchema = z.array(z.string()).min(1, 'Choose at least one semester')
// Electives are offered to the groups the administrator picks; core courses need
// fixed catalogue placements.
export const courseReady = (course) =>
  isElective(course) ||
  (course.curriculum?.length > 0 &&
    course.curriculum.every(
      (p) =>
        [MAJORS.CSEN, MAJORS.DMET].includes(p.major) &&
        Number.isInteger(p.semester) &&
        p.semester >= 1 &&
        p.semester <= 10,
    ))
export const groupTypes = (course) =>
  Object.entries(HOURS_FIELD)
    .filter(([, field]) => course?.[field] > 0)
    .map(([type]) => type)
export const blankMeeting = () => ({
  day: '',
  startTime: '',
  endTime: '',
  room: '',
  frequency: MEETING_FREQUENCIES.WEEKLY,
})
export function blankGroup(course, slotType, groupNumber = 1) {
  return {
    slotType,
    groupNumber,
    lectureGroup: '',
    maxCapacity: slotType === SLOT_TYPES.LECTURE ? 250 : 25,
    meetings: Array.from(
      { length: Math.max(1, suggestedMeetingCount(course[HOURS_FIELD[slotType]])) },
      blankMeeting,
    ),
  }
}
const positive = z
  .union([z.number(), z.string().trim().min(1, 'Enter a number')])
  .pipe(z.coerce.number().int('Use a whole number').min(1, 'Must be at least 1'))
export const groupSchema = z
  .object({
    lectureGroup: z.union([z.literal(''), positive]).optional(),
    slotType: z.enum(Object.values(SLOT_TYPES)),
    groupNumber: positive,
    maxCapacity: positive,
    meetings: z
      .array(
        z.object({
          day: z.enum(Object.values(DAYS), { message: 'Choose a day' }),
          startTime: z.string().min(1, 'Choose a time slot'),
          endTime: z.string().min(1, 'Choose a time slot'),
          room: z.string().trim().min(1, 'Enter a room'),
          frequency: z.enum(Object.values(MEETING_FREQUENCIES)),
          weeks: z.enum(Object.values(MEETING_WEEKS)).optional(),
        }),
      )
      .min(1, 'Add at least one meeting'),
  })
  .superRefine((group, ctx) => {
    if (group.slotType !== SLOT_TYPES.LECTURE && !group.lectureGroup)
      ctx.addIssue({ code: 'custom', path: ['lectureGroup'], message: 'Choose a lecture group' })
    group.meetings.forEach((meeting, index) => {
      if (meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY && !meeting.weeks)
        ctx.addIssue({
          code: 'custom',
          path: ['meetings', index, 'weeks'],
          message: 'Choose odd or even weeks',
        })
    })
  })
  .transform(({ lectureGroup, ...group }) => ({
    ...group,
    ...(group.slotType !== SLOT_TYPES.LECTURE ? { lectureGroup } : {}),
    meetings: group.meetings.map(({ weeks, ...meeting }) => ({
      ...meeting,
      ...(meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY ? { weeks } : {}),
    })),
  }))
export const instructorsSchema = z
  .array(z.string().trim().min(1, 'Enter an instructor name'))
  .min(1, 'Add an instructor')
export const offeringSchema = z.object({
  course: z.string().min(1, 'Choose a course'),
  instructors: instructorsSchema,
  eligibleGroups: z.array(z.string()),
  groups: z.array(groupSchema).min(1, 'Add at least one group'),
})
export function groupDefaults(group) {
  return {
    lectureGroup: group.lectureGroup ?? '',
    slotType: group.slotType,
    groupNumber: group.groupNumber,
    maxCapacity: group.maxCapacity,
    meetings: group.meetings.map(({ day, startTime, endTime, room, frequency, weeks }) => ({
      day,
      startTime,
      endTime,
      room,
      frequency,
      ...(weeks ? { weeks } : {}),
    })),
  }
}
