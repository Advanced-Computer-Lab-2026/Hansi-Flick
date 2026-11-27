# Workflow status follow-up for Goda

Requirements 6, 8, 50, and 122 use the same derived scheduling workflow status. When an advisor marks a schedule **Ready for student review**, the student can view it and request a slot change. The app has no separate action for the student to confirm that they reviewed the schedule.

The current fix can show **Ready to process** once pending workflow blockers clear and one of these signals exists.

- The advising deadline has passed.
- A slot-change request was approved or rejected during the current review.
- An extra-hours payment was settled during the current review.

A slot-change decision or payment confirms that a blocker cleared. Neither records that the student reviewed the whole schedule. The processing action still runs its existing validation.

Ask Goda whether we should add a student confirmation action, wait for the advising deadline, or keep the current signals for **Ready to process**.

## Slot-change request date filters (Req 45)

The label **Submitted to** was confusing during browser testing. It sets an inclusive upper bound. For example, selecting 9 November includes requests submitted on 8 and 9 November when the start date is empty.

Ask Goda whether to use **Submitted on or after** and **Submitted on or before** so each field explains which dates it includes.

## Seed fixes pending a fresh database check

The seed now publishes the missing Winter offerings for semesters 3 and 5. DE 101 and PHYS 101 are the two draft offering examples. Laila Magdy replaces Ahmed Hossam in the wallet-payment example because Ahmed is on probation. Laila (semester 6) stays within the req 83 hour limits with the extra hour; Omar (semester 3) would not, because his 34-hour allowance is already the maximum. Galaby's extra-hours fixtures select published courses their students have not passed. Seeded notifications use the configured term name and deadlines.

All 37 targeted tests passed. The new offerings were also checked for curriculum coverage, teaching hours, and clashes within each semester's group. The current acl_layal data was kept so the browser test records are still available.

On a fresh seed, verify that Omar has eligible semester 3 courses in Schedule builder and that Laila has an extra-hours payment awaiting her choice. Confirm that Ahmed has no extra-hours request, and spot-check the term name and deadlines in notifications.
