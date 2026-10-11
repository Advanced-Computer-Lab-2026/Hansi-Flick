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

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the client and the API together |
| `npm run seed` | Clears the database in `MONGO_DB` and refills it with test data |
| `npm run lint` | Checks client and server code |
| `npm run format` | Formats every file with Prettier |

## Branches

- `main`: evaluated version. Protected; changes arrive only by pull request.
- `dev`: integration branch. Protected; feature branches merge here by pull request.
- `feature/<name>-<feature>`: one per feature, branched from `dev`.

Never force-push, rebase or reset shared branches. See [CONTRIBUTING.md](CONTRIBUTING.md#git-workflow).
