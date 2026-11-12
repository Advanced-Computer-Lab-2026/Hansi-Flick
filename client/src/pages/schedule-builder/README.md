# Schedule builder — Layal (71–74 groundwork)

This is an independent editing preview, not completion of requirements 71–74.
No real schedule can be modified until the policy integrations are connected.

## Try the practice draft

Run the app, sign in as an Advisor or Coordinator and open
`/students/practice/schedule-builder` in development. This route uses synthetic
courses and saves optional selections in browser localStorage, separately for
each signed-in staff user. It never sends practice selections to a server or
reserves seats. Production does not enable practice mode.

1. Open Available courses, add optional courses and check the totals.
2. Remove an optional course and confirm. Mandatory removal is unavailable.
3. Save draft, refresh the page and verify the same selections return with no
   assigned slots. The page stays Draft throughout.
4. Make changes, discard them, and check they return to the loaded selection.
5. Leave with unsaved changes; check both cancel and leave. Browser refresh/close
   uses the browser's unsaved-change prompt.
6. Add enough courses to exhaust the allowance; additions that exceed remaining
   hours explain why they are unavailable. The synthetic 12-hour course exercises
   this boundary and is not a real curriculum rule.
7. Open another tab, save there and try saving an older draft. The revision check
   detects an already changed saved copy. This browser-only check is best effort,
   not an atomic cross-tab concurrency guarantee.
8. Reset practice draft after confirmation to clear saved and unsaved practice
   selections. Disabled/corrupt browser storage reports an error, not a saved state.

## Real student reads and future integrations

`/students/:id/schedule-builder?term=<id>` reads the existing student/term draft.
Only Advisors and Coordinators may open it. The API is:

- `GET /api/schedule-builder/students/:studentId?term=<id>`: read-only draft;
  returns an explicit integration block. Unavailable allowance/extra values are
  null, not fabricated totals. Missing schedules have an explicit empty state.
- `PUT /api/schedule-builder/students/:studentId/draft`: always 503 for authorized
  staff until policy/persistence integration. Unauthorized users remain rejected.

`planOptionalCourses` is a pure proposed adapter boundary, not a persistence API.
Its eligible offerings must already have been validated by Req 70 for the student,
term, publication status, prerequisites and progression. It preserves mandatory
and retained entries, rejects duplicate courses and blocks slot/payment-linked
removal until coordinated integration. `creditSummary` accepts an authoritative
allowance and activated extra hours; it does not calculate either entitlement.

Before real saves: integrate Mohy's 59/62/63/69/70, agree access/deadline policies,
integrate Goda's transactional slot release and Galaby/Adham's activated extra
hours, then implement transactional persistence with a stale-write guard. See
`docs/layal-schedule-builder-plan.md`. Real fixtures must then go through Layal's
seed module and live MongoDB tests; the current browser fixtures require no seed.

## Checks and shared wiring

Run `node --test server/services/schedule-builder.test.js
client/src/pages/schedule-builder/builder-preview.test.js` on one line, then
`npm run lint` and `npm run build -w client`.

The groundwork Postman collection is
`docs/postman/layal-schedule-builder.postman_collection.json`. It checks reads and
the intentional save block; it does not establish completed requirement behavior.

The two local shared wiring changes in `server/app.js` and
`client/src/router/pages.js` must be split into their own reviewed integration PR
before delivery under CONTRIBUTING.md. No other owner's module was edited.
Current automated checks do not replace manual browser QA. No database reset or
live schedule mutation is part of these checks.
