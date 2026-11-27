import { PUBLICATION_STATUS, meetingsClash } from '../constants/index.js'

// Explicit allowlists prevent enrollment, publication and history data leaking
// from the previous term. Mongoose creates fresh IDs and timestamps on save.
export function copiedOffering(source, targetTerm) {
  return {
    course: source.course,
    term: targetTerm,
    instructors: [...source.instructors],
    eligibleGroups: source.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
    publicationStatus: PUBLICATION_STATUS.DRAFT,
    copiedFrom: source._id,
  }
}

export function copiedGroup(source, offering, term) {
  return {
    offering,
    term,
    slotType: source.slotType,
    groupNumber: source.groupNumber,
    ...(source.lectureGroup != null ? { lectureGroup: source.lectureGroup } : {}),
    maxCapacity: source.maxCapacity,
    assignedCount: 0,
    meetings: source.meetings.map(({ day, startTime, endTime, room, frequency, weeks }) => ({
      day,
      startTime,
      endTime,
      room,
      frequency,
      ...(weeks != null ? { weeks } : {}),
    })),
  }
}

const normalized = (value) => String(value).trim().toLowerCase()

// Instructors belong to offerings, not individual groups. These warnings are
// potential conflicts between distinct offerings, not claimed staff assignments.
export function offeringConflicts(offerings, groups, publishingId = null) {
  // Warnings include drafts. Publication reserves rooms/instructors only against
  // published offerings, while still checking collisions within this offering.
  const relevant =
    publishingId == null
      ? offerings
      : offerings.filter(
          (offering) =>
            String(offering._id) === String(publishingId) ||
            offering.publicationStatus === PUBLICATION_STATUS.PUBLISHED,
        )
  const byId = new Map(relevant.map((offering) => [String(offering._id), offering]))
  const conflicts = []
  for (let i = 0; i < groups.length; i += 1) {
    const first = groups[i]
    const a = byId.get(String(first.offering))
    if (!a) continue
    for (let j = i + 1; j < groups.length; j += 1) {
      const second = groups[j]
      const b = byId.get(String(second.offering))
      if (!b) continue
      const instructors =
        String(a._id) === String(b._id)
          ? []
          : a.instructors.filter((name) =>
              b.instructors.some((other) => normalized(name) === normalized(other)),
            )
      for (const meeting of first.meetings ?? []) {
        for (const other of second.meetings ?? []) {
          if (!meetingsClash(meeting, other)) continue
          const common = {
            offeringIds: [String(a._id), String(b._id)],
            groupIds: [String(first._id), String(second._id)],
            day: meeting.day,
            startTime: meeting.startTime,
            endTime: meeting.endTime,
            groups: [
              [a, first, meeting],
              [b, second, other],
            ].map(([offering, group, time]) => ({
              offeringId: String(offering._id),
              groupId: String(group._id),
              courseCode: offering.course?.code ?? 'Missing course',
              courseName: offering.course?.name ?? '',
              slotType: group.slotType,
              groupNumber: group.groupNumber,
              term: offering.term?.academicYear
                ? {
                    academicYear: offering.term.academicYear,
                    season: offering.term.season,
                  }
                : null,
              meeting: {
                day: time.day,
                startTime: time.startTime,
                endTime: time.endTime,
                room: time.room,
                frequency: time.frequency,
                weeks: time.weeks,
              },
            })),
          }
          if (normalized(meeting.room) === normalized(other.room)) {
            conflicts.push({
              ...common,
              type: 'room',
              room: meeting.room,
              message: `Room ${meeting.room} has overlapping meetings`,
            })
          }
          if (instructors.length) {
            conflicts.push({
              ...common,
              type: 'instructor',
              instructors,
              message: `Potential instructor conflict: ${instructors.join(', ')}`,
            })
          }
        }
      }
    }
  }
  return conflicts
}
