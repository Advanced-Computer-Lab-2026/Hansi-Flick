# Hansi-Flick: GUC Schedule Management System

A web platform for the German University in Cairo (MET faculty) that manages academic terms, the course catalogue, course offerings and student schedules for **normal students, advising students, advisors, coordinators and administrators**. Built on the MERN stack for Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026, by team **Hansi Flick**.

**Team members: read [CONTRIBUTING.md](CONTRIBUTING.md) before your first commit.** It covers ownership, conventions, design rules and the git workflow.

## Table of contents

- [Motivation](#motivation)
- [Build status](#build-status)
- [Code style](#code-style)
- [Screenshots](#screenshots)
- [Tech and frameworks used](#tech-and-frameworks-used)
- [Features](#features)
- [Code examples](#code-examples)
- [Installation](#installation)
- [API reference](#api-reference)
- [Tests](#tests)
- [How to use](#how-to-use)
- [Contribute](#contribute)
- [Credits](#credits)
- [License](#license)

## Motivation

At the GUC, scheduling runs through spreadsheets, emails and manual checks: tutorial groups are swapped by hand, advising students wait for advisors to build schedules course by course, and coordinators have no single view of who is blocked and why. Hansi-Flick puts the whole flow in one place:

- normal students see their processed schedule, swap whole study groups with matching students, and sync their timetable to Google Calendar;
- advising students follow their draft schedule, request slot changes, see their academic history and transcript, and settle extra-hours payments;
- advisors and coordinators build, validate, review and process advising schedules, decide on requests, and see a pending-work dashboard;
- administrators manage terms, the catalogue and course offerings.

## Build status

The project builds and runs; `main` was released at the end of Sprint 2 after lint, formatting, the client build, **605 server tests** and **every Postman collection (1,501 assertions)** passed. Known issues and limitations:

- **No CI pipeline.** Lint, tests and Postman runs are done locally before each release; GitHub Actions is not set up yet.
- **Branch protection is unavailable** on the free organisation plan, so `main` and `dev` are protected by team rules only.
- **Payments use a sandbox gateway.** The "third-party gateway" (req 91) simulates approve / decline / cancel outcomes; no real payment provider is connected and no card data is ever entered or stored.
- **Google Calendar sync needs your own OAuth client** (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `.env`); without it the page explains that sync is not configured. Microsoft Outlook is not supported.
- **Email** goes through Gmail SMTP because GUC Outlook rejects app logins; in development every email is redirected to one inbox (`EMAIL_REDIRECT_TO`).
- **The seminar course** is modelled as one semester-10 humanities course (`SEM 1001`) because the curriculum sheet gives it no code; the PM's note about "Seminar in (topic)" codes is still open.
- **The development seed** (`npm run seed`) includes about 75 test students with descriptive names (e.g. "Req 62 Normal") used by the Postman collections. The evaluation seed (`npm run seed:eval`) has realistic names only.
- **Tests that need a database** require a MongoDB replica set (`TEST_MONGO_URI`); one reminder test also needs a filled `.env`.
- **One Postman check** (`goda-templates`, "Group 8 must use tutorial 8") can fail on a freshly seeded local database while passing on the shared one; it is being investigated.
- **The paired tutorial-and-lab slot change** (reqs 40, 48) was tested by hand but has no automated test yet.

## Code style

- **Formatting:** [Prettier](https://prettier.io) for every file (`npm run format`): no semicolons, single quotes, trailing commas, 100-character lines, and Tailwind class sorting.
- **Linting:** ESLint (`npm run lint`) for the client and the server, including the React Hooks and React Refresh rules.
- **Naming:**
  - files: `kebab-case` for server modules (`extra-hours-settlement.service.js`), `PascalCase` for React components (`AcademicHistory.jsx`);
  - variables and functions: `camelCase`; constants and enums: `UPPER_SNAKE_CASE` (`SLOT_TYPES`, `PAYMENT_STATUS`);
  - MongoDB models: singular `PascalCase` (`StudentSchedule`, `CourseOffering`).
- **Structure:** routes → controllers → services → models on the server; every request is validated in the service and errors use one `AppError(status, message)` shape and one JSON response format.
- **Shared contracts:** enums live in `server/constants` and are mirrored in `client/src/constants`; shared components (`DataTable`, `WeekCalendar`, `StatusBadge`, `ConfirmDialog`) are changed only through reviewed pull requests.
- **Commits:** one or more per requirement, prefixed with the requirement, e.g. `[Req 91] Pay with the wallet or the sandbox gateway`.

## Screenshots

| | |
|---|---|
| **Login** ![Login](docs/screenshots/01-login.jpg) | **Coordinator: students** (tags for Advising, Probation and Inactive) ![Students](docs/screenshots/02-coordinator-students.jpg) |
| **Coordinator: pending-work dashboard** ![Requests](docs/screenshots/03-coordinator-requests.jpg) | **Normal student: weekly schedule** ![My schedule](docs/screenshots/04-student-schedule.jpg) |
| **Advisor: advising students** ![Advising students](docs/screenshots/05-advisor-advising-students.jpg) | **Advising student: academic record** ![Academic record](docs/screenshots/06-academic-record.jpg) |

## Tech and frameworks used

- **MongoDB** (Atlas) with **Mongoose** for the data model, validation and transactions.
- **Express 5** on **Node.js 22** for the REST API; **JSON Web Tokens** in an httpOnly cookie for authentication; **bcryptjs** for password hashing.
- **React 19** with **Vite** for the client, **React Router** for routing, **Axios** for API calls.
- **Tailwind CSS** with **shadcn/ui** and **Radix UI** components, **lucide-react** icons, **sonner** toasts.
- **TanStack Table** for every list page (search, filters, sorting, pagination).
- **React Hook Form** with **Zod** for forms and validation.
- **PDFKit** (with fontkit and bidi-js for Arabic names) for transcripts, receipts and printable schedules.
- **Nodemailer** for password-reset codes and advisor notifications.
- **Google Calendar API** (OAuth 2.0) for calendar sync.
- **Postman / Newman** and Node's built-in **`node:test`** runner for testing; **ESLint** and **Prettier** for code quality.

## Features

Sprint 1 and Sprint 2 features, by role. Requirement numbers refer to the course requirements sheet.

**Everyone**
- Log in with a GUC email and password, reset a forgotten password by email code (reqs 1-4).
- In-app notifications with unread count, mark one or all as read (req 5, 117-121).
- Profile page and a Ctrl+K page search.

**Normal student**
- Weekly schedule with lecture, tutorial and lab times and rooms, days off, a mini week per course, and print / save as PDF (reqs 31-33).
- Whole-schedule swaps with students of other study groups who have the same courses, including open requests and history (reqs 34-39).
- Google Calendar sync of the processed schedule as recurring events in Cairo time (req 116).

**Advising student**
- Draft and final schedule, scheduling preferences (req 57), and slot-change requests for one slot or a tutorial-and-lab pair (reqs 40-42).
- Academic history (completed, current and remaining courses) and the GUC-style transcript with PDF download (reqs 54-56).
- Wallet, extra-hours payments by wallet or sandbox gateway, deferral to the next installment, retries, receipts and payment history (reqs 88-97).
- Graduation plan and exit-exam requests (reqs 103-115).

**Advisor and coordinator**
- Advising students list with tags, filters and search; student workspace with schedule, history, transcript and requests (reqs 6-8, 50-53).
- Schedule builder: mandatory courses, eligible courses, slot assignment, validation, ready-for-review and processing (reqs 58-82).
- Slot-change review with clash and group checks (reqs 43-48), mandatory-course removals (reqs 64-69), extra-hours requests (reqs 83-87).

**Coordinator**
- Advisors management (reqs 11-14), schedule templates (reqs 28-30), elective assignment, the pending-work dashboard (req 122) and activity history with CSV export (reqs 123-126).
- Financial records with search, filters, refunds and cancellations (reqs 98-102, 127).

**Administrator**
- Academic terms (reqs 16-17), the course catalogue with CSV import (reqs 18-21), and course offerings with groups, duplication and publication (reqs 22-27).

## Code examples

**1. Readable, collision-free references** (`server/utils/next-reference.js`): an atomic counter per prefix gives `EH-0001`, `DEF-0001`, `WAL-0001`.

```js
export async function nextReference(prefix) {
  const { seq } = await Counter.findOneAndUpdate(
    { _id: prefix },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  ).lean()
  return `${prefix}-${String(seq).padStart(4, '0')}`
}
```

**2. Paying from the wallet without double spending** (`server/services/extra-hours-settlement.service.js`): the balance check and the deduction are one database step.

```js
const wallet = await Wallet.findOneAndUpdate(
  { student: student._id, balance: { $gte: amount } },
  { $inc: { balance: -amount } },
  { new: true },
)
if (!wallet) {
  const current = await Wallet.findOne({ student: student._id })
  throw new AppError(
    409,
    `Your wallet balance (${money(current?.balance ?? 0)}) is not enough to pay ${money(amount)}`,
  )
}
```

**3. A sandbox payment gateway that never sees card data** (`server/services/sandbox-gateway.service.js`).

```js
export function chargeSandboxGateway({ outcome = GATEWAY_TEST_OUTCOMES.APPROVE } = {}) {
  if (outcome === GATEWAY_TEST_OUTCOMES.DECLINE) {
    return { status: PAYMENT_STATUS.FAILED, failureReason: 'Card declined (sandbox)' }
  }
  if (outcome === GATEWAY_TEST_OUTCOMES.CANCEL) {
    return {
      status: PAYMENT_STATUS.CANCELLED,
      failureReason: 'Payment cancelled at the gateway (sandbox)',
    }
  }
  return {
    status: PAYMENT_STATUS.PAID,
    transactionReference: `sandbox_txn_${randomBytes(4).toString('hex').toUpperCase()}`,
  }
}
```

**4. One elective rule shared by two screens** (`server/services/advising-elective-eligibility.js`): eligible courses and the schedule builder use the same check.

```js
export function advisingElectiveIssue(major, semester, eligibleGroups) {
  if (!(semester >= 9)) return 'SEMESTER_AHEAD'
  if (!eligibleGroups?.some((group) => group.major === major && group.semester <= semester)) {
    return 'NO_ELIGIBLE_GROUP'
  }
  return null
}
```

**5. A shared list table** (`client/src/components/DataTable.jsx`): pages describe columns and filters, the table handles search, filters, sorting, paging and empty states.

```jsx
<DataTable
  columns={columns}
  data={students}
  loading={loading}
  filters={[
    { column: 'status', label: 'Workflow status', options: WORKFLOW_OPTIONS },
    { column: 'major', label: 'Major', options: MAJOR_OPTIONS, more: true },
  ]}
  hiddenColumns={['studentId']} // hidden, but the search box still finds it
  searchPlaceholder="Search by ID, name or email"
  onRowClick={(student) => navigate(`/students/${student._id}`)}
/>
```

**6. Search that matches every column, including hidden ones** (`client/src/components/DataTable.jsx`).

```js
function matchesSearch(row, columnId, search) {
  const value = row.getValue(columnId)
  const text = Array.isArray(value) ? value.join(' ') : String(value ?? '')
  return text.toLowerCase().includes(String(search).toLowerCase())
}
```

## Installation

Requirements: **Node.js 22.12 or newer**, npm, and a MongoDB database (Atlas or a local replica set).

```bash
git clone https://github.com/Advanced-Computer-Lab-2026/Hansi-Flick.git
cd Hansi-Flick
cp .env.example .env    # fill in MONGO_URI, MONGO_DB=acl_<yourname>, JWT_SECRET (see the comments)
npm install             # installs the client and the server (npm workspaces)
npm run seed            # fills your database with test data
npm run dev             # client on http://localhost:5173, API on http://localhost:5001
```

Optional settings in `.env`: SMTP for real emails, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` for calendar sync, and `VITE_DEV_TOOLS=true` to show the development "Switch role" menu.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the client and the API together |
| `npm run seed` | Clears the database in `MONGO_DB` and refills it with test data |
| `npm run seed:eval` | Evaluation data only (runs only on `acl_eval`) |
| `npm run lint` | Lints the client and the server |
| `npm run format` | Formats every file with Prettier |

## API reference

All routes are under `/api`, return JSON as `{ success, data, message }`, and (except login and password reset) need the auth cookie set by `POST /api/auth/login`.

| Method | Route | Who | What it does |
|---|---|---|---|
| `POST` | `/api/auth/login` | Everyone | Log in with `{ email, password }`; sets the httpOnly auth cookie |
| `POST` | `/api/auth/reset-password-request` | Everyone | Email a password-reset code |
| `GET` | `/api/students` | Coordinator, Admin | All students with workflow status and blocking step (reqs 6-8) |
| `GET` | `/api/schedules/me?term=` | Students | My weekly schedule for a term (reqs 31-33) |
| `GET` | `/api/schedules/me/swap-groups` | Normal student | Study groups I could swap into (req 34) |
| `POST` | `/api/my-slot-change-requests` | Advising student | Request a slot or tutorial-and-lab change (req 40) |
| `POST` | `/api/slot-change-requests/:id/decision` | Advisor, Coordinator | Approve or reject a slot change (req 48) |
| `GET` | `/api/me/wallet` | Advising student | Wallet balance and transactions (req 89) |
| `POST` | `/api/extra-hours-payments/requests/:id/pay-now` | Advising student | Pay by `{ method: 'wallet' \| 'gateway', gatewayOutcome? }` (req 91) |
| `POST` | `/api/extra-hours-payments/requests/:id/defer` | Advising student | Add the amount to the next installment with `{ confirm: true }` (req 92) |
| `GET` | `/api/extra-hours-payments/payments/:id/receipt/pdf` | Advising student | Download a receipt or deferral confirmation (req 94) |
| `GET` | `/api/financial-records` | Coordinator, Admin | Extra-hours financial records (req 98) |
| `POST` | `/api/financial-records/:id/reverse` | Coordinator, Admin | Refund a paid charge or cancel a deferred one (req 102) |
| `GET` | `/api/pending-work` | Coordinator | Pending-work dashboard (req 122) |
| `GET` | `/api/calendar-sync` | Students | Connection status and the events that would be synced (req 116) |

## Tests

**Postman.** Every feature has a Postman collection in `docs/postman/` or `postman/` (40 collections, 1,501 assertions, all passing at release). Run one with Newman against a seeded development database:

```bash
npx newman run docs/postman/arwa-refunds.postman_collection.json \
  --env-var baseUrl=http://localhost:5001/api --global-var baseUrl=http://localhost:5001/api
```

| Collection | What it tests | Assertions |
|---|---|---|
| `arwa-auth` | Login, logout, wrong passwords, password reset | 12 |
| `abdelrahman-students` | Student list, search fields, account activation | 10 |
| `goda-schedules` | Weekly schedule, days off, access rules | 13 |
| `goda-slot-assignment` | Assigning lecture, tutorial and lab groups with clash checks | 21 |
| `layal-schedule-builder` | Building, saving and validating an advising draft | 25 |
| `mohy-requirement-70` | Eligible courses: prerequisites, seasons, electives | 105 |
| `yassingalaby-extra-hours` | Extra-hours limits, submission, withdrawal, decisions | 37 |
| `arwa-refunds` | Refunds, cancellations, double-refund protection, roles | 36 |
| `graduation-plans` | Graduation plans and exit exams end to end | 31 |
| `goda-calendar-sync` | Calendar preview, connection and sync rules | 18 |
| `nour-notifications` | Listing, paging and marking notifications as read | 15 |

**Server tests.** 605 tests with Node's built-in runner cover validation, services and HTTP handlers. Tests that need a database use a MongoDB replica set:

```bash
cd server
TEST_MONGO_URI="mongodb://localhost:27027/?directConnection=true" node --test $(find . -name "*.test.js" -not -path "*/node_modules/*")
```

## How to use

1. Run `npm run seed` (or `npm run seed:eval` on `acl_eval`) and `npm run dev`, then open http://localhost:5173.
2. Log in with one of the seeded accounts. Every seeded password is `Password123`.

| Role | Email |
|---|---|
| Administrator | hoda.mansour@guc.edu.eg |
| Coordinator | tarek.nabil@guc.edu.eg |
| Advisor | rania.fathy@guc.edu.eg |
| Advising student | ahmed.hossam@student.guc.edu.eg |
| Normal student | farida.ashraf@student.guc.edu.eg |

3. The sidebar shows only the pages your role can open; Ctrl+K searches them.

## Contribute

The project is not finished, and help is welcome; see the open items under [Build status](#build-status). To contribute:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) (ownership, conventions, design rules).
2. Branch from `dev` as `feature/<name>-<feature>`; never commit to `main` or `dev` directly, never force-push or rebase shared branches.
3. Make at least one commit per requirement, prefixed with `[Req N]`.
4. Run `npm run lint`, `npm run format` and your feature's Postman collection, then open a pull request to `dev` describing what you changed and how you tested it.
5. Shared files (constants, models, shared components) change only through their own reviewed pull request.

## Credits

- [MongoDB](https://www.mongodb.com/docs/), [Mongoose](https://mongoosejs.com/docs/), [Express](https://expressjs.com/), [React](https://react.dev/) and [Vite](https://vite.dev/guide/) documentation.
- [shadcn/ui](https://ui.shadcn.com/), [Radix UI](https://www.radix-ui.com/), [Tailwind CSS](https://tailwindcss.com/docs) and [TanStack Table](https://tanstack.com/table/latest) documentation.
- [React Hook Form](https://react-hook-form.com/) and [Zod](https://zod.dev/) documentation.
- [PDFKit](https://pdfkit.org/), [Nodemailer](https://nodemailer.com/) and the [Google Calendar API](https://developers.google.com/calendar/api/guides/overview) guides.
- [Postman learning center](https://learning.postman.com/docs/) and [Newman](https://learning.postman.com/docs/collections/using-newman-cli/command-line-integration-with-newman/).
- The course staff's requirements sheet and curriculum, and the GUC transcript layout.
- AI assistance (Claude) was used for parts of the code and documentation; every change was reviewed by a team member.

## License

This is a university course project and the repository has no license file yet, so all rights to the team's own code are reserved. Third-party packages keep their own licenses:

- **MIT:** React, Express, Mongoose, Vite, Tailwind CSS, shadcn/ui, Radix UI, TanStack Table, React Hook Form, Zod, sonner, PDFKit, jsonwebtoken, Axios, date-fns.
- **MIT-0:** Nodemailer. **ISC:** lucide-react. **BSD-3-Clause:** bcryptjs.
- **SIL Open Font License 1.1:** the Fraunces, IBM Plex Sans and IBM Plex Mono fonts.
- **Apache 2.0:** the Google Calendar API is used under the [Google APIs Terms of Service](https://developers.google.com/terms); Google's client libraries and samples are Apache 2.0.
