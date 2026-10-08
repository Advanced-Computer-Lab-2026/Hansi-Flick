// Owner: Adham. Extra seed data for advisor management and assignment (reqs 11–14).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Keep one existing advisor out of the advising system so the coordinator can
// demonstrate adding an advisor back by email without creating duplicate staff
// accounts. Their account stays active: removed advisors can still log in (req 12).
export default async function seed(base) {
  const advisor = base.users.advisors.at(-1)
  if (!advisor) throw new Error('Advisor management seed requires an existing advisor')
  advisor.inAdvisingSystem = false
  await advisor.save()
}
