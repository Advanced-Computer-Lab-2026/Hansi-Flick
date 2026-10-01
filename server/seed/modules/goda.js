import { MAJORS, PUBLICATION_STATUS, SLOT_TYPES } from '../../constants/index.js'
import { ScheduleTemplate } from '../../models/index.js'

// Owner: Goda. Extra seed data for schedule templates and schedules (reqs 28–34, 49).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
//
// Base already seeds the Winter 2026 semester 7 templates. This adds a published
// Spring 2026 template, so the templates page has a second term to switch to.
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
}
