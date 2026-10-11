# Requirement 56: displayed transcript PDF

`GET /api/students/:id/transcripts/pdf?academicYear=YYYY/YYYY&revision=…`
uses the same authenticated role and ownership checks and complete data preparation
as requirement 55. The revision comes from the displayed transcript response.
Changes to identity, catalogue details, grades, statuses or attempts require a
refresh (JSON 409); the endpoint never accepts client academic records.

The PDF contains every attempt, including records beyond the table's pagination
or search, all applicable result sections, the student identity, selected year,
repeated headers and page numbers. Null grades remain “Not graded”. Files are
generated in memory and served as private, non-cacheable attachments.

The browser uses the shared Axios client in Blob mode, checks the content type
and PDF signature, decodes JSON errors, locks duplicate clicks and revokes its
object URL. Changing the year, student or refreshing cancels the previous export.
The displayed student's identity also updates when refreshing transcript data.

## Separate shared-file review

Per CONTRIBUTING.md, submit these changes as a small separate PR to `dev` for
Goda's review before the feature PR:

These shared changes are isolated in commit `13dca2f` on the current branch.
No shared-file PR has been published or merged.

- `server/package.json` and `package-lock.json`: PDFKit generates real PDFs;
  bidi-js orders mixed-direction Unicode text; fontkit checks embedded font
  coverage so unsupported characters produce an explicit error rather than loss.
- `server/utils/respond.js`: additive `respond.attachment` sends binary files,
  retaining the normal JSON error helper. Existing callers are unchanged.

The feature code, licensed DejaVu font assets, seed fixtures, collection and
focused tests belong in the requirement 56 feature changes. No branch change,
merge or cherry-pick is needed to review the two groups separately.

## Focused verification

Run only the following tests, not a broad test discovery command:

```sh
node --test server/controllers/transcripts.test.js server/controllers/transcript-download.test.js server/seed/modules/mohy-transcript-pdf.test.js
npm run build -w client
```

To save actual PDF samples and their authoritative displayed JSON for inspection,
set `TRANSCRIPT_PDF_QA_DIR` to a temporary private directory when running those tests.
Render PDFs with Poppler and compare the extracted content with the JSON, including
each status, null grade and separate attempt. The long-text sample has 56 attempts
and forces both frontend pagination and multiple PDF pages.

For live Postman checks, use any seeded development database; the collection looks
up the fixture IDs itself. On a database seeded before the fixtures existed, run the
additive fixture command. The session preparation command is optional and enables
the expired, inactive and deleted session checks; no database reset is used:

```sh
node server/seed/modules/mohy.js --transcripts
node server/seed/modules/mohy-transcript-postman.js http://localhost:5001/api
```

Import `docs/postman/mohy-requirement-56.postman_collection.json` (and, optionally, the
temporary environment printed by preparation). It covers student ownership, Advisor and
Coordinator access, denied roles, expired/missing/inactive/deleted sessions,
invalid student IDs/years/revisions, stale revisions, empty history, PDF signatures,
attachment headers, no-store responses and JSON errors. It never edits academic records.

Browser checks should include rapid year and student changes during loading and
generation, repeated clicks, empty history, retry after generation/session errors,
HTML error responses, stale revisions followed by refresh, safe filenames and URL
cleanup. Compare downloaded PDFs with all displayed table pages and result sections.

## Verification performed

- 23 focused Node tests: requirement 55 reads, requirement 56 authorization and
  generation, Blob handling and additive fixture validation/idempotence.
- Live requirement 56 Postman collection: 38 requests, 84 assertions, zero failures
  with fresh temporary session fixtures, against this branch's API and `acl_mohy`.
- Chrome: actual student, Advisor and Coordinator downloads from database records;
  controlled failures and delays for duplicate clicks, stale revisions, HTML errors,
  retry, rapid year changes, navigation between students, empty history and URL cleanup.
- PDF rendering and visual inspection: two-page result-category samples and a
  14-page Unicode/long-text sample with all 56 attempts. Extracted identity, year,
  statuses, null grades, result sections and page numbers matched the displayed data;
  page bounds were checked for clipping.
- Changed JavaScript passed ESLint and Prettier; `git diff --check` and the frontend
  production build passed. The build reports its existing large-bundle warning.

## Limits

Requirement 55 is available on this branch; there is no missing implementation
dependency. The embedded font covers Latin accents, Greek, Cyrillic, Hebrew and
Arabic. Unsupported glyphs produce JSON 422 with an explanation. A single attempt
too tall to fit on one readable page also produces JSON 422 instead of splitting,
clipping or dropping the record. No GPA, earned-credit, certification, signature
or seal is added.
