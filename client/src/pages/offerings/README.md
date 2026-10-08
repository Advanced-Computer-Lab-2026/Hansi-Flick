# Course offerings — Layal

Requirements 22, 23, 25–27. Administrator-only APIs at `/api/course-offerings`.

The creation form nests tutorials and matching labs inside their lecture group. Adding a tutorial also adds its lab when the course requires labs. New tutorial/lab numbers continue across the offering; changing a lecture number keeps its children linked, and changing a tutorial number updates its paired lab. Removing an unsaved lecture requires confirmation and removes its nested groups. Capacities remain independent; course hours suggest meeting rows, not limits on how many groups an administrator may create. Courses without lectures retain the batch lecture-group field.

- `GET /?term=<id>` lists offerings; `GET /:id` includes all groups and calculated remaining capacity.
- `POST /` takes `{course, term, instructors, groups}`. Each group takes `{slotType, groupNumber, lectureGroup, maxCapacity, meetings}`. Each meeting takes `{day, startTime, endTime, room, frequency, weeks}`. Eligibility is derived from fixed CSEN/DMET curriculum placements; new offerings are drafts. Each required type needs a group.
- `PATCH /:id` updates `{instructors}`. Course and term remain fixed; eligibility is not user-editable.
- `POST /:id/groups`, `PATCH /:id/groups/:groupId` create/update groups. Meeting counts are prefilled with `suggestedMeetingCount` and remain editable. Frequencies are administrator-selected, with odd/even weeks required for every-other-week meetings. Fixed daily times, unique group numbers and room bookings are enforced across the term. Room names are trimmed and compared without case sensitivity.
- `DELETE /:id/groups/:groupId`, `DELETE /:id` reject assigned students, student schedule references, and template references. An offering delete removes its groups together. A published offering must retain every required group type.
- `PATCH /:id/publication` accepts `{publicationStatus}`. Publishing checks group completeness and room bookings. Unpublishing rejects any student schedule reference.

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
