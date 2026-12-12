# Contributing

How we work in this repo. These rules apply to everyone, and to any tool you use to write code. If you use an AI coding assistant, point it at this file and make sure what it produces follows these rules; you're responsible for every line you commit.

Project: University Schedule Management System, GUC Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026.

Source documents are in `/docs`:
- `docs/ACL_Course_Information.pdf`: course rules, deadlines, grading.
- `docs/University_Scheduling_Requirements.xlsx`: every requirement (Functional Requirements sheet), UI/UX grading, the MET/DMET curriculum, and the evaluation DB minimum.

Before implementing a requirement, read its full row in the sheet, including the "Extra comments / Advising rules you MUST follow" column. There are no partial marks: a requirement only counts if it works on the frontend, backend, and database.

---

## Stack (fixed)

| Layer | Choice |
|---|---|
| Frontend | React + Vite, JavaScript (no TypeScript) |
| UI | shadcn/ui + Tailwind, TanStack Table, react-hook-form + zod, Framer Motion, Sonner (toasts), cmdk (command palette), lucide-react (icons) |
| Backend | Node + Express, Nodemon in development |
| Database | MongoDB Atlas via Mongoose |
| HTTP | Axios, through the shared instance in `client/src/lib/api.js` |
| Auth | JWT in an httpOnly cookie |
| Testing | Postman |

Don't add another UI library, CSS framework, state manager, or HTTP client; those are what make pages look and behave differently. Any other package is fine: name it and say why in your PR description.

---

## Who owns what

Sprint 2 (deadline Sat Nov 21, 11:59 pm). Each owner keeps their Sprint 1 module and requirements too.

| Owner | Sprint 2 feature branches | Sprint 2 reqs | Sprint 1 module (reqs) |
|---|---|---|---|
| Goda | `swap-requests`, `slot-assignment`, `slot-change-review`, `calendar-sync` | 35–39, 47, 48, 75–78, 116 | templates, schedules (28–34, 49) |
| Layal | `offerings-duplicate`, `schedule-builder`, `schedule-processing` | 24, 71–74, 79–82 | terms, offerings (16, 17, 22, 23, 25–27) |
| Abdelrahman | `slot-change-requests`, `pending-dashboard`, `activity-history` | 43–46, 122–126 | students (6–10, 50–53) |
| Mohy | `advising-details`, `bachelor-project`, `draft-schedule`, `mandatory-removal` | 59, 60, 62–70 | student-workspace (54–56, 58, 61) |
| 7amo | `graduation-plans`, `exit-exams` | 103–115 | catalogue (18–21, 128) |
| Arwa | `financial-records`, `refunds` | 98–102, 127 | auth, email service (1–3) |
| Nour | `my-slot-change-requests`, `notifications-sprint2` | 40–42, 117–121 | profile, notifications (4, 5) |
| Adham | `extra-hours-payments`, `payment-receipts` | 88, 90–95, 97 | advisors (11–14) |
| Galaby | `extra-hours-requests` | 83–87, 96 | student-self (15, 57, 89) |

Your own files are yours to organize however you like:
- `client/src/pages/<module>/**` (including components used only by your pages)
- `server/routes/<module>.routes.js`
- `server/controllers/<module>.controller.js`
- `server/services/<module>.service.js` (optional)
- `server/seed/modules/<your-name>.js`

Your page files and route file already exist as placeholders naming you; replace their contents. Two services are owned too, and others already call them, so keep their signatures: `server/services/email.service.js` (Arwa: `sendEmail(to, subject, html)`) and `server/services/workflow.service.js` (Abdelrahman: `getWorkflowStatus(student)`).

How you build your feature is your call: controller structure, validation approach, page layout within the design patterns below, and helper code. The rules in this file cover only what has to match across modules. Don't edit another member's module files; message them instead.

### Shared files: change them through a reviewed PR

