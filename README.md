# Hansi-Flick

University Schedule Management System for the German University in Cairo: advising students, advisors, coordinators and administrators manage terms, course offerings and student schedules in one place. Built on the MERN stack for Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026.

> This README is a starting point. The full README (following the course template) is written for Sprint 2.

**Team members: read [CONTRIBUTING.md](CONTRIBUTING.md) before your first commit.** It covers who owns what, conventions, design rules and the git workflow.

## Quick start

Requires Node 22.12 or newer.

```bash
cp .env.example .env    # then fill in MONGO_URI, MONGO_DB=acl_<yourname>, JWT_SECRET
npm install
npm run seed            # fills your database with test data
npm run dev             # client on http://localhost:5173, API on http://localhost:5001
```

## Test accounts

Every seeded user's password is `Password123`. In development you can also switch roles without a password from the top bar.

| Role | Email |
|---|---|
| Administrator | hoda.mansour@guc.edu.eg |
| Coordinator | tarek.nabil@guc.edu.eg |
| Advisor | rania.fathy@guc.edu.eg |
| Advising student | ahmed.hossam@student.guc.edu.eg |
| Normal student | farida.ashraf@student.guc.edu.eg |

## Features & Modules

### Extra-Hours Payments (Sprint 2 — Adham)

Advising students can view coordinator-approved extra credit hour requests, calculate and view transparent course-by-course costs, settle requests immediately or defer them, and view audit trails and official downloadable receipts.

- **[Req 88] Approved Extra-Hours & Cost Breakdown:** View approved extra-hours requests with courses, credit hours, price per hour (1,000 EGP repeat, 800 EGP new), item subtotals, and total cost.
- **[Req 90] Flexible Settlement Choice:** Requests remain *Awaiting payment choice* until confirmed to either *Pay now* or *Add to next installment*.
- **[Req 91] Pay Now (Wallet or Sandbox Gateway):** Pay instantly via student wallet (with balance validation and atomic deduction) or third-party card gateway (simulated sandbox with approve/decline/cancel outcomes, never storing card numbers or credentials). Approved hours and courses activate upon successful payment.
- **[Req 92] Defer to Next Installment:** Confirm addition to the next academic term's tuition installment (`DEF-xxxx`), activating approved hours immediately without charging the wallet or gateway.
- **[Req 93] Payment Retry:** Retry failed or cancelled gateway payment attempts as new payment records.
- **[Req 94] Official Receipts & Deferral Confirmations:** In-app viewing and PDF download of official *Payment Receipts* (with payment method and transaction reference) and *Deferred Payment Confirmations* (with installment term, confirmation date, amount due; strictly distinguished from paid receipts).
- **[Req 95] Request Status History:** Complete chronological audit trail showing coordinator decisions and settlement lifecycle status changes with timestamps, actor details, and notes.
- **[Req 97] Payment & Charge History:** Comprehensive history of all pay-now attempts and deferred installment charges with settlement options, statuses, and references.

#### API Endpoints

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

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the client and the API together |
| `npm run seed` | Clears the database in `MONGO_DB` and refills it with test data |
| `npm run lint` | Checks client and server code |
| `npm run format` | Formats every file with Prettier |
| `node --test server/controllers/extra-hours-payments.test.js` | Runs automated unit tests for extra-hours payments |

## Postman Testing

Postman collections are located in `/postman`:
- `postman/adham-extra-hours-payments.postman_collection.json`: Complete automated tests for extra-hours payment flows, sandbox gateway, retry, PDF receipts, and status histories.

## Branches

- `main`: evaluated version. Protected; changes arrive only by pull request.
- `dev`: integration branch. Protected; feature branches merge here by pull request.
- `feature/<name>-<feature>`: one per feature, branched from `dev`.

Never force-push, rebase or reset shared branches. See [CONTRIBUTING.md](CONTRIBUTING.md#git-workflow).
