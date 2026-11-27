# Hansi-Flick

University Schedule Management System for the German University in Cairo: advising students, advisors, coordinators and administrators manage terms, course offerings and student schedules in one place. Built on the MERN stack for Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026.

**Milestone 2 · Sprint 2**

**Team members: read [CONTRIBUTING.md](CONTRIBUTING.md) before your first commit.** It covers who owns what, conventions, design rules and the git workflow.

## Quick start

You need Node.js 22.12 or newer, npm, and access to a MongoDB replica set or Atlas cluster. Run the commands below from the repository root. Use your own `acl_<yourname>` database. Seeding clears and repopulates that database. The team lead manages `acl_eval`.

```bash
cp .env.example .env    # then fill in MONGO_URI, MONGO_DB=acl_<yourname>, JWT_SECRET
npm install
npm run seed            # fills your database with test data
npm run dev             # client on http://localhost:5173, API on http://localhost:5001
```

Open [the web app](http://localhost:5173). The API runs on port 5001 by default. Configure Google OAuth in `.env` to connect Google Calendar. Configure SMTP and a test inbox for email delivery. With the default email settings, messages are logged to the server terminal. See [.env.example](.env.example) for the settings.

## Test accounts

Every seeded user's password is `Password123`. In development you can also switch roles without a password from the top bar.

| Role | Email |
|---|---|
| Administrator | hoda.mansour@guc.edu.eg |
| Coordinator | tarek.nabil@guc.edu.eg |
| Advisor | rania.fathy@guc.edu.eg |
| Advising student | ahmed.hossam@student.guc.edu.eg |
| Normal student | farida.ashraf@student.guc.edu.eg |

## Milestone 2 features

| Owner | Requirements | Workflows |
|---|---|---|
| Goda | 35–39, 47–48, 75–78, 116 | Whole-schedule swaps, slot assignment and availability, slot-change review, calendar sync |
| Layal | 24, 71–74, 79–82 | Duplicate offerings across terms, build advising schedules, save drafts, validate, release for student review, process, and reopen |
| Abdelrahman | 43–46, 122–126 | Staff slot-change queue, coordinator pending-work dashboard, schedule activity history and CSV export |
| Mohy | 59–60, 62–70 | Advising details, credit allowance, bachelor-project eligibility, draft schedules and preferences, mandatory-course selection and removal, course eligibility |
| 7amo | 103–115 | Private graduation-plan drafts, submission and coordinator review, student view of accepted plans, exit-exam requests |
| Arwa | 98–102, 127 | Financial record search, filters and details, wallet refunds, deferred charge cancellation, CSV export |
| Nour | 40–42, 117–121 | Student slot-change requests and withdrawal, role-specific notifications, probation emails, advising-deadline reminders |
| Adham | 88, 90–95, 97 | Extra-hours costs, wallet or sandbox payment, next-installment deferral, retry, receipts and history |
| Galaby | 83–87, 96 | Advisor extra-hours requests and withdrawal, coordinator review, eligibility checks, approval and rejection |

The [requirements workbook](docs/University_Scheduling_Requirements.xlsx) contains the full requirement text. The [contribution guide](CONTRIBUTING.md) lists feature branches and ownership.

## How to try the main workflows

- **Schedule review.** As an advisor, open **Advising students**, choose an assigned student, and open **Draft schedule** or **Schedule builder**. Save the draft, assign required slots, and run **Check schedule**. Mark a valid schedule **Ready for student review**. As coordinator, process it or reopen a processed schedule with a reason. Review the processing and reopening entries in **Activity history**.
- **Swaps and slot changes.** As a normal student, use **Schedule swap** to request a whole-schedule group swap. As an advising student with a reviewable schedule, use **My slot-change requests** to request a slot change. The advisor or coordinator reviews slot-change requests and can compare open seats and clashes before deciding.
- **Extra hours.** As an advisor, submit an **Extra-hours request** for an assigned student. As coordinator, open the request and make a decision. The student can then use **Payments** to pay an approved request or defer it and download the corresponding PDF. Coordinators can review the resulting charge in **Financial records**.
- **Graduation and exit exams.** As an advisor, create a private **Graduation plans** draft, assign remaining courses to terms, and submit it for coordinator review. The student can view the accepted plan. Submit an **Exit-exam request** for an eligible failed course and link the approved exam to the plan when applicable.

## Extra-hours payment reference

Advising students can view coordinator-approved extra credit hour requests, calculate and view transparent course-by-course costs, settle requests immediately or defer them, and view audit trails and official downloadable receipts.

- **[Req 88] Approved Extra-Hours & Cost Breakdown:** View approved extra-hours requests with courses, credit hours, price per hour (1,000 EGP repeat, 800 EGP new), item subtotals, and total cost.
- **[Req 90] Flexible Settlement Choice:** Requests remain *Awaiting payment choice* until confirmed to either *Pay now* or *Add to next installment*.
- **[Req 91] Pay Now (Wallet or Sandbox Gateway):** Pay instantly via student wallet (with balance validation and atomic deduction) or third-party card gateway (simulated sandbox with approve/decline/cancel outcomes, never storing card numbers or credentials). Approved hours and courses activate upon successful payment.
- **[Req 92] Defer to Next Installment:** Confirm addition to the next academic term's tuition installment (`DEF-xxxx`), activating approved hours immediately without charging the wallet or gateway.
- **[Req 93] Payment Retry:** Retry failed or cancelled gateway payment attempts as new payment records.
- **[Req 94] Official Receipts & Deferral Confirmations:** In-app viewing and PDF download of official *Payment Receipts* (with payment method and transaction reference) and *Deferred Payment Confirmations* (with installment term, confirmation date, amount due; strictly distinguished from paid receipts).
- **[Req 95] Request Status History:** Complete chronological audit trail showing coordinator decisions and settlement lifecycle status changes with timestamps, actor details, and notes.
- **[Req 97] Payment & Charge History:** Comprehensive history of all pay-now attempts and deferred installment charges with settlement options, statuses, and references.

### API endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/extra-hours-payments/requests` | List student's approved extra-hours requests with costs |
| `GET` | `/api/extra-hours-payments/requests/:id` | Get details of a single approved request |
| `GET` | `/api/extra-hours-payments/requests/:id/history` | View request decision and status history |
| `POST` | `/api/extra-hours-payments/requests/:id/pay-now` | Settle request via wallet or sandbox gateway |
| `POST` | `/api/extra-hours-payments/requests/:id/defer` | Confirm adding charge to next installment |
| `GET` | `/api/extra-hours-payments/payments` | List student's payment and deferred charge history |
| `GET` | `/api/extra-hours-payments/payments/:id/receipt` | View payment receipt / deferred confirmation data |
| `GET` | `/api/extra-hours-payments/payments/:id/receipt/pdf` | Download official PDF receipt / confirmation |
| `POST` | `/api/extra-hours-payments/payments/:id/retry` | Retry failed or cancelled gateway payment |

## Verification

Run these checks from the repository root.

```bash
npm run lint
npm run build -w client
```

Run the server tests against an isolated MongoDB replica set. This example uses Docker and maps it to port 27027.

```bash
docker run -d --rm --name hf-test-mongo -p 27027:27017 mongo:7 --replSet rs0 --bind_ip_all
docker exec hf-test-mongo mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
cd server
TEST_MONGO_URI="mongodb://localhost:27027/?directConnection=true" node --test
```

Wait for MongoDB to elect a primary before running the tests. You can check with `docker exec hf-test-mongo mongosh --eval 'db.hello().isWritablePrimary'`.

### Postman

Import the collections from [docs/postman](docs/postman/) and [postman](postman/). Start the app, seed a fresh personal test database, and check that each collection's base URL points to your local API. With the default port, the API base URL is `http://localhost:5001/api`.

For a full run on one seed, run Mohy's collections for requirements **65, 66, 67, 68, 64, 69** first in that order. Then run the remaining collections in `docs/postman/`, followed by `postman/`. Run `yassingalaby-extra-hours` last. These requests change seeded state, so use a separate test database if you want to keep your manual walkthrough data.

## Branches

- `main`: evaluated version. Protected; changes arrive only by pull request.
- `dev`: integration branch. Protected; feature branches merge here by pull request.
- `feature/<name>-<feature>`: one per feature, branched from `dev`.

Never force-push, rebase or reset shared branches. See [CONTRIBUTING.md](CONTRIBUTING.md#git-workflow).