- `server/models/**`
- `server/constants/**` and `client/src/constants/**`
- `server/middleware/**`
- `server/app.js`, `server/server.js`, `server/config/**`, `server/utils/**`
- `server/seed/base.js`, `server/seed/index.js`, `server/seed/data/**`
- `client/src/components/**` (shared components, including `components/ui`)
- `client/src/layout/**`, `client/src/router/**` (a new page means a line in `router/pages.js`), `client/src/lib/**`, `client/src/context/**`
- `client/src/styles/**` (theme)
- Config files (`vite`, `tailwind`, `eslint`, `prettier`) and every `package.json`

Everyone depends on these, so changes go through review, but you make them yourself. If your feature needs a new model field, constant, shared component, or dependency:
1. Make the change in a small separate PR to `dev` (not buried in your feature PR), so it lands early and others can use it.
2. Keep it additive where you can: add fields and values rather than renaming or removing ones others may use.
3. Goda reviews and merges it. Changes that affect someone else's module get that person tagged too.

Don't work around a shared file by copying a model or component into your own folder.

### Sprint 2 shared models and functions

Every Sprint 2 model is already on `dev`, so nobody waits for anyone. Each model file names its owner. Fields that only the owner uses are theirs to change through their own PR; the rules below are fixed because other members build on them.

