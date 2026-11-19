# Workflow status follow-up for Goda

Requirements 6, 8, 50, and 122 use the same derived scheduling workflow status. When an advisor marks a schedule **Ready for student review**, the student can view it and request a slot change. The app has no separate action for the student to confirm that they reviewed the schedule.

The current fix can show **Ready to process** once pending workflow blockers clear and one of these signals exists.

- The advising deadline has passed.
- A slot-change request was approved or rejected during the current review.
- An extra-hours payment was settled during the current review.

A slot-change decision or payment confirms that a blocker cleared. Neither records that the student reviewed the whole schedule. The processing action still runs its existing validation.

Ask Goda whether we should add a student confirmation action, wait for the advising deadline, or keep the current signals for **Ready to process**.
