# Course offerings — Layal

## Requirement 24: duplicate offerings

On `/course-offerings`, choose the target term and select **Duplicate offerings**.
The shared form sheet selects the source academic year/season and an existing
target term. The source must start earlier than the target. All source offerings,
published or draft, are copied; existing target courses are skipped without writes.
Results list copied drafts, skipped offerings and room/potential instructor conflicts.
Offering details recalculate conflicts from the target term; publication rejects
room or potential instructor conflicts with published offerings, as well as room
collisions within the candidate offering. Conflicts against other drafts remain
warnings, so the first conflicting draft can be published. Publishing reserves
its rooms/instructors against later publications under the existing term lock. Instructors are offering-level
names, so warnings do not claim individual group assignments.

`POST /api/course-offerings/duplicate` accepts only `{sourceTerm, targetTerm}` and
requires an Administrator. It returns `{sourceTerm, targetTerm, copied, skipped,
conflicts}` inside the standard response. A transaction locks both terms and saves
new offering/group IDs with an explicit field allowlist. Counts start at zero;
remaining capacity is the existing model virtual. No student, schedule, request,
publication date or history data is copied. `copiedFrom` records the source offering.
An empty source returns an empty summary. Invalid source data aborts the whole
transaction; legacy groups need migration before copying. Incomplete drafts may
be copied but still need the existing completeness checks before publication.

**Question for Goda:** confirm cross-season duplication, including catalogue season
restrictions. The current implementation permits cross-season copying as agreed
with Layal; it does not alter normal creation's catalogue-season restriction.

Run `node --test server/services/offerings-duplication.test.js
server/services/offerings.validation.test.js` (on one line), `npm run lint` and
`npm run build -w client`. The service test stubs database boundaries; it does not
establish live transaction/concurrency behavior.

Import `docs/postman/layal-requirement-24.postman_collection.json`, log in as an
administrator, and set existing `sourceTerm` and `targetTerm` IDs in your personal
database. This creates drafts, preserves them for review and never resets the DB.
Use a source with published/draft offerings, several groups, odd/even meetings,
assigned counts and an existing target course. Verify copied values and unchanged
source/target records; check room and instructor conflicts against existing and
copied offerings, repeat-copy skips, denied roles and rollback/concurrent runs.
Browser checks should include loading/errors, empty source, all-skipped results,
changing years/seasons, target switching, repeated clicks and mobile scrolling.

### Verification on November 10, 2026

- Live HTTP checks against the current Express app and `acl_layal`: active
  Administrator access; denied non-administrator roles and missing, invalid,
  expired and inactive sessions.
- Isolated published/draft source offerings copied into isolated target terms;
  source and existing target offerings stayed unchanged. Copies were drafts with
  zero assigned counts and full remaining capacity. Named room/instructor flags
  were returned and conflicting publication was rejected. Repeat copying skipped
  all existing offerings.
- Real MongoDB transaction rollback after an invalid second source group left no
  partial target offerings or groups. Two concurrent HTTP duplication requests
  created exactly one set of three offerings/groups; the other request skipped
  them without duplicates or orphan groups.
- Postman collection via Newman: **4 requests, 4 test assertions, zero failures**.
- Every isolated QA term, course, offering, group and inactive user was removed;
  cleanup counts were verified. Existing user offerings were not used as fixtures.
- Focused automated tests, full lint and frontend production build passed. The
  build retains its bundle-size warning. Layal performed the manual UI checks;
  no independent automated browser run was performed.

Requirements 22, 23, 25–27. Administrator-only APIs at `/api/course-offerings`.

The creation form nests tutorials and matching labs inside their lecture group. Adding a tutorial also adds its lab when the course requires labs. New tutorial/lab numbers continue across the offering; changing a lecture number keeps its children linked, and changing a tutorial number updates its paired lab. Removing an unsaved lecture requires confirmation and removes its nested groups. Capacities remain independent; course hours suggest meeting rows, not limits on how many groups an administrator may create. Courses without lectures retain the batch lecture-group field.