- **Requests** (`SwapRequest`, `SlotChangeRequest`, `MandatoryRemovalRequest`, `ExtraHoursRequest`, `ExitExamRequest`, `GraduationPlan`, `Payment`) all have `decidedBy`, `decidedAt`, `responseNote` and a `history` list. Change a status with `request.changeStatus(status, req.user, note)` (pass the field name as the fourth argument when it isn't `status`), then `save()`, so the history is always complete.
- **Extra hours:** an `ExtraHoursRequest` has two statuses: `decision` (Galaby) and `settlementStatus` (Adham, Arwa). Prices are saved on each line when the request is submitted; totals are worked out on save. Each pay-now attempt and each deferred charge is one `Payment`; a retry is a new `Payment`. A deferred charge's `installmentTerm` is the next term.
- **References:** `await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST)` from `server/utils/next-reference.js` gives `EH-0001`, `EH-0002`, ... (`DEF-` for deferred charges).
- **Activity history:** processing and reopening a schedule call `recordScheduleActivity({ schedule, action, staff: req.user, reason })` from `server/services/schedule-activity.service.js`. It saves a copy of the staff member's name, email and role.
- **Notifications:** whoever owns an event sends it with `notify(user, NOTIFICATION_TYPES.X, message, { link })` from `server/services/notification.service.js` (Nour's), at the moment it happens. Use the existing `NOTIFICATION_TYPES`.
- **Statuses and fixed values** are in the constants (`SWAP_REQUEST_STATUS`, `SLOT_CHANGE_STATUS`, `REQUEST_DECISION`, `EXTRA_HOURS_DECISION`, `SETTLEMENT_STATUS`, `PAYMENT_STATUS`, `EXTRA_HOUR_PRICES`, ...) with their `_LABELS`.

### Sprint 3 extra features (deadline Thu Dec 10, 11:59 pm)

| Owner | Features | Branches | Commit prefix |
|---|---|---|---|
| Goda | Shared models and free-time service; 3 Advising appointments; 4 Auto-scheduler | `feature/goda-ms3-*` | `[MS3 Shared]`, `[MS3 Appointments]`, `[MS3 Auto-scheduler]` |
| Layal | 2 Make-up session planner (with free rooms) | `feature/layal-make-up` | `[MS3 Make-up]` |
| Mohy | Academic projection service; 1 What-if planner; 5 Probation recovery plan | `feature/mohy-what-if`, `feature/mohy-recovery` | `[MS3 What-if]`, `[MS3 Recovery]` |

The extra features have no requirement numbers, so their commits use the prefixes above instead of `[Req N]`. Everything else in this file still applies.

- **Models** (on `dev` before anyone starts): `MakeUpSession` (Layal), `AdvisorAvailability` and `Appointment` (Goda), `RecoveryPlan` (Mohy). All three request-like models use the request plugin, so change their status with `changeStatus()` and give a `cancelReason` when cancelling. References: `MU-`, `AP-`, `RP-`.
- **Free time** (`server/services/free-time.service.js`, Goda): the one place that knows when students are busy (classes, including odd/even weeks, scheduled make-up sessions and booked appointments). Use `findGroupFreeTimes`, `findFreeRooms`, `getStudentClashes` and `getBusyTimes` instead of writing your own clash checks. Dates are Cairo calendar days, `"YYYY-MM-DD"`.
- **Academic projection** (`server/services/academic-projection.service.js`, Mohy): projected GPA, probation, allowance and bachelor eligibility. It calls the existing `getProbation`, `getAllowance`, `getBachelorEligibility` and `getCreditAllowance`; never copy that logic.
- **Notifications:** the new `NOTIFICATION_TYPES` (`MAKE_UP_*`, `APPOINTMENT_*`, `RECOVERY_PLAN_*`) already have titles in `notify()`.

---

## Conventions

- **Variables, functions, DB fields:** camelCase (`studentId`, `maxCapacity`).
- **React components and Mongoose models:** PascalCase (`CourseOfferingsPage`, `CourseOffering`).
- **File names:** components `PascalCase.jsx`; everything else `kebab-case.js` (`offerings.routes.js`).
- **API URLs:** kebab-case, plural, Mongo `_id` in the path: `GET /api/course-offerings/:id`.
- **Frontend routes:** same style: `/course-offerings`, `/students/:id`.
- **API responses** always go through the `respond` helper:
  - success: `{ "success": true, "data": ..., "message": "..." }`
  - error: `{ "success": false, "message": "...", "errors": [...] }`
- **Fixed values** (roles, statuses, seasons, slot types, etc.) come from the constants files. Write `ROLES.COORDINATOR`, never `"coordinator"`.
- **Business rules live on the backend.** Validate on the server even if the frontend also validates.
- **Errors:** in controllers and services, `throw new AppError(409, 'Deadline passed')`. Express 5 passes it to the shared error handler, which sends the standard error shape; no try/catch needed.
- **Protecting endpoints:** `router.post('/', authenticate, requireRole(ROLES.ADMINISTRATOR), createTerm)`. The logged-in user is `req.user`.
- **Saving documents:** rules that compare fields (email domain per role, start before end, capacity, grade per status) run on `doc.save()`, not on `updateOne`/`findByIdAndUpdate`. Load, change, `save()`. The one exception is `Slot.assignedCount`; see `slot.model.js`.
- **Client imports** use `@/` for `client/src`: `import DataTable from '@/components/DataTable'`. Call the API through `api` from `@/lib/api`; it returns the response body, so `const { data } = await api.get('/terms')`.

---

## Design rules

The approved visual direction is "Ledger". To see every shared component working, run the app and open **Switch role → Component examples** (`/dev/components`, development only). Each component file in `client/src/components` starts with a usage example to copy.

- Build pages from shared components and theme tokens. Page-specific components are welcome in your own folder, as long as they're built from those same pieces.
- Colors come from theme tokens only: `bg-background`, `bg-card`, `text-muted-foreground`, `text-primary`, status pairs like `bg-warning text-warning-foreground`, and course colors `bg-course-1` … `bg-course-5` (all defined in `client/src/styles/theme.css`, light and dark).
- **No raw Tailwind colors** (`bg-blue-500`, `text-gray-700`), no hex values, no arbitrary values (`w-[347px]`), no inline styles.
- Don't create your own tables, dialogs, badges, or page headers; use the shared ones. If a shared one can't do what you need, extend it through a shared-file PR.
- Every page follows one of these patterns: list page (`DataTable`), details with underline tabs (like the Student Workspace), form dialog/sheet, or weekly calendar (`WeekCalendar`).
- Every page has a `PageHeader` with breadcrumbs (never rely on the browser back button), loading skeletons, an `EmptyState`, and a toast after every action.
- Destructive actions use `ConfirmDialog` and say what will happen. This includes removing an item from a form or list (a meeting, an instructor, a ranked choice), even before saving.
- When an action isn't allowed, show why (e.g. "Deadline passed") instead of silently hiding it.
- Headings use `font-display`; course codes, student IDs, and times use `font-mono`.
- Times are stored as 24-hour `HH:mm` but always shown in 12-hour form through `formatTime` / `formatTimeRange` from the constants (`1:45 PM`, `8:15 AM–9:45 AM`).
- Copy is sentence case. No "successfully", no exclamation marks.

---

## Git workflow

1. Pull `dev`, then create your branch from it: `feature/<name>-<feature>` (e.g. `feature/layal-offerings`).
2. **At least one commit per requirement**, each prefixed with its requirement: `[Req 22] Create offering with slots`. Split big requirements into several meaningful commits (e.g. backend, then frontend). No one-line or cosmetic commits; the course requires at least 3 meaningful commits per person per sprint, and TAs check.
3. **Push your branch every day**, even if the feature isn't finished.
4. Pull `dev` every morning and merge it into your branch.
5. When the feature is done (see below), open a PR to `dev`. Never push directly to `main` or `dev`.

**Never run** (and never let a tool run for you): `git push --force` / `-f`, `git reset --hard`, `git rebase`, `git switch -C`, `git branch -D`, `git clean -fd`, or anything that rewrites history or deletes work. If you're stuck with git, run `git status`, and ask in the group before trying anything risky.

### Definition of done

A feature is ready for a PR when:
1. It works end-to-end: frontend, backend, and database.
2. Its seed data is in `server/seed/modules/<your-name>.js`.
3. It has at least one Postman test for its main endpoint.
4. Only your own files changed (shared-file changes go in their own PR, see above).
5. It follows the design rules above.

---

## Local setup

You need Node 22.12 or newer (`node -v`) and Git.

1. Copy `.env.example` to `.env` in the repo root (next to `.env.example`). Never commit it.
2. In `.env`:
   - `MONGO_URI`: your own database login. Goda sends it to you privately; don't share it, and never put it in a file that's committed.
   - `MONGO_DB`: the database name Goda sends with your login (e.g. `acl_layal`). It must match exactly: your login can only use that one database, so your seed never touches anyone else's data. Only Goda seeds `acl_eval` (`npm run seed:eval`).
   - `JWT_SECRET`: any long random text.
3. `npm install`, then `npm run dev` from the root. The client runs on http://localhost:5173 and the API on port 5001 (not 5000, which macOS uses for AirPlay).
4. `npm run seed` resets and fills your database. It refuses any database not named `acl_<name>`.
5. In development, log in as any role with the buttons under the login form or **Switch role** in the top bar (or `POST /api/dev/login-as/:role` in Postman). Every seeded user's password is `Password123`.

---

## Communication and dates

- Project chat: WhatsApp. If you're blocked for more than a few hours, say so there right away.
- Weekly meeting: Wednesdays, online.
- Send Goda your commit hashes the day before each Thursday report.
- Save your AI chatlogs as you go; they're submitted for marks.

| Date | Milestone |
|---|---|
| Sat Oct 3 | Your backend endpoints done |
| Mon Oct 5 | All features merged into `dev` |
| Tue Oct 6 | Team complaint deadline |
| Wed Oct 7 | Full requirement walkthrough |
| Sat Oct 10, 11:59 pm | Sprint 1 deadline |
| Thu Nov 5, Nov 12, Nov 19 | Sprint 2 reports 3, 4 and 5 |
| Sat Nov 21, 11:59 pm | Sprint 2 deadline (merge a few days before) |
