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

| Owner | Module | Feature branches | Reqs |
|---|---|---|---|
| Goda | templates, schedules | `templates`, `my-schedule`, `swap-groups` | 28–34, 49 |
| Layal | terms, offerings | `terms`, `offerings` | 16, 17, 22, 23, 25–27 |
| Abdelrahman | students | `student-directory`, `account-activation`, `advisor-student-list` | 6–10, 50–53 |
| Mohy | student-workspace | `academic-history`, `transcript`, `workspace-advising-tabs` | 54–56, 58, 61 |
| Arwa | auth (+ email service) | `login-logout`, `password-reset` | 1–3 |
| 7amo | catalogue | `catalogue`, `catalogue-csv-import` | 18–21, 128 |
| Adham | advisors | `advisor-management`, `advisor-assignment` | 11–14 |
| Nour | profile, notifications | `profile`, `notifications` | 4, 5 |
| Galaby | student-self | `my-advisor`, `preferences`, `wallet` | 15, 57, 89 |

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
