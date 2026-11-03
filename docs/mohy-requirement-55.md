# Requirement 55: transcripts by academic year

Advisors and Coordinators open an advising student's `/students/:id` workspace
and select **Transcript**. Students use `/academic-record`. Both pages render
the same transcript component. Administrator and Normal Student access is denied
on both backend endpoints, independently of workspace access to other features.
Advising Students may access only their own year list and transcript. `me` resolves
to the authenticated user on the server; changing a client ID does not grant access.

## Data contract and assumptions

- `GET /api/students/:id/transcript-years` returns `{ student, years, issues }`.
- `GET /api/students/:id/transcripts?academicYear=2025%2F2026` returns
  `{ student, academicYear, records, issues }`. `:id` may be `me`.
- AcademicRecord is the attendance/history source. Years include distinct recorded
  years and the current term's academic year, newest first, so an ungraded current
  year can still be displayed. Corrupt nonconsecutive years are reported as data issues, not offered
  as selectable years. A valid year without records returns an empty list with
  that exact year and never falls back to another year.
- All five exam-period tables remain visible, including empty periods, with no
  invented grades, a GPA placeholder and zero hours when there are no records.
- Every AcademicRecord remains a separate attempt, including failed attempts
  followed by passing makeup results. The five existing season constants define
  display order. Null grades display as “Not graded”; exact GRADE_SCALE matches
  show their letter alongside the original value. Unmapped grades remain numeric
  without rounding. No GPA, earned-credit or retake replacement rule is invented.
- Missing catalogue references remain in `records` with `course: null`, the
  original `courseId`, and an explicit issue. Catalogue names and credits are
  current catalogue values: the model stores no historical course snapshot.
- Req 56 can consume this same selected student/year and complete record list.
  Export/PDF functionality is not part of this change.
- Requests are aborted on cleanup; components remount when student/year changes,
  so earlier data cannot display under a new selection.

## Postman setup and execution

Any seeded development database works: `npm run seed` adds the fixtures, and the
collection's first requests look up their IDs, so it runs straight after import.
For a database seeded before these fixtures existed, add them without a reset. The
second command is optional: it signs the expired, inactive and deleted session
tokens, and those checks are skipped without it.

```sh
node server/seed/modules/mohy.js --transcripts
node server/seed/modules/mohy-transcript-postman.js http://localhost:5001/api
```

The first command adds three isolated students (`55-55001` through `55-55003`):
a populated transcript, empty history, and an inactive session fixture. Fixed
academic-record IDs make repeat runs additive. The populated student is assigned
to the second seeded advisor when available, exercises all five categories,
retakes, null grades, an unmapped numeric grade, an earlier makeup-only year, and
one intentionally missing course reference. No real student's records are edited.

The second command writes a Postman environment under the OS temporary directory
and prints its location. It includes fixture IDs and short-lived JWTs for session
checks, without exposing the JWT secret. Do not commit or share this environment;
regenerate it if the ten-minute inactive/deleted-session tokens expire.

Import `docs/postman/mohy-requirement-55.postman_collection.json` and that environment
into Postman, select **Req 55 local fixtures**, enable cookies, and run all requests
in order. The collection has 42 HTTP requests and 123 test assertions, not 123
requests. The student IDs and session fixtures are intentionally absent from the
committed collection: importing the collection alone is not sufficient. Set
`baseUrl` to `http://localhost:5001/api`. Run the transcript branch API on
port 5001; auxiliary API servers on 5002 and 5003 have been stopped. If your Postman local
workspace cannot select imported environments, set the generated environment
values in the collection’s Variables tab and secure tokens in Local Vault. Session-negative
requests explicitly disable stored cookies. The collection reads records and
changes login sessions only. Alternatively, run the same collection with Newman:

```sh
newman run docs/postman/mohy-requirement-55.postman_collection.json \
  --environment <temporary-environment-path>
```

## Verification after branch isolation

The branch contains only the transcript feature over its existing dev base.

- Consolidated API on port **5001**; API listeners on 5002 and 5003 were closed.
  All repository collection defaults, the imported transcript collection, and
  the regenerated fixture environment use `http://localhost:5001/api`.
- Newman rerun after consolidation: **42 requests, 123 assertions, zero failures**
  against port 5001. The following 5003 results are earlier verification history.

- Live Postman collection via Newman against a fresh API on port 5003 connected
  to `acl_mohy`: **42 requests, 123 assertions, zero failures**. Covers staff
  access, ownership, forbidden roles, invalid sessions, IDs and years, all five
  seasons, retakes, empty history, null grades and missing course references.
- Native Postman Runner after configuring collection variables and Local Vault:
  **123 passed, 0 failed, 0 errors** across all 42 requests on port 5003. The
  preceding failed user run had no fixture environment and used port 5001.
- `node --test server/controllers/transcripts.test.js`: **10 tests passed**.
- Advisor and Coordinator student identity lookup through the existing directory
  endpoint passed. Removed advising-tab endpoints returned 404 for both roles.
- `npm run lint`, `npm run build -w client`, and `git diff --check` passed. The
  build retains its bundle-size warning.
- The browser UI was not rechecked after branch isolation. Earlier transcript
  checks covered staff/student pages and year switching; mobile and controlled
  delayed-response tests remain unperformed.

## Review scope

No shared model, constants, middleware, app mount, router config, component or
package file was changed, so there is no shared-file PR to split. Student identity
uses the existing directory endpoint; the workspace presents the transcript tab.
No academic-history editing or unrelated functionality was added.
