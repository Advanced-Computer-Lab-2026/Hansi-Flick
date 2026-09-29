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

Don't add another UI library, CSS framework, state manager, or HTTP client. If you think you need a new dependency, ask Goda first.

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

You only edit your own files:
- `client/src/pages/<module>/**`
- `server/routes/<module>.routes.js`
- `server/controllers/<module>.controller.js`
- `server/services/<module>.service.js` (optional)
- `server/seed/modules/<your-name>.js`

### Shared files: don't edit, ask Goda

- `server/models/**`
- `server/constants/**` and `client/src/constants/**`
- `server/middleware/**`
- `server/app.js`, `server/server.js`, `server/config/**`
- `server/seed/base.js`, `server/seed/index.js`
- `client/src/components/**` (shared components, including `components/ui`)
- `client/src/layout/**`, `client/src/router/**`, `client/src/lib/**`, `client/src/context/**`
- `client/src/styles/**` (theme)
- Config files (`vite`, `tailwind`, `eslint`, `prettier`) and every `package.json`

If your feature needs a change to a shared file (a new model field, a new shared component, a new dependency), message Goda instead of changing it. Don't work around it by copying a model or component into your own folder.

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

---

## Design rules

The approved visual direction is "Ledger" (reference: the example pages in `client/src/pages/_examples`).

- Build pages only from shared components and theme tokens.
- **No raw Tailwind colors** (`bg-blue-500`, `text-gray-700`), no hex values, no arbitrary values (`w-[347px]`), no inline styles.
- Don't create your own tables, dialogs, badges, or page headers; use the shared ones.
- Every page follows one of the example patterns: list page, Student Workspace (details with tabs), form dialog/sheet, or weekly calendar.
- Every page has a `PageHeader` with breadcrumbs (never rely on the browser back button), loading skeletons, an `EmptyState`, and a toast after every action.
- Destructive actions use `ConfirmDialog` and say what will happen.
- When an action isn't allowed, show why (e.g. "Deadline passed") instead of silently hiding it.
- Headings use `font-display`; course codes, student IDs, and times use `font-mono`.
- Copy is sentence case. No "successfully", no exclamation marks.

---

## Git workflow

1. Pull `dev`, then create your branch from it: `feature/<name>-<feature>` (e.g. `feature/layal-offerings`).
2. **One commit per requirement**, formatted `[Req 22] Create offering with slots`. No one-line or cosmetic commits; the course requires at least 3 meaningful commits per person per sprint, and TAs check.
3. **Push your branch every day**, even if the feature isn't finished.
4. Pull `dev` every morning and merge it into your branch.
5. When the feature is done (see below), open a PR to `dev`. Never push directly to `main` or `dev`.

**Never run** (and never let a tool run for you): `git push --force` / `-f`, `git reset --hard`, `git rebase`, `git switch -C`, `git branch -D`, `git clean -fd`, or anything that rewrites history or deletes work. If you're stuck with git, run `git status`, and ask in the group before trying anything risky.

### Definition of done

A feature is ready for a PR when:
1. It works end-to-end: frontend, backend, and database.
2. Its seed data is in `server/seed/modules/<your-name>.js`.
3. It has at least one Postman test for its main endpoint.
4. Only your own files changed.
5. It follows the design rules above.

---

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `MONGO_DB` to your own database name (`acl_<yourname>`), so running the seed never wipes anyone else's data. Only Goda seeds `acl_eval`.
3. `npm install`, then `npm run dev` from the root starts the client and server.
4. `npm run seed` resets and fills your database.
5. In development, log in as any role using the role switcher in the top bar (or `POST /api/dev/login-as/:role`).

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
