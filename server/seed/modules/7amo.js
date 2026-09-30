import Course from '../../models/course.model.js'
import { COURSE_TYPES, MAJORS, SEASONS } from '../../constants/index.js'

// Standalone demo courses let reviewers exercise edit/delete without touching
// the curriculum courses referenced by base offerings and student histories.
export default async function seed() {
  const examples = [
    {
      code: 'DEMO 101',
      name: 'Catalogue demonstration',
      courseType: COURSE_TYPES.CORE,
      semester: 1,
    },
    {
      code: 'DEMO 201',
      name: 'Catalogue elective demonstration',
      courseType: COURSE_TYPES.ELECTIVE,
      semester: null,
    },
  ]
  for (const example of examples) {
    if (await Course.exists({ code: example.code })) continue
    const course = new Course({
      code: example.code,
      name: example.name,
      courseType: example.courseType,
      creditHours: 3,
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 0,
      curriculum: [
        { major: MAJORS.CSEN, semester: example.semester },
        { major: MAJORS.DMET, semester: example.semester },
      ],
      offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
      prerequisites: [],
    })
    await course.save()
  }
}
