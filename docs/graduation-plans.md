# Graduation plans and exit exams — requirements 103–115

This implementation is based on `origin/dev` at `dfd7909`. Work is committed locally across the shared, graduation-plans and exit-exams review stack; nothing is pushed. The older implementation remains untouched in the original `Hansi-Flick` folder.

## Shared integrations

- `GraduationPlan` stores the existing `createdBy`, `placements` (course, academicYear, season), shared decision fields and `history`.
- `ExitExamRequest` uses the existing `requestedBy`, request decision statuses and shared decision fields/history.
- Every status change calls `changeStatus()` before `save()`. Owner-specific title, notes, planning-term references, acceptance date and internal exit-exam placement evidence are additive model fields. Optimistic concurrency rejects stale writes.
- Mohy's `getAcademicHistory()` supplies the remaining required courses and unfilled elective slots. Optional electives are choices: only enough distinct electives to fill those slots are required, with at most two per term. Completed/current electives already filling slots are not required again. Current courses also consume their registered term’s credit capacity and may satisfy prerequisites only for later terms. Missing catalogue/prerequisite data blocks submission instead of silently dropping requirements.
- Effective extra hours come from `ExtraHoursRequest` records with an approved decision and **paid** or **deferred-to-next-installment** settlement. Approval alone, cancelled, refunded, failed and unpaid requests never activate hours. Only items matching courses actually placed in that term count, duplicate approvals for the same course are not added twice, and total load stays within `MAX_TOTAL_CREDIT_HOURS`. There is no separate/manual approval model or approval endpoint.
- Notifications use Nour's existing `notify()` service and notification types. Submission/request creation alerts active Coordinators; decisions notify the student and creating/requesting Advisor. Saving the transition and notifications is transactional so failure rolls back both. MongoDB Atlas already supports the required transactions; local testing requires a replica set.
- Staff identity switching uses the unchanged development utility. The demo student uses the now-implemented normal login. There are no changes to authentication or mirrored constants.

The term-based page API adds presentation fields (`advisor`, `assignments`, `decisions`) derived from the canonical model, without duplicating stored ownership, placements or history.

## Pages

- Advisor: `/graduation-plans` creates and saves private drafts for assigned advising students. Only the creator can view/edit/delete their drafts. Submit after assigning required courses and elective choices, or selecting an approved exit exam for the sole remaining failed course.
- Coordinator: `/graduation-plans` lists submitted/accepted plans, searches student IDs or Advisor names/emails, filters status, Advisor and inclusive submission-date ranges, and accepts/rejects with a required note. Rejection returns the plan to its creator's private draft and removes it from Coordinator results until resubmission.
- Advising student: `/graduation-plan` shows only that student's accepted plans. `/exit-exams` shows the student's own requests and response notes.
- Advisor/Coordinator: `/exit-exams` requests or decides exit exams. A repeat offering requires a valid draft assigning all other required courses as evidence of no available placement. Eligibility is rechecked at approval, submission and acceptance. Duplicate pending/approved requests are blocked.

Submitted/accepted plans cannot be edited/deleted. A failed prerequisite cannot be bypassed by an exit exam for a different course. Every normal planned prerequisite must already be passed or assigned to an earlier planning term.

## Planning horizon

The horizon starts with the current unfinished term (otherwise the next future term), then takes the next occurrence of each other season. Exactly one Winter, Spring and Summer must be present, without overlap, finishing within one calendar year of the first term's start. Submission/acceptance revalidate the horizon; saving a draft refreshes its terms. The standard allowance uses the current semester and standing throughout, because no future-semester allowance policy is defined.

## Run and test on macOS

Open `~/Hansi-Flick-sprint2`, install dependencies with `npm ci`, and configure its own ignored `.env` using `.env.example`. Start normally with `npm run dev`. Do not copy production/evaluation database settings for testing.

Seed data is registered through **your existing `server/seed/modules/7amo.js`**. It adds `Graduation Demo Student` (`99-9103`, `graduation.demo@student.guc.edu.eg`, password `Password123`) assigned to the first seeded Advisor. The demo contains two assigned courses, one failed course without an offering, four completed elective slots, a private draft and a pending exam request. Future terms are added only when absent; existing course definitions and other students' records are untouched.

**The repository's `npm run seed` resets the entire configured database. Run it only intentionally against your own disposable database. No real/configured database has been seeded during this implementation.**

Import `docs/postman/graduation-plans.postman_collection.json`; set `baseUrl` to your API (normally `http://localhost:5001/api`). Run all 25 requests in order against fresh disposable demo fixtures. They exercise private-draft protection, exit-exam approval, submission locking, rejection, correction, resubmission, acceptance and normal student login/visibility. The collection changes demo records; rerunning needs fresh fixtures, not a reset of a shared database.

Automated integration tests require an explicit, isolated **replica-set** MongoDB URI:

```sh
TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node --test server/tests/graduation-plans.test.js
```

The tests create/drop only a uniquely named `acl_graduation_test_*` database. They never select the `.env` database. Coverage includes ownership/privacy, incomplete plans, prerequisites, offerings, effective credit approvals, concurrent decisions, shared histories/notifications, elective choices, exam eligibility, rejection/resubmission and accepted-plan visibility.

## Review and Git

The additive changes to the two shared models, API mounting, router entries and concurrency-error handling need a separate reviewed shared-files PR under the team rules. Feature files and the seed-module changes belong to 7amo. Local commits are prepared on `feature/7amo-graduation-shared`, `feature/7amo-graduation-plans` and `feature/7amo-exit-exams`. Follow `docs/graduation-review-order.md`. The exit-exams tip contains the complete tested implementation. Nothing is pushed and no PR or merge is created. The old working folder is unchanged.

## Requirement-specific regression tests

The thirteen `server/tests/req-103.test.js` through `req-115.test.js` files each exercise one assigned requirement. They use `server/tests/helpers/graduation-fixture.js`, which creates/removes only isolated `acl_req_test_*` databases. Run them alongside the full integration suite against an explicitly supplied test replica set:

```sh
TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node --test server/tests/graduation-plans.test.js server/tests/req-*.test.js
```
