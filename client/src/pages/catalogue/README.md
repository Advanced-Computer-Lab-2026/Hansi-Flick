# Course catalogue — 7amo

Implements requirements 18–21 and 128 using the existing Course model, theme and shared UI. Sign in as an administrator and open `/courses`.

## API

All endpoints require an active administrator session in the httpOnly auth cookie.

| Method | Endpoint | Behaviour |
| --- | --- | --- |
| GET | `/api/courses` | List courses with prerequisite code/name |
| GET | `/api/courses/:id` | Course details |
| POST | `/api/courses` | Create a validated course |
| PATCH | `/api/courses/:id` | Update supplied fields through document save |
| DELETE | `/api/courses/:id` | Delete when no offering, academic record, schedule, template or prerequisite references it |
| POST | `/api/courses/import/preview` | Validate `{ "csv": "..." }`, return line/code/name/action; no writes |
| POST | `/api/courses/import` | Revalidate and atomically create/update all rows |

Faculty is MET, the shared faculty for CSEN and DMET; the existing model stores major and recommended semester in `curriculum`. No shared files or dependencies were changed.

## CSV

Download the template in the import dialog. Required headers:

```csv
code,name,creditHours,courseType,faculty,major,recommendedSemester,offeringSeasons,prerequisites
CSEN 999,Example elective,3,elective,MET,CSEN;DMET,,winter;spring,
```

- Types: `core`, `elective`, `huma`; faculty: `MET`; majors: `CSEN`, `DMET`; seasons: `winter`, `spring`, `summer`.
- Multiple values use semicolons. For different semesters per major, use `CSEN;DMET` and `7;5`. A single semester applies to every listed major. Electives may leave semester empty.
- Prerequisites are course codes separated by semicolons. They may reference courses later in the same file. Empty prerequisites clear them on update.
- Optional `lectureHours`, `tutorialHours`, `labHours` columns preserve existing values when omitted and default to zero for new courses.
- Codes are matched without case differences and with the model's whitespace normalization. Duplicate codes within a file, unknown prerequisites and cycles are rejected.
- Quoted commas, escaped quotes, multiline quoted values, CRLF and UTF-8 BOM are supported. Unknown/duplicate headers and malformed CSV are rejected.
- Limits: 50 KB and 500 courses. Every error is reported against its CSV starting line. Validation failure writes nothing. MongoDB transactions also roll back runtime failures; use Atlas or a replica set.

## Verification

Import `docs/postman/catalogue.postman_collection.json` into Postman and run the collection in order against your own development database. It logs in using the development role endpoint, creates a uniquely named test course, tests CRUD, verifies preview and invalid imports do not write, repeats an import without duplication, and deletes the test course. Do not run it against the evaluation database.

Run `npm run lint` and `npm run build -w client`. Extra demo seed courses are in `server/seed/modules/7amo.js`; use the team's normal seed command only when intending to reset your own database.
