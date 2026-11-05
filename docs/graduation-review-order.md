# Sprint 2 review order — Mohamed Nasr (7amo)

These local branches form a review stack:

1. `feature/7amo-graduation-shared` targets `dev`: additive shared model metadata, concurrency-error handling, API/page registration and owned module placeholders. The placeholders keep the shared branch buildable before feature code lands; they expose no plan/request data.
2. `feature/7amo-graduation-plans` builds on the shared branch: graduation-plan implementation, validation, notifications, seed data and requirement-specific regressions for 103–107 and 110–114.
3. `feature/7amo-exit-exams` builds on graduation plans: exam creation, eligibility, decisions and student status, with regressions for 108, 109 and 115, the full integration suite and the Postman collection.

Review the shared branch first. Before dependencies merge, compare graduation plans against the shared branch and exit exams against graduation plans. After each dependency merges, retarget its dependent PR to `dev`; do not force-push or rewrite history.

Every requirement has a meaningful implementation or regression-test commit. Existing graduation functionality was tested before organizing commits; the requirement-specific tests preserve separate, auditable coverage of each requirement. There are no empty or cosmetic requirement commits.

No branch is pushed and no PR is opened by this preparation. The complete feature set is on the exit-exams branch. The old `~/Hansi-Flick` folder remains unchanged.
