# Layal: schedule builder, requirements 71–74

Preparation reviewed November 12, 2026. No feature implementation in this document.

## Sources and current state

- `CONTRIBUTING.md`: ownership, Ledger UI, backend validation, separate shared PRs,
  Postman tests, seed data and at least one meaningful commit per requirement.
- Requirements workbook, Functional Requirements rows for 59–90. Requirements
  71–74 have no additional comments; related rules come from 59, 63, 69, 70,
  75–78, 83 and 87.
- Current branch: `feature/layal-schedule-builder`, based on `origin/dev` at
  `dfd7909`. The existing curriculum rename is unrelated and stays separate.
- Shared `StudentSchedule` and course-entry schemas already support drafts,
  optional/mandatory courses, offering references, empty slot lists and
  extra-hours request references. No model changes are currently established
  as necessary.
- `getCreditAllowance` already supplies standard/probation allowances. It returns
  null for semesters 1–2; the builder must not invent an allowance there.
- Current dev has read-only schedule views and mandatory candidates, but no
  draft-creation or eligible-course API.
- Remote `feature/mohy-draft-schedule` at `e650f35` implements Req 62. Its
  `POST/GET /api/students/:id/draft-schedule` uses the same StudentSchedule.
  Creation permits the assigned Advisor or a Coordinator; its term/deadline
  assumptions are explicitly pending TA confirmation.
- Remote `feature/mohy-advising-details` at `21e11bb` implements Req 59 and
  `getAllowance(semester, gpa)`, including missing-GPA notes. Reuse this policy
  once integrated rather than recalculate probation differently.
- Remote `feature/mohy-bachelor-project` at `6fc9e19` implements Req 60. Courses
  accompanying the project go through extra-hours requests, not directly into
  usable schedule entries.

## Ownership and integration

1. Mohy: obtain the integrated Req 62/63 draft and mandatory-selection contract,
   Req 69 removal behavior and Req 70 eligible-course service/response.
   Correction to earlier chat: Req 69 decides mandatory-removal requests;
   Req 70 supplies other eligible courses. The sheet lists 69 as Req 71's
   dependency, but both behaviors affect adding optional courses.
2. Goda: agree how removal of a course releases all assigned slots atomically
   and how concurrent course edits and slot assignment coordinate writes.
3. Galaby/Adham: agree which settled extra-hours requests activate which
   courses/hours. Approval alone never activates hours. Existing statuses include
   paid and deferred-to-next-installment, but the builder must consume the
   owners' activation rules rather than infer entitlement from approval alone.
4. Keep implementation in a new Layal-owned `schedule-builder` module. Proposed
   files: client page/components, server route/controller/service, Layal seed
   module, focused tests and a Postman collection.
5. Mounting the API in `server/app.js` and registering the page in
   `client/src/router/pages.js` are small additive shared changes for a separate
   reviewed PR. A workspace link/tab is Mohy's integration change, not an edit
   to make silently in his module. Do not merge dependency branches blindly.

## Proposed behavior and API

- Advisor/Coordinator page for one advising student and selected term. Display
  the existing draft, mandatory entries, eligible optional courses, credit-hour
  totals, saved time and reasons when editing is unavailable.
- Only Draft is editable. Ready-for-review and processed schedules remain
  protected. Students and Administrators cannot use builder mutations; removed
  Advisors remain blocked by shared role middleware. Align assigned-Advisor,
  inactive-student and deadline policies with the dependency owners.
- Proposed API prefix: `/api/schedule-builder/students/:id`. A GET with `term`
  returns the draft, eligible options, authoritative totals, editability reasons
  and a concurrency token. A draft save accepts only optional offering selections
  plus that token. Final names depend on the integrated dependency contracts.
- Add/remove edits are staged in the page; Save draft persists them. Show unsaved
  changes and confirm before abandoning them. The server revalidates every
  selection on save, even if it appeared in the earlier eligible-course response.
- Save changes only optional entries. Preserve mandatory flags, bachelor-project
  state, existing slots and extra-hours links on retained entries. Never accept
  client-authored mandatory flags, hours, status, counts or approval fields.
- Reject duplicate/cross-term/unpublished/ineligible additions. Req 70 excludes
  completed courses, unmet prerequisites and courses unavailable in the season;
  its semester-progression interpretation needs an agreed contract.
- Mandatory courses consume allowance first (Req 63). Do not bypass outstanding
  mandatory selection by treating those courses as optional.
- Removing a mandatory course is rejected; its approved-removal flow is separate.
  Removing an optional course requires ConfirmDialog. If it has assigned slots,
  release counts transactionally through the agreed slot-assignment integration.
  Extra-hours-linked removals must honor the request/payment owners' rules.
- Save accepts incomplete slot selections and preserves Draft status. It must
  not mark the schedule ready, process it or make it visible to the student.
- Prevent stale saves overwriting concurrent mandatory/slot/request edits. Use a
  transaction and agreed revision guard; do not repurpose schedule `version`,
  which the model reserves for process/reopen history.

## Credit-hour display (Req 73)

- Selected: sum unique selected course hours, including mandatory courses.
- Allowed: effective base allowance from the shared advising-details policy.
- Extra: show activated extra allowance distinctly from pending/approved but
  unsettled requests. Confirm whether the required label also needs to show
  selected hours exceeding the base; do not conflate the two values.
- Remaining: effective usable allowance minus selected hours. Show any deficit
  explicitly rather than masking it as zero. Unknown allowance stays unknown.
- Recompute after edits in the UI; the server independently calculates and
  enforces totals on save. Bachelor-project cases follow Req 60's separate rules.

## Verification and delivery

- Req 71: eligible add; reject passed/unmet-prerequisite/unpublished/wrong-term,
  duplicate and mandatory misclassification; recheck changed eligibility on save.
- Req 72: optional removal; mandatory refusal; retained data unchanged; slot
  counters correct after removal/rollback; linked-request removal rules.
- Req 73: allowance tiers, GPA 3.70 boundary, rounded probation allowance, unknown
  GPA/semester 1–2, mandatory hours, settled/unsettled extras and bachelor cases.
- Req 74: incomplete save/reload, persistence after server restart, Draft-only
  editing, student invisibility, stale saves and simultaneous staff edits.
- Every endpoint: authentication, denied roles, removed Advisor, student/term
  validation and agreed assigned-Advisor policy. At least one Postman main-path
  test per requirement, plus meaningful service tests and live transaction checks.
- Add isolated fixtures via Layal's seed module. Do not run the destructive full
  seed as part of implementation or testing without explicit authorization.
- Manual UI: loading/error/empty states, toasts, removal confirmation, unsaved
  changes, term/student switching, mobile layout and reload continuity.
- Run lint and frontend build. Deliver meaningful requirement-prefixed commits,
  then feature PR to dev after the separate shared integration PR is reviewed.

## Recommended next step

Agree or obtain Mohy's Req 63/69/70 contracts and the slot-release/extra-hours
contracts above. The UI structure and focused policy tests can progress before
all dependencies land, but 71–74 cannot be called complete end-to-end until the
real integrations are exercised. No teammate messages have been sent.