- `GET /?term=<id>` lists offerings; `GET /:id` includes all groups and calculated remaining capacity.
- `POST /` takes `{course, term, instructors, groups}`. Each group takes `{slotType, groupNumber, lectureGroup, maxCapacity, meetings}`. Each meeting takes `{day, startTime, endTime, room, frequency, weeks}`. Eligibility is derived from fixed CSEN/DMET curriculum placements; new offerings are drafts. Each required type needs a group.
- `PATCH /:id` updates `{instructors}`. Course and term remain fixed; eligibility is not user-editable.
- `POST /:id/groups`, `PATCH /:id/groups/:groupId` create/update groups. Meeting counts are prefilled with `suggestedMeetingCount` and remain editable. Frequencies are administrator-selected, with odd/even weeks required for every-other-week meetings. Fixed daily times, unique group numbers and room bookings are enforced across the term. Room names are trimmed and compared without case sensitivity.
- `DELETE /:id/groups/:groupId`, `DELETE /:id` reject assigned students, student schedule references, and template references. An offering delete removes its groups together. A published offering must retain every required group type.
- `PATCH /:id/publication` accepts `{publicationStatus}`. Publishing checks group completeness, internal room collisions and conflicts with published offerings. Unpublishing rejects any student schedule reference.

A group's meetings are compared against all other groups in the student schedules and templates using it. Clashes use shared `meetingsClash`: odd and even weeks can share a time and room. Used group types, numbers and lecture links cannot change. Tutorials and labs require a lecture-group number (a batch number for courses without lectures); matching tutorial/lab numbers share that lecture group. Lecture edits revalidate child groups and lecture deletion is blocked while children remain. Default capacities are 250 for lectures and 25 for tutorials/labs, independently editable. Counts are system-controlled. Legacy single-meeting slots can be displayed, but require migration or completed meetings before publishing.

Mutations use MongoDB transactions (replica set/Atlas required). Room-changing operations increment the term document's version within the transaction to serialize allocations made through these endpoints. This does not change its dates. Concurrent operations in other modules that create references must coordinate their own validation/writes; read-only reference checks alone are not a cross-module lock.

## Checks

Run pure validation/model checks with:

```sh
node --test server/services/offerings.validation.test.js
npm run lint
npm run build -w client
```

Import `docs/postman/layal-offerings.postman_collection.json` and run it in order on your development database. It creates, edits, publishes, and deletes its own test offering. It does not seed/reset the database. On failure it stops: use the recorded `testOfferingId` to inspect any remaining test record. It must not be used against the evaluation database without authorization.

Additional integrated checks before PR review:

1. Use an existing assigned group: try capacity below its assigned count and changing its type/number. Expect rejection and unchanged data.
2. Try deleting a template-referenced group with zero assigned students. Expect a message naming the template.
3. Move a group's second meeting to overlap another course in a referencing template/student schedule, using a free room. Expect rejection.
4. Try room collisions both within one create request and against another offering. Expect rejection with no partial offering saved.
5. Try unpublishing an offering referenced by a student schedule. Expect rejection.
6. Verify create/edit/reload, course search, term switching, empty states, mobile form scrolling, and every meeting/frequency in details.
7. Verify concurrent room allocations and capacity changes against actual MongoDB transactions; isolated in-memory API tests do not establish database concurrency behavior.

`server/seed/modules/layal.js` adds a complete unassigned MATH 103 draft with multiple meetings when the full seed command is explicitly run. Base seed already supplies published offerings used by schedules. Existing personal databases are not automatically seeded or migrated. Courses with no fixed curriculum semester need a team decision before they can use this normal-student offering flow.

### Publication policy update — November 12, 2026

Per TA clarification, conflicting drafts can be reviewed before deciding which
offering to publish first. Drafts do not block publication of another offering.
Once one is published, conflicting drafts must be edited before they can publish.
Warnings continue to include all drafts and published offerings. Creation/editing
room checks retain their existing behavior. Regression tests cover both draft
publication orders, blocking after publication, unpublishing eligibility, internal
room collisions and service use of the term lock. These tests stub database
boundaries; this update has not been reverified against live MongoDB concurrency.
