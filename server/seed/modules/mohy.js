import seedAcademicHistory from './mohy-academic-history.js'

// Owner: Mohy. Extra seed data for requirement 54.
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
export default async function seed(base) {
  await seedAcademicHistory(base)
}
