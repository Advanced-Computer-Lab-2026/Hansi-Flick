// Owner: 7amo. Extra seed data for the catalogue (reqs 18-21, 128).
//
// Base already seeds the full MET/DMET curriculum and 10 electives. Courses that
// nothing references can be edited and deleted in a demo, for example the
// electives CSEN 912-916 and DMET 911-914 (no offering, record or prerequisite
// uses them). The old DEMO 101/201 courses were removed: they showed up as
// remaining courses for students and in the evaluation database.
import seedGraduationPlans from './graduation-plans.js'

export default async function seed(base) {
  await seedGraduationPlans(base)
}
