# Requirement 58: submitted scheduling preferences

Advisors and Coordinators can open `/students/:id` and select **Preferences** for
an advising student. The view is read-only, has refresh/retry controls, and shows
all saved days, time ranges (including optional days), groups, the student note,
the submitted priority order, and the last update date, time and timezone.

## Data and access

`GET /api/students/:id/preferences` returns `{ success, data: { term, preference } }`.
It uses the existing `Preference` model from requirement 57. One document is stored
per student and term and updated in place: this view always reads that document
without inventing a priority order or falling back to an earlier term. The default
term is `Term.findCurrent()`, matching requirement 57 and the schedule view. An
optional `?term=<Mongo _id>` selects the draft's term for future integration.

Only active Advisor/Coordinator sessions may read this endpoint, including an
advising student assigned to another advisor (the existing workspace convention).
Malformed IDs return 400; nonexistent/non-advising students or missing terms
return 404. An absent submission returns 200 with `preference: null`. A submitted
document with empty fields still shows its timestamp. No schedule or academic
record is required to read preferences. There is no staff write endpoint.

Preferences remain optional guidance. Academic and scheduling rules take
precedence; requirement 58 does not change any schedule validation.

## Remaining draft integration

Draft creation (requirement 62) and editing are not implemented in this repository.
The current Schedule tab is read-only. When a draft editor is added, render
`SchedulingPreferences` from `client/src/pages/student-workspace/SchedulingPreferences.jsx`
alongside its form with `studentId` and the draft's `termId`. Keep that view visible
while editing, refresh it when needed, and never require a preference document to
create/save the schedule. The component remounts when either ID changes and cancels
obsolete requests. No draft feature was added as part of this requirement.

## Verification

- `node --test server/controllers/student-workspace.test.js`: real HTTP app/auth
  middleware, with the Mongoose query boundary stubbed (no live database). Includes
  populated data, priority preservation, timestamps, later updates, requirement 57
  read parity, term scoping, null/empty submissions, role/session checks, model
  validation and the existing requirement 61 regression checks.
- `npm run lint` and `npm run build -w client`.
- Browser checks using the real client and HTTP app with an isolated in-memory
  query fixture: all fields/multiple ranges, numbered priority order, timestamp
  with timezone, refresh, loading skeletons, error/retry, no submission, the
  requirement 61 tab, and Administrator tab restrictions. The fixture validated
  Mohy's seed example through the existing Mongoose model. No live database was
  connected or reset for these checks.
- Import `docs/postman/mohy-requirement-58.postman_collection.json`, set its student
  IDs, and run with Postman cookies enabled against an already seeded development
  database. The collection reads data and changes login sessions only.
- If `acl_mohy` was seeded before the requirement 58 example was added, run
  `node server/seed/modules/mohy.js` from the repo root before running the collection.
  This development-only command adds Yasmin's missing current-term submission
  without resetting the database or overwriting any existing submission. Set
  `emptyStudentId` to Karim's ID, distinct from Yasmin's `populatedStudentId`.
- Mohy's seed module adds a complete example for Yasmin Tarek (`58-11562`) without
  overwriting an existing submission. Karim Mostafa (`58-13390`) remains an empty
  example with the standard base seed. The seed command resets the database; it
  is not necessary to run it to use this feature.
