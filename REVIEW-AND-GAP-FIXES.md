# UCRSM Review and Gap Fixes — 12 December 2026

Scope: full frontend/backend review using the project's own gap-audit tooling,
plus endpoint cross-checks and the complete test suite. All numbers below were
produced by the tools in this repository on the delivered tree.

## Review result (before fixes)

| Check | Result |
| --- | --- |
| `scripts/audit_menu_gaps.js` (all 17 HTML pages) | 0 untranslated strings, 0 key issues |
| `scripts/audit_js_dynamic_gaps.js` | 0 strong gaps, 0 t() key issues, 87 weak "review manually" items |
| `scripts/check_at_keys.js` | all at() keys ship en/om/am |
| Frontend fetch() calls vs backend routes (104 unique calls) | every call has a backend route — no missing endpoints |
| Sidebar `data-page` wiring vs `<section>` ids (index.html) | every menu item has a target section |
| `npm test` | 363/364 pass; 1 failure = `postgres-connection-test.cjs` (needs a live PostgreSQL; environmental, not a code gap) |

The 87 weak gaps were reviewed one by one: all are probe artifacts (HTTP headers,
locale codes such as `en-GB`, CSS selectors, element ids, grade letters) whose
joined runtime forms are covered by PHRASES/PHRASE_PATTERNS. None is user-visible.

## Real gaps found and fixed

### 1. Mojibake separator in the Grade Review screen — `frontend/script.js:2013`

The "Course teaching assignments" heading rendered its term suffix as
``Course teaching assignments ? 2026/2027 Semester I`` — a literal `? ` where
the sibling "Gradebook controls" heading uses the middle-dot separator ` · `.
Fixed to ` · `; a regression test now forbids the `` ` ? ${ `` shape in all
frontend JavaScript.

### 2. Four user-visible strings never translated (om and am) — new PHRASES entries

These live only inside nested template literals, which the existing auditor
never probed (see gap 4):

| String | Afaan Oromoo | Amharic |
| --- | --- | --- |
| Gradebook controls | Too'annoo galchiinsa qabxiilee | የውጤት መላክ መቆጣጠሪያ |
| Course teaching assignments | Ramadama koorsii barsiisootaaf | የኮርስ አስተማሪ ምደባዎች |
| Supporting document on file — download restricted | Sanadaa deeggaraa jira — buusuu dhorkame | የደጋፊ ሰነድ አለ — ማውረድ ታግዟል |
| Review pending — registrar decision | Ilaalcha eegama — murtii Waajjira Galmee | ክለሳ በመጠበቅ ላይ — የሬጅስትራር ውሳኔ |

Vocabulary follows existing dictionary entries (`ramadaman` = assigned,
`Waajjira Galmee` = registrar, `Sanadaa deeggaraa` = supporting document,
`murtii`/`ውሳኔ` = decision).

### 3. Three parameterized strings never translated — new PHRASE_PATTERNS rules

- `Gradebook controls · <term>` and `Course teaching assignments · <term>`
  (heading composed with the active term on the Grade Review screen).
- `Username: <u>   Temporary password: <p>   (shown once; the student must
  change it at first sign-in)` — the staff/student account-creation notice
  rendered by `showUsers()`; whitespace-normalized before matching, exactly as
  the runtime translator does.

### 4. Auditor blind spot: nested templates — new `scripts/audit_nested_template_gaps.js`

`audit_js_dynamic_gaps.js` deliberately skips template literals nested inside
`${...}` expressions, and script.js composes most rendered HTML through nested
templates — so the gaps above were invisible to it. The new auditor parses each
frontend file with acorn, walks every TemplateLiteral (outer and nested),
strips markup the way the DOM splits text nodes, and probes each chunk in om
and am. Two documented skip rules keep the report clean:

- non-first literal arguments of `at(key, fallback...)` (the fallback is never
  rendered; `check_at_keys.js` guards the key itself), and
- composition-covered fragments (a chunk whose normalized text appears as a
  literal piece of some PHRASE_PATTERNS rule — extracted dynamically, so new
  rules cover their own fragments automatically).

Result on the delivered tree: **0 gaps** (it reported 62 before the fixes above,
including the 7 real ones).

### 5. Tooling / dependency hygiene

- `acorn` added to `package.json` dependencies (the new auditor needs it;
  `package-lock.json` updated).
- Regression tests added to `tests/jsDynamicI18nCoverage.test.js`:
  the four new phrases and three new pattern samples, a test that the
  nested-template auditor reports zero gaps, and the mojibake-separator guard.

## Review result (after fixes)

| Check | Result |
| --- | --- |
| `scripts/audit_menu_gaps.js` (all 17 pages) | 0 gaps |
| `scripts/audit_js_dynamic_gaps.js` | 0 strong gaps, 0 key issues |
| `scripts/check_at_keys.js` | all keys ship |
| `scripts/audit_nested_template_gaps.js` | 0 gaps |
| `npm test` | 365/366 pass |

The single remaining failure, `postgres-connection-test.cjs`, is a live-database
preflight: it expects `PGHOST`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` to point at a
running PostgreSQL instance. On a machine without the database it fails by
design (see `DATA-MIGRATION.md`). Run it where PostgreSQL is reachable.

## Second pass: backend / data-migration gaps (same day)

A live run against a real PostgreSQL 16 server (schema initialized, all
initializers run, 41 base tables created) plus a re-read of the cutover tooling
found a second family of gaps — this time in the production migration scripts,
not the frontend:

### 6. Staff notification tables were silently skipped by the data migration

The live PostgreSQL schema creates **41** tables, but
`migrate-mysql-to-postgres.cjs` and `verify-mysql-postgres-data.cjs` both listed
only 39: `staff_notifications` and `staff_notification_reads` — the tables
behind the staff bell (backend/notifications.js) — were missing. A cutover run
would have erased nothing but copied nothing either: every staff notification
sent from the MySQL era would have been silently dropped. Both scripts now
carry the full 41-table list (staff tables inserted after `notifications`,
before `courses`).

### 7. Migration preflight aborted on tables the MySQL source cannot have

The two staff notification tables were created on PostgreSQL only (they do not
exist in the 1-Dec-2026 MySQL dumps in `backups/`), so a hard
`MySQL source is missing table` abort would have stopped the real cutover
after fix 6. The preflight now tracks such tables (`absentOnSource`), copies
nothing for them, and says so in the output; the copy, identity-preservation
and count-verification loops all skip them, and the verifier compares them
against an empty source. A future MySQL-side deployment of the same feature is
handled automatically: once the table exists in MySQL, its rows are simply
migrated.

### 8. No regression coverage for the migration scripts themselves

`tests/migrationTableList.test.js` is new: it locks the 41-table list into both
scripts, asserts the two lists are identical, checks the foreign-key-safe
ordering (parents before children across 24 reference chains) and asserts the
preflight tolerance from fix 7 stays in place.

### 9. Runbook said 39 tables — now says 41

`DATA-MIGRATION.md` was updated everywhere (scope, preflight, cutover
expectation) and gained a note that older 39-table runs left the staff
notification tables behind, with the instruction to re-run the migration once
if PostgreSQL was already cut over with the old script.

### 10. `.env.example` documented every variable except `PORT`

Added the optional `PORT` entry (backend default stays 5000).

## Third pass: go-live hardening (same day, one mission at a time)

Each mission below was implemented and then validated in a live PostgreSQL 16
environment (full `npm test`, auditors, API smoke test against the running
backend) before the next one started.

### 11. Secrets rotated, production mode on (security, part 1)

- `REGISTRAR_PASSWORD` and `ACCOUNT_RECOVERY_CODE` replaced with strong random
  values (32-byte base64url). The old `admin@1010` registrar password and the
  old recovery code that were present in every copy of this archive must still
  be considered leaked: revoke the Gmail app password in the Google Account and
  never reuse them. `GMAIL_APP_PASSWORD` in `.env` is now a
  `ROTATE_ME_IN_GOOGLE_ACCOUNT...` placeholder until that rotation happens.
- The secret-bearing historical copies `.env.backup-*` (4 files) were deleted.
- `NODE_ENV=production` set. The local bootstrap administrator's hash was synced
  to the new password (the bootstrap in `backend/auth.js` only creates the
  account when the users table is empty).

### 12. Least-privilege database role (security, part 2)

`scripts/create-app-role.cjs` is new. It creates a dedicated `ucrsm_app` LOGIN
role (idempotent, `APP_ROLE_PASSWORD` env or auto-generated straight into
`.env`, never printed), grants USAGE/CREATE on schema public plus full DML on
all tables/sequences and default privileges for future ones, and - because the
application is self-migrating (its initializers run `ALTER TABLE` and
`CREATE OR REPLACE FUNCTION` on every boot) - transfers ownership of the schema
objects to the role (identity/serial sequences follow their tables
automatically and are skipped). Verified end-to-end: the whole backend boots,
371+ tests pass and the API smoke test passes with the application connected as
`ucrsm_app` instead of `postgres`. The setup surfaced two real PostgreSQL
behaviours: utility statements accept no bind parameters, and PG15+ keeps
schema `public` locked to `pg_database_owner` (the scratch-database test below
adopts ownership the same way).

### 13. Nightly backup routine with a proven restore drill

`scripts/backup-postgres.cjs` (`npm run backup-db`) dumps the database with
`pg_dump --format=custom` into `database-backups/postgres/`, refuses dumps
under 1 KB, prunes to `RETENTION` (default 14) copies, and locates the binary
on PATH, via `PG_DUMP_PATH`, or in the usual Windows installs. A restore drill
(`pg_restore --no-owner --no-privileges` into a scratch database) reproduced
all 41 tables and the data, and the drill database was dropped. Cron/Task
Scheduler lines are in the script header.

### 14. Teacher concurrency scenario proven on PostgreSQL

`tests/teacher-postgres-concurrency.test.js` ports the MySQL-era scenario that
first exposed the stale-submission bug (the one that timed out after 10 s on
MySQL in November) to PostgreSQL: the teacher's submission is paused exactly at
the courses `FOR UPDATE` lock while (1) the admin reassigns the course and
commits, then (2) the admin closes grade entry and commits - both times the
stale submission must be rejected with 403. Both scenarios PASS; the whole
test now finishes in under 200 ms. Two porting pitfalls were fixed on the way:
the test gate must consume exactly once (otherwise the admin's own FOR UPDATE
statement deadlocks on the gate), and the scratch database must be owned by
the app role on PG15+ (schema `public`). The test skips itself cleanly with an
explanation when no admin connection for the scratch database is available.
Added to `npm test`.

### 15. One-command cutover + a go-live checklist

`npm run migrate` and `npm run verify-data` wrap the two runbook commands.
`DATA-MIGRATION.md` gained a "Go-live hardening checklist" section that
sequences the role setup, secret rotation, production mode/proxy, backups and
the smoke test.

### 16. Safe repository cleanup tool

`scripts/clean-backups.cjs` lists the 92 historical `.bak`/`.backup-*`/
`.before-*` artifacts (1.82 MB) and removes them ONLY with `--apply`; the
default is a dry run. Not applied - deletion is left to the owner. Excluded on
purpose: `.git`, `node_modules`, `backups/`, `database-backups/`,
`backend/uploads/`, `tmp/`.

## Fourth pass: hardening completed and applied (12 December 2026)

Missions 11-16 above built the tooling. This pass closed what was still open:
the missing Content-Security-Policy, the DML-only target role, backup/regression
documentation, a re-run of every live validation, and actually applying the
repository cleanup that item 16 had left to the owner.

### 17. Content-Security-Policy shipped (was deliberately deferred)

`backend/server.js` now sends a CSP on every response:
`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'
'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src
'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self';
form-action 'self'`. `'unsafe-inline'` stays because 7 of the 17 pages use
inline `<script>` blocks and `onclick=` handlers; a survey verified NO page
references an external origin, so the policy is behaviour-neutral while still
blocking `<object>`/`<embed>`, framing, external base URIs and cross-origin
form posts. Escape hatch: `CSP_ENABLED=0` in `.env` (documented in
`.env.example`). Verified live: the header is present on served pages and the
14-check API smoke test passes with it enabled. `tests/securityHeaders.test.js`
(5 tests) locks the header set, the escape hatch and the same-origin-only
frontend survey; adding a CDN asset now fails a test instead of silently
breaking the CSP.

### 18. DML-only target role + full security guide

`scripts/create-app-role.sql` is the Model B target state: row-level DML on the
41 tables, sequence usage, default privileges for future tables, explicit
`REVOKE CREATE ON SCHEMA public` — no ownership. Probe-verified against a live
cluster with a scratch role: CREATE/DROP/ALTER all denied with `must be owner`
/ permission errors, SELECT and UPDATE work, exactly 41 tables granted.
`SECURITY-HARDENING.md` is new and documents the credential-rotation table
(registrar password, recovery code, Gmail app password, DB password — the
Gmail one still awaits its Google-side rotation), Model A (`create-app-role.cjs`,
ownership transfer, correct while the app self-migrates) vs Model B above, the
nginx HTTPS reverse-proxy config with the exact `TRUST_PROXY=1` conditions, the
session-cookie posture and remaining recommendations.

### 19. Backup routine: docs, regression tests, drill re-run

`BACKUPS.md` is new: scheduling lines, off-site copy step, the restore drill
(the one that was re-run live: **0 pg_restore errors, 41/41 tables, identical
row counts**) and the crucial distinction that `POST /api/restore` is a JSON
student-data import for an empty install, NOT disaster recovery. Two drill
gotchas that were verified against the live cluster are documented: restore as
the admin role (the app role has no CREATE on `public` in a fresh scratch
database) and run `DROP DATABASE`/`CREATE DATABASE` as separate `psql -c`
commands. `tests/backupTooling.test.js` (4 tests) locks the dump format,
retention, the 1 KB sanity floor, the no-password-on-argv rule and the doc
contract.

### 20. Concurrency scenario re-proven; runbook cross-linked

`tests/teacher-postgres-concurrency.test.js` was executed with an admin
connection against the live PostgreSQL 16: both stale-submission scenarios PASS
(188 ms total). `DATA-MIGRATION.md`'s go-live checklist now references
`SECURITY-HARDENING.md`, `BACKUPS.md` (drill result included) and documents the
`PGADMINUSER=... PGADMINPASSWORD=... npm test` invocation that runs the
concurrency scenario instead of skipping it.

### 21. Repository cleanup applied (item 16 executed)

`node scripts/clean-backups.cjs` dry run listed 92 artifacts (1.82 MB); every
superseded live file was verified to still exist, then `--apply` removed all
92. Full suite re-run afterwards: green. The tree now contains no `.bak`/
`.backup-*`/`.before-*` files outside the protected directories.

## Fifth pass: dashboard chrome (12 December 2026)

### 22. Compact header + transparent contact footer on the main dashboard

`frontend/index.html` gained a `site-footer` and `dashboard-v64.css` compacts the
header. Every link was verified against the college's own published channels
(official site contact page and the college's Telegram announcements):

- **Compact header.** `.main-header` drops from 95px to a ~66px glass bar
  (12px 28px padding, 17px title) while keeping the notification bell, language
  selector, session identity and sign-out on one row.
- **Transparent footer.** `.site-footer` has `background: transparent`
  (computed `rgba(0, 0, 0, 0)` — verified live in Chromium), aligns with the main
  column via `margin-left: var(--sidebar-width)`, collapses at ≤700px and is
  hidden in print like the rest of the chrome.
- **Home icon only.** `.footer-home` is an icon-only link (no text) that calls
  `showDashboard()`; verified by click in the browser.
- **Contact menu** with real data: Adama, Oromia, Ethiopia · P.O. Box 552;
  `tel:+251222122568`; `mailto:info@oromiapolicecollege.edu.et`; and the college
  website link.
- **Six official channels as icon links** with `rel="noopener noreferrer"`:
  Telegram (t.me/Oromiapolicecollege), Email (mailto), Website
  (oromiapolicecollege.edu.et), Twitter (@OromiaPolice), LinkedIn (the college's
  profile) and TikTok (@oromiapolicecollege).
- **i18n kept at zero gaps.** All new footer strings and aria-labels/title
  attributes are keyed (`data-i18n`, `data-i18n-aria-label`, `data-i18n-title`)
  with en/om/am dictionary entries; the live language switch re-labels the
  footer (verified: "Nu qunnaa", "Adama, Oromiyaa, Itoophiyaa …").
- **Tests.** `tests/securityHeaders.test.js` grew a footer contract (real URLs,
  labelled channels, tel link, compact-header and transparent-footer CSS rules)
  and its same-origin CSP survey now distinguishes navigation links (allowed)
  from resource loads (still forbidden) — the social links are CSP-safe by
  design. Full suite: 383 tests, 382 pass, 0 fail (1 by-design skip); API smoke
  test 14/14.

## Sixth pass: automatic (live) notifications (12 December 2026)

### 23. The dashboard bell now updates and announces by itself

The bell feed, the events that create staff notifications (online
registrations, announcements, grade flows) and the read-state fan-out were
already real — but the bell only polled every 90 seconds, never refreshed an
open menu, and gave no visible cue, so new items felt manual. Reworked in
`frontend/script.js`:

- **Short live cadence.** The poll runs every 20 seconds instead of 90, and
  only while the tab is visible (`visibilityState === "visible"`), so hidden
  tabs add no server load. Tab-visible return still refreshes immediately.
- **Draft-safe open-menu refresh.** With the menu open, the poll only rebuilds
  the list when the feed actually changed (unread/id/read-state signature) and
  never while a composer draft is being typed — a half-written announcement can
  no longer be wiped by a background refresh.
- **Arrival detection.** `detectNotificationArrivals()` snapshots the highest
  `staff_notification_id` and case-alert count per load and reports genuinely
  NEW items on the next load. Only the poll and the visibility refresh pass
  `detectArrivals`, so login, the refresh button and read actions never toast.
- **Unmissable announcement.** On a new arrival the bell swings once
  (`notification-bell-new`, 1.2s) and the item pops up as a glass toast in the
  bottom-right corner (`role=status`, `aria-live=polite` host): kicker
  "New notification", title, message, an × dismiss and an 8-second
  auto-dismiss. Clicking the toast follows the item's real in-app link (case
  alerts open the decisions screen) after marking it read.
- **Uncachable feed.** `GET /api/notifications` now sends
  `Cache-Control: no-store` so a 20s poll can never render a stale badge.
- **i18n at zero gaps.** `toastKicker` / `toastDismiss` added in en, om and am
  (verified live in Afaan Oromoo: "Odeeffannoo haaraa").
- **Verified live in Chromium.** With the dashboard open and untouched, staff
  notifications sent through the API updated the badge 0→1→2→… automatically,
  raised the toast within one 20s tick (captured on screenshot), opened the
  Students screen when clicked, and auto-dismissed after 8s; zero console
  errors. Test notifications were deleted from `staff_notifications` afterwards.
- **Tests.** `tests/notificationLive.test.js` (new, 7 tests) locks the cadence
  (≤30s), hidden-tab skip, draft guard, announcement wiring (exactly two
  `detectArrivals` call sites), glass/reduced-motion/print CSS, `no-store` and
  the 3-language toast strings; `tests/notifications.test.js` was updated to
  the new visibility wiring. Full suite: 390 tests, 390 pass, 0 fail.

## Seventh pass: 3D pie charts on the Reports page (12 December 2026)

### 24. Every report chart is now a real 3D pie (inline SVG, no library)

The Reports page had flat horizontal bars (enrollment by year / by program)
and a CSS conic-gradient donut (student status). All three were replaced with
a hand-built tilted-ellipse 3D pie renderer in `frontend/script.js`:

- **Real 3D geometry.** Each slice is an elliptical top face plus a side wall
  drawn only in the front hemisphere (angles clamped to `[0, PI]`), offset by
  a 26px depth and shaded 30% darker; a single 100% slice renders the full
  disc + full front band. Pure inline SVG — no canvas, no external chart
  library, so the CSP `script-src 'self'` rule keeps holding.
- **Readable with many categories.** Slices sort by value and anything past
  the 6th folds into "Other" (grey) so many programs/years never degenerate
  into an unreadable pie.
- **Legend + tooltips.** Every pie ships a legend (colour chip, escaped label,
  count, rounded percentage) and each slice carries a native `<title>` plus
  `role="img"` / `aria-label` with label, value and share.
- **Hover pop.** Slices pop 7px outward along their own mid-angle via
  `--pop-x` / `--pop-y` custom properties and a CSS transition; disabled for
  `prefers-reduced-motion`.
- **i18n kept at zero gaps.** Status labels flow through `dyn("Active") /
  dyn("Inactive") / dyn("Graduated")`; the audit's new strong gap (the
  custom-property template chunk) was accepted in
  `scripts/audit_js_dynamic_gaps.js` with a documented reason.
- **Verified live in Chromium** with seeded test data (14 students · 3
  programs · 3 years · 3 statuses): all three pies rendered with visible
  walls, legends matched the source rows (5/5/4 by year and program; 9/3/2 by
  status), the status legend showed the Afaan Oromoo translations ("Sochii",
  "Xumureera", "Sochii dhabuu"), hover pop properties resolved, and the
  console stayed clean. Seed rows were deleted afterwards (DB back to 0).
- **Tests.** `tests/reportPie3D.test.js` (new, 7 tests) locks the in-house
  renderer (no external chart libraries by word-boundary regex), the 3D
  geometry helpers, front-hemisphere clamping, escaped labels, the "Other"
  fold, translated status labels, the CSS hover/reduced-motion rules and the
  three page placeholders. Full suite: 397 tests, 397 pass, 0 fail.

## Files changed

- `frontend/script.js` — mojibake separator fix.
- `frontend/i18n.js` — 4 PHRASES entries, 3 PHRASE_PATTERNS rules.
- `scripts/audit_nested_template_gaps.js` — new auditor (documented above).
- `tests/jsDynamicI18nCoverage.test.js` — extended coverage arrays + 2 new tests.
- `package.json`, `package-lock.json` — acorn dependency.
- `migrate-mysql-to-postgres.cjs` — 41-table list + tolerant preflight/copy/identity loops.
- `verify-mysql-postgres-data.cjs` — 41-table list + empty-source tolerance.
- `tests/migrationTableList.test.js` — new regression tests for the migration scripts.
- `DATA-MIGRATION.md` — 39 → 41 tables, re-run note, one-command scripts, go-live checklist.
- `.env.example` — optional `PORT` documented.
- `.env` — strong random registrar password + recovery code, production mode, app-role
  credentials, Gmail app-password placeholder pending Google-side rotation; `.env.backup-*` deleted.
- `scripts/create-app-role.cjs` — least-privilege `ucrsm_app` role with ownership transfer (new).
- `scripts/backup-postgres.cjs` — nightly backup with retention + drill instructions (new).
- `scripts/clean-backups.cjs` — dry-run-first backup-artifact cleaner (new).
- `tests/teacher-postgres-concurrency.test.js` — the concurrency scenario proven on PostgreSQL (new).
- `package.json` — npm scripts: `migrate`, `verify-data`, `backup-db`, extended `test` list.

Fourth pass additions:

- `backend/server.js` — Content-Security-Policy with `CSP_ENABLED=0` escape hatch.
- `SECURITY-HARDENING.md` — rotation table, role models A/B, HTTPS proxy setup (new).
- `BACKUPS.md` — schedule, off-site copy, restore drill, `/api/restore` clarification (new).
- `scripts/create-app-role.sql` — Model B DML-only role, probe-verified (new).
- `tests/securityHeaders.test.js` — 5 header/CSP/frontend-survey tests (new).
- `tests/backupTooling.test.js` — 4 backup-script contract tests (new).
- `.env.example` — `CSP_ENABLED` documented.
- `DATA-MIGRATION.md` — hardening checklist cross-links + full-suite admin invocation.
- 92 `.bak`/`.backup-*`/`.before-*` files — deleted via `scripts/clean-backups.cjs --apply`.

Fifth pass additions:

- `frontend/index.html` — transparent site footer: home icon, contact menu, six official channels (all keyed for i18n).
- `frontend/dashboard-v64.css` — compact header overrides + transparent footer styles (responsive + print rules).
- `frontend/i18n.js` — 13 new footer keys in en/om/am.
- `tests/securityHeaders.test.js` — footer/CSS contract + CSP survey distinguishes navigation links from resource loads.

Sixth pass additions:

- `frontend/script.js` — 20s live poll (visible tabs only), draft-safe open-menu refresh, snapshot-based arrival detection, bell swing + auto-dismissing glass toast (click = follow the in-app link).
- `frontend/dashboard-v64.css` — toast host/card styles, bell-ring and toast-rise keyframes, reduced-motion and print guards.
- `frontend/i18n.js` — `toastKicker` / `toastDismiss` in en, om and am.
- `backend/routes/notifications.js` — `Cache-Control: no-store` on the bell feed endpoint.
- `tests/notificationLive.test.js` — 7 live-behaviour contract tests (new).
- `tests/notifications.test.js` — visibility wiring assertion updated to `{ detectArrivals: true }`.
- `package.json` — `tests/notificationLive.test.js` registered in the `test` list.

Seventh pass additions:

- `frontend/script.js` — in-house inline-SVG 3D pie renderer (`pie3DData`,
  `pie3DSlicePaths`, `pie3DShade`, `buildPie3DChart`) + the three report
  renderers now emit 3D pies with legends (year / program / status).
- `frontend/dashboard-v64.css` — `.report-pie3d` layout, slice hover pop,
  legend styles, reduced-motion guard.
- `scripts/audit_js_dynamic_gaps.js` — documented accepted rule for the
  `--pop-x` / `--pop-y` custom-property template chunk.
- `tests/reportPie3D.test.js` — 7 chart-contract tests (new).
- `package.json` — `tests/reportPie3D.test.js` registered in the `test` list.

Eighth pass additions:

- `frontend/online-registration.html` — "Applicant access / Create an
  account or sign in" is now a conversational MULTI-STEP assistant:
  chat panel (`#applicantChat`) with one question per step, quick-reply
  buttons, per-flow progress dots, typing indicator and back / start-over
  controls. The classic signup / signin / forgot-password forms stay in
  the markup (`.applicant-chat-fallback`) with their original IDs so
  `apply.js` and the backend keep working, and visitors without JS still
  get the classic forms. Both registration cards carry
  `.opc-form-watermark` (transparent but viewable diagonal
  "OPC · STUDENT REGISTRATION" tile, pointer-events none, fill-opacity
  0.07, multiply blend) layered above the existing centered seal.
- `frontend/applicant-chat.js` — new conversational engine: step map
  (welcome → signup email/username/password/review → submit, signin
  username/password → submit, forgot email → submit), `at()` i18n helper
  for every string, DOM built exclusively with textContent (no
  innerHTML), values mirrored into the hidden classic forms and submitted
  via `requestSubmit()`, `MutationObserver` bridge mirrors
  `#accountMessage` / `#forgotMessage` server status into the
  conversation with Try again / Start over recovery.
- `frontend/style.css` — `.applicant-chat` panel, bubbles, typing dots,
  quick replies, input row, `.sr-only`, reduced-motion guard, and the
  cascade-winning `.student-profile-page .profile-card >
  .opc-form-watermark` rule (the card-child z-index rule previously
  neutralized the watermark layer).
- `frontend/i18n.js` — 28 `chat*` dictionary keys in en, om and am, plus
  PHRASES entries for every assistant fallback string.
- `tests/applicantChatDesign.test.js` — 11 contract tests (new): chat
  structure, multi-step map, form bridge, no-JS fallback, XSS guard,
  observer bridge, watermark presence / opacity band / pointer-events,
  styling hooks, en+om+am key and PHRASES coverage.
Ninth pass additions:

- `frontend/apply.js` — `notice()` now builds a structured feedback
  banner (status icon + headline + optional detail line, all via
  createElement/textContent, auto scrollIntoView); the application
  submit success path shows the green check "You're registered!" with
  the reference number (or server confirmation) as detail, and the
  failure path shows the red X "You cannot register — please retry!"
  with the server reason (or contact-failure fallback) as detail.
- `frontend/online-registration.html` — `#applicationMessage` moved out
  of `#applicationFormWrap` (between `#applicationStatus` and the form)
  so the feedback survives the form being hidden after a successful
  submission, with `aria-live="polite"`.
- `frontend/style.css` — `.login-message[data-status]` banner design
  (green `#0d7350` success card with SVG check-circle icon `#15966b`,
  red `#b42318` error card with SVG X-circle icon `#d94b4b`, detail
  line, feedbackIn animation, reduced-motion guard) plus
  `.login-message:has(.feedback-icon)::before { content: none }` so the
  legacy `!` / `✓` text badge (script.js pills) never doubles up with
  the structured icon.
- `frontend/i18n.js` — `youAreRegistered` / `cannotRegisterRetry`
  dictionary keys in en, om and am, plus PHRASES entries for both
  fallback strings.
- `tests/registrationFeedback.test.js` — 5 contract tests (new):
  feedback node placement outside the hidden form wrap, safe banner
  construction, success/failure headline wiring with detail lines,
  green/red icon styling + legacy badge suppression, en+om+am key and
  PHRASES coverage. Registered in the `test` list.

Tenth pass additions:

- `frontend/online-registration.html` — the application form is now a
  3-step wizard (`novalidate`, validation handled per step in JS so
  hidden required fields can never silently block submission,
  including the chat assistant's requestSubmit() path): step 1
  personal information, step 2 contact & academic details, step 3
  program & document with the submit button. An orange-dot indicator
  row (#wizardDots, aria-current on the active step) sits above the
  steps.
- `frontend/style.css` — wizard design: current step dot is orange
  `#d97706` with a soft halo, a step completed correctly turns green
  `#15966b` with a white check, steps ahead stay gray; the Next button
  is neutral gray while the step is incomplete and turns green
  (`data-ready="true"`) once it validates; invalid fields get a red
  `aria-invalid` outline; single-column fallback below 720px.
- `frontend/apply.js` — wizard controller: per-step `checkValidity()`,
  Next/Back navigation (gotoWizardStep/flagWizardStep/nextWizardStep),
  live button + dot updates on input, and a submit guard that jumps to
  the first invalid step with "Please complete the highlighted fields
  before submitting." instead of uploading anything.
- `frontend/applicant-chat.js` — chat-driven form fills now dispatch
  `input` events so the wizard button/dot states react exactly as if
  the applicant had typed the values; requestSubmit() path unchanged.
- `frontend/i18n.js` — `wizardStepPersonal`, `wizardStepContact`,
  `wizardStepProgram`, `wizardNext`, `wizardBack`,
  `incompleteFieldsError` in en, om and am, plus PHRASES entries for
  the new fallback strings.
- `tests/registrationWizard.test.js` — 4 contract tests (new): step
  grouping and dot markup, per-step validation logic + submit guard +
  chat-path safety, orange/green dot and green ready-button styling
  with red invalid states, en+om+am key and PHRASES coverage.
  Registered in the `test` list.

Eleventh pass additions:

- `frontend/style.css` — the diagonal text watermark ("OPC · STUDENT
  REGISTRATION" SVG text tile behind `.opc-form-watermark`) removed
  entirely; the registration cards now carry ONLY the official college
  emblem as their watermark (the existing
  `.student-profile-page .profile-card::before` opc-logo.png layer,
  pointer-events none, opacity 0.10–0.16, content above it via the
  card-children z-index rule).
- `frontend/online-registration.html` — both `.opc-form-watermark`
  divs removed (account card and application card).
- `tests/applicantChatDesign.test.js` — watermark contract tests
  rewritten: no text-watermark markup or CSS remains, no diagonal text
  tile in any SVG background, and the official logo watermark rules
  (opc-logo.png, pointer-events none, opacity band 0.08–0.2, content
  layered above) are locked in.

Twelfth pass additions (conversational form → "Login form V7" classic
forms, per the client's two reference images):

- `frontend/online-registration.html` — the conversational chat
  assistant (`#applicantChat`, quick replies, progress dots) is fully
  removed along with its `<script src="applicant-chat.js">` tag. The
  account card is now the V7 design: three classic views on one dark
  glass card — "Create account" (default; email + username +
  password + NEW confirm-password field + required terms checkbox),
  "Welcome back" (sign in; username + password + remember-me +
  forgot-password link) and "Forgot your password?" (recovery email).
  All original form/field IDs are preserved so apply.js and the
  backend keep working unchanged; every label, placeholder and
  aria-label carries an i18n hook. The Google/Apple row from the mock
  was intentionally omitted (no OAuth backend exists — fake buttons
  would be misleading); the view-switch links take that footer slot.
- `frontend/applicant-chat.js` — deleted.
- `frontend/style.css` — the whole conversational chat stylesheet
  (bubbles, quick replies, typing dots, chat-mode fallback hiding)
  removed. New scoped `#accountCard.v7-account-card` block: dark glass
  panel (backdrop blur, gold glow, gold `#f0b429` corner frames via a
  dedicated `.v7-card-frame` layer), gold kicker + input icons, glass
  inputs with inline icons and eye toggles, yellow glowing CTA
  (`#ffe45c → #ffd60a` gradient, dark text, arrow icon), yellow
  checkbox accents, two-column password row collapsing on mobile.
  Overrides for the light-theme globals that clash with the dark card:
  transparent form background (global `form` rule) and no paragraph
  hairlines (`.profile-container p` divider). The official logo
  watermark gets a slight opacity/filter boost to stay visible on the
  dark glass.
- `frontend/apply.js` — `showAccountView()` switches the three views
  (focus lands on the first field), `wireV7PasswordToggle()` swaps the
  eye-open/eye-off icons and field type on all three password fields,
  "Remember me" stores ONLY the username in localStorage
  (`opcApplicantUsername`, never the password), prefills the sign-in
  view on return visits (and defaults to it), `account()` now returns
  success so remember-me saves/clears correctly, and the signup
  handler guards confirm-password equality with a translated
  "Passwords do not match." message. The multi-step application wizard
  is untouched.
- `frontend/i18n.js` — 13 new keys (v7CreateTitle, v7CreateSubtitle,
  v7WelcomeTitle, v7WelcomeSubtitle, v7EmailPlaceholder,
  confirmPassword, agreeTerms, rememberMe, forgotPasswordLink,
  v7SignUpLink, v7HaveAccount, v7NoAccount, passwordMismatch) in en,
  om and am, plus PHRASES entries for "Hide" and "Passwords do not
  match.".
- `tests/registrationAccountV7Design.test.js` — new contract lock
  (replaces `tests/applicantChatDesign.test.js`, registered in the
  `test` list): chat fully retired (file, markup, CSS), original IDs
  preserved, V7 structure counts (7 icons, 3 eye toggles with both
  icon states, 3 yellow CTAs with arrows, 4 switch links), apply.js
  wiring (view switch, toggles, remember-me, mismatch guard,
  innerHTML ban), dark-glass/gold/yellow styling assertions, official
  logo watermark rules carried over, en+om+am coverage of all new
  keys.
- `tests/registrationWizard.test.js` — chat references dropped
  (applicant-chat.js no longer exists); wizard contract unchanged.

Corner-frame correction (client feedback on the deployed form): both
gold brackets rendered as stray curved hooks at the card's top-left
and top-right corners. Root cause: the "content above the watermark"
rule (`#accountCard.v7-account-card > * { position: relative; }`) and
the shared student-profile card-children rule outranked
`.v7-card-frame { position: absolute; }`, so the frame layer collapsed
to a zero-height in-flow box at the card top and both brackets stacked
there — with their rounded corners reading as unwanted curves.
- `frontend/style.css` — added
  `#accountCard.v7-account-card > .v7-card-frame { position: absolute; }`
  so the frame spans the full card again (verified 896×793 on a
  898×795 card), and removed the `border-radius` from both bracket
  pseudo-elements: the frames are now sharp L corners like the mock,
  top-left and bottom-right, no curves.
- `tests/registrationAccountV7Design.test.js` — locked: the override
  rule must exist and the frame pseudo-elements must carry no
  border-radius.

Changes are left uncommitted in the git working tree for review
(`git diff` shows everything described here).

## Thirteenth pass: archive-migration gap sweep + footer revision (13 December 2026)

The 7z archive handed over for deployment was re-audited with the project's
own tooling (`audit_menu_gaps.js`, `audit_js_dynamic_gaps.js`,
`audit_nested_template_gaps.js`, `check_at_keys.js`, full `npm test`).
Result: 0 untranslated strings, 0 strong i18n gaps — but the archive had
resurrected files the twelfth pass had deliberately removed, and that broke
the V7 contract suite:

### 11. `frontend/applicant-chat.js` came back from the archive

The conversational assistant was retired in the twelfth pass (file deleted,
chat markup removed from `online-registration.html`), but the archived tree
carried the old `applicant-chat.js` again as an untracked file, failing
`registrationAccountV7Design.test.js` ("conversational assistant is fully
retired"). The stray file is deleted again.

### 12. Four stale design-lock tests were still in the tree

`tests/applicantChatDesign.test.js`, `tests/loginV3Design.test.js`,
`tests/loginV4Design.test.js` and `tests/loginV6Design.test.js` lock
designs that were replaced (applicant chat → V7 classic forms; login V3/V4/V6
→ login V7). They are not registered in `npm test`, but any direct
`node --test tests/` run failed 40+ assertions against markup that no longer
exists. The four files are removed so the on-disk test set matches the
registered suite exactly (410 tests).

### 13. Auditor skip rules gained two probe artifacts

The new dock code probes the environment with `window.matchMedia("(hover:
hover)")` and `element.matches(":hover")`. Both are CSS probe strings, not
rendered text; `audit_js_dynamic_gaps.js` now documents them in
`AUDIT_ACCEPTED` so the report stays 0 strong gaps.

### 14. Footer revision (client request, same day — re-delivered)

The delivered footer is the re-worked v8 below (an earlier draft of this
section described a variant whose `footer.js`/`footer.css` were not part of
the handed-over tree; the behaviour contract is the same, the delivery
differs). Every point below was verified in a headless browser on the live
pages.

- `frontend/footer.js` + `frontend/footer.css` — the "Oromia Police
  College" wordmark is removed from the brand column (only the home chip
  remains; the footer grid became `auto 1fr` to stay compact). The icon-only
  home link fills with the sidebar's gold gradient on hover/focus, lifts
  3 px, scales 1.06 and glows. The four quick links (Registrar portal, Apply
  online, Verify document, Help center) share a 2-column grid
  (`.footer-quick-links`). The bottom chrome is compacted (footer bottom
  margin 26px → 12px, bottom bar padding 14px/16px → 9px/10px, columns
  padding tightened, phones 10px) — the requested "decrease footer space to
  bottom".
- The official social channels dock is collapsed by default: only a round
  glassy toggle chip is visible. Hovering / keyboard focus (`:focus-within`)
  expands the six channel chips; the toggle click pins it open
  (`dock-open`, `aria-expanded`). The dock AUTO-HIDES after 3.2 idle seconds
  via a periodic (700 ms) idle check — reliable even when the pointer was
  resting on the dock — and wakes again on scroll, click, key press, focus
  or when the pointer reaches the bottom-right corner (proximity check on
  `pointermove`, because an off-screen dock cannot receive hover). On
  ≤640 px it hides by sliding DOWN; `prefers-reduced-motion` disables the
  transitions. The dock reuses the existing "Official social media" i18n
  string (en/om/am already shipped).
- Footer alignment gaps found while verifying on live pages:
  (a) THE GAP the client reported: sidebar-less pages (login, apply, verify,
  help, student login, password-reset family) inherited the dashboard's
  260px `--sidebar-width` offset from the global `:root`, so the bar was
  pushed ~288px right leaving an empty strip on the left. The offset now
  lives under `body.has-sidebar .site-footer` and only `index.html` ships
  `<body class="has-sidebar">`; every other page uses the plain page gutter
  (verified: login footer starts 28px from the left, dashboard footer 288px,
  flush after the sidebar).
  (b) the `body.login-page` family centres its children, so the footer is a
  neat centred glass card under the page shell — kept as the intended look,
  verified on login/apply.

## Fourteenth pass: the Admin desk moves to the registrar account, complaints ride the bell (13 December 2026)

The owner re-shaped the complaint flow: the desk (grade-error complaint
screen) belongs to the REGISTRAR account only, and admin + super admin should
receive complaints purely by notification. Reviewing the existing flow first
showed two things: the filing alert already fanned out to exactly the
"super_admin,admin" audience (that half of the idea was already live), but
the outcome notification promised to the filer was a dead letter — see below.

### 14. The desk menu item is now registrar-only

`frontend/index.html` classes the "✉ Admin desk" sidebar item `registrar-only`
(was `registrar-admin-only`), and `frontend/script.js` wires the new class:
`.registrar-only` elements display for the registrar role and nobody else.
Admin and super admin no longer see the desk in their menus. They still run
the desk page when a complaint notification deep-links them to
`/index.html#gradeComplaints` — `openHashSection()` gained an explicit
`gradeComplaints` fallback branch so the desk opens with the complaint inbox
and handling controls even though their menu item is hidden. Without that
branch, nobody could ever mark a complaint in_review/resolved.

### 15. The filer's outcome notification was a dead letter — fixed

When an admin resolved a complaint, the PATCH wrote the filer's notice into
the `notifications` table. But the staff bell reads ONLY
`staff_notifications`; every staff-facing query on `notifications` joins
`u.role = 'student'`, so the row was never shown to anyone. The registrar's
desk page still showed the status (that is how the gap stayed invisible),
yet the promised bell notification never arrived. The PATCH now sends the
outcome through `notifyStaff()` with the filer's OWN role (snapshotted in
`grade_complaints.filed_by_role`) as the audience and the desk deep link
attached: `"<filer> reported a grade error for <student>; the desk marked it
"<status>": <note>."` The message names the filer so other same-role staff
who see the broadcast are never misled, and nothing is written to the
student-portal table for staff accounts anymore.

### 16. Desk intro texts match the new model (om + am locked)

- Registrar intro: "...You will see the status and resolution note on each of
  your reports, and the outcome arrives in your notification bell as well."
- Admin/super-admin intro: "Grade error reports reach you by notification —
  open one from the bell and this desk opens with the report inbox so you can
  record the outcome. You correct published grades directly on the Grade
  Corrections page — you never need to ask another admin."
- Both strings are covered in Afaan Oromoo and Amharic; the static default in
  `index.html` carries the new registrar wording so the menu-gap auditor
  stays at zero.

### Files changed

- `frontend/index.html` — desk item classed `registrar-only` (+ comment);
  static `complaintDeskIntro` default updated.
- `frontend/script.js` — `.registrar-only` wiring; `openHashSection`
  `gradeComplaints` fallback; both intro strings swapped to the
  notification-driven wording.
- `frontend/i18n.js` — new om/am pairs for the two intro keys; the old
  desk-owner key removed.
- `backend/routes/gradeAdmin.js` — PATCH `/complaints/:id` notifies the
  filer's role via `notifyStaff` (dead-letter insert removed); comments
  updated to the new role model.
- `tests/gradeComplaintAccess.test.js` — resolution tests now assert the
  filer-role staff notification (audience, message, link) and that no
  student-table row is written.
- `tests/adminDeskRole.test.js` — NEW 6-assertion lock for the role model
  (menu class, wiring, deep-link fallback, intro strings, om/am coverage,
  notifyStaff audience), registered in the `test` list.
- `package.json` — `tests/adminDeskRole.test.js` registered.

Suites re-run after the change (final merged tree): gradeComplaintAccess (7), adminDeskRole (6),
notifications, notificationLive, menuI18nPatterns, menuGapAudit,
i18n, jsDynamicI18nCoverage (87 total) plus dashboardGlassTheme, gapFixes,
footerDesign, reportPie3D, studentPortal.render (53) — all green.

## 2026-12-13 — login-family logo readability zoom

### What was wrong

Every login-family form (staff sign-in, student portal sign-in, help,
forgot/reset password, OTP verification, super-admin recovery) rendered the
college emblem inside a 76px glass medallion with a 58px image. Users
reported the logo "on top not readable" — the insignia details were too
small to identify at that size.

### The fix

A single centralised change in `frontend/login-page.css` (the skin shared by
all seven pages) zooms the emblem ~45% while preserving the exact original
proportions, so the medallion keeps its look:

- `.login-logo-ring` 76px → **110px**, ring image 58px → **84px** (same
  0.763 image-to-ring ratio).
- Phone folding (≤560px): ring 70px → **100px**, image 54px → **78px**.
- Super-admin recovery plain medallion: 86px → **124px**.
- The source `opc-logo.png` is a 500×500 master, so the larger rendering
  stays perfectly sharp — no image replacement needed.
- The card uses the `margin:auto` safe-centre pattern, so the extra ~34px of
  brand height is absorbed gracefully (dead-centre when it fits, scrolls
  from the top on very short viewports — never clipped).

All seven pages now reference `login-page.css?v=20261213` so browsers pick
up the new skin without a hard refresh.

### Files changed

- `frontend/login-page.css` — the four size rules (+ rationale comment).
- `frontend/login.html`, `student-login.html`, `forgot-password.html`,
  `reset-password.html`, `otp-verification.html`, `help.html`,
  `super-admin-recovery.html` — stylesheet href cache-busted.
- `tests/loginV7Design.test.js` — the "compact medallion" assertion now
  locks the zoomed sizes (110px ring, 84px image, 100px/78px mobile,
  124px recovery) and the stylesheet-href regexes accept the `?v=` param.
- `tests/studentLoginDesign.test.js` — href regex accepts the `?v=` param.

Suites re-run after the change: loginV7Design + studentLoginDesign (25) all
green; full suite 447/449 (the 2 failures remain the live-PostgreSQL
preflight tests, environmental only); JS dynamic-gap audit 0 strong, menu
audit 0, nested-template audit clean. Headless render check confirmed the
rendered medallion measures 110/84 desktop, 100/78 at 390px and 124 on the
recovery console.

## 2026-12-13 — the whole notification system is now AUTOMATIC

### What was wrong

Notifications arrived only when someone acted by hand: most system events
(clearance reviews, finance postings, ID-card issuance, promotions, password
reset requests, admission approvals) happened SILENTLY, and the student
portal bell loaded once and never refreshed — so recipients discovered events
only by opening screens or being told in person. Only complaints, application
submissions and grade publication/correction pushed automatically.

### The fix — events now notify by themselves (all best-effort try/catch)

Student portal bell (`notifications` table, via `createNotification`):

| Event | Automatic message |
|---|---|
| Clearance case opened | "Clearance case started" — lists the five offices to pass |
| Clearance check approved / returned | per-office outcome, with the office's note when returned |
| LAST check approved | "Clearance complete" — certificate ready |
| Clearance case cancelled | the case no longer quietly disappears |
| Payment recorded | amount, description, reference, recorded-by |
| Fee charged | amount + description, settle-your-balance guidance |
| ID card issued | card number + expiry + collection point |
| Promotion committed | new academic year + review note |
| Application APPROVED | "Admission approved" — student number + sign-in guidance waits in the brand-new portal account from the first sign-in (covers failed/skipped decision emails too) |

Staff bell (`staff_notifications`, role fan-out via `notifyStaff`):

| Event | Audience |
|---|---|
| Password reset request filed | super_admin + admin, deep link `/index.html#users` |

Automatic DELIVERY (no manual refresh anywhere):

- Staff dashboard already lived-polled (20s + tab-visible + bell swing +
  toasts) — unchanged, locked by test.
- Student portal NOW matches it: `startNoticePolling()` refreshes the bell
  every 30s while the tab is visible, refreshes the moment the student
  returns, and a genuinely NEW unread item pops a glass toast bottom-right
  (click = open notices + mark read; 8s auto-dismiss; first load only sets a
  baseline so old backlog is never announced). Toast styles follow the green
  portal identity and are print-hidden.

### Files changed

- `backend/routes/clearance.js` — 4 automatic student notifications (started,
  approved/returned per check, complete, cancelled); check SELECT now carries
  `clearance_area` for the message text.
- `backend/routes/finance.js` — payment/charge student notifications.
- `backend/routes/idcards.js` — issuance student notification.
- `backend/routes/promotions.js` — promotion student notification (note
  clipped to 300 chars).
- `backend/routes/applications.js` — welcome notification into the approved
  applicant's new portal account.
- `backend/auth.js` — password-reset request alerts super_admin + admin.
- `backend/notifications.js` — usage-map header updated.
- `frontend/student-grades.js` — `startNoticePolling()` + `showNoticeToast()`,
  started from `loadAll()`.
- `frontend/student-grades.css` — `.sg-toast-host` / `.sg-toast` styles,
  reduced-motion + print rules.
- `tests/studentPortal.render.test.js` — the VM sandbox now RECORDS
  `setInterval` calls instead of scheduling real ones (the live poll would
  otherwise keep the node event loop alive and hang the run).
- `tests/autoNotifications.test.js` — NEW 10-assertion lock of every wiring
  above, registered in `package.json`.

Suites re-run after the change: autoNotifications (10), clearance +
notifications + auth (49), applications (13), users (22), studentPortal.render
(15) all green; full suite 457/459 (the 2 failures remain the live-PostgreSQL
preflight tests, environmental only); JS dynamic-gap audit 0 strong, menu
audit 0, nested-template audit clean.

## 2026-12-13 — Teacher grade submission page redesigned ("My Course Grades" gradebook)

### Problem

The teacher grade-submission experience on `index.html` rendered every course
and every student as the same flat `.grade-row` flex line: no status colouring,
no progress overview, no way to search or filter the roster, batch submission
and the Excel/CSV upload injected as odd pseudo-rows at the top of the list,
and a grade RETURNED by the Registrar for revision only surfaced as buried
`small` text (`· Returned: …`). Teachers revising returned grades had no
visual loop telling them what to fix.

### Redesign (Sky Glass v64 identity, same endpoints, same ids)

- **Term banner strip** — `#tgTermBadge` pill (`2026/2027 · First`) beside the
  existing `#teacherGradeMessage` status line.
- **Aggregate stat cards** (`#tgStatGrid`) — Not submitted / Awaiting review /
  Returned / Approved totals across all assigned courses, colour-accented.
- **Course cards** (`#teacherCourseList` → `.tg-course-grid`) — code chip,
  Grade entry open/closed state pill, glass progress bar of submitted/total,
  status-count pills, and the same `Open gradebook` action (same course_id
  onclick contract).
- **Roster toolbar** (`#teacherRosterToolbar`) — live search box, status
  filter chips with live counts (All / Not submitted / Awaiting review /
  Returned / Approved), a dedicated batch-submission row and the Excel/CSV
  upload controls (ids `grade-upload-file`, `grade-upload-name` and the static
  `#grade-upload-report` container kept; template route unchanged).
- **Student rows** (`.tg-student-row`) — initials avatar, coloured status pill
  mapping the raw `submission_status`, submission date, and for returned
  grades a labelled `RETURNED` registrar-note callout on a rose-tinted row so
  the revision request is impossible to miss. Score input keeps the live
  letter-grade preview; Enter in a score field submits that grade; a
  successful submit updates the row pill, the chip counts and the
  `N of M submitted` counter without a refetch.
- Batch submit now refetches the roster so locked rows, chips and counters
  reset from server truth (previously it force-disabled every button client-side).

### Files changed

- `frontend/index.html` — `#teacherGrades` section rebuilt (banner, stat grid,
  panel heads, toolbar host, static upload-report container);
  `dashboard-v64.css?v=20261213` cache-bust added.
- `frontend/script.js` — `showTeacherGrades` / `loadTeacherRoster` /
  `submitTeacherGrade` / `submitTeacherGradeBatch` rewritten around
  `teacherGradeState`; new helpers `teacherStatusInfo`, `teacherCourseCounts`,
  `renderTeacherStats`, `teacherCourseCard`, `teacherStudentRow`,
  `renderTeacherToolbar`, `applyTeacherRosterFilter`, `setTeacherGradeFilter`,
  `searchTeacherRoster`, `bindTeacherRosterInputs`, `refreshTeacherRosterMeta`,
  `adjustTeacherChipCounts`. All fetch endpoints and public function names
  unchanged (`uploadCourseGrades` untouched).
- `frontend/dashboard-v64.css` — new section 30: term banner, stat cards,
  course cards, toolbar/chips/batch/upload rows, student rows with status
  accents, returned-note callout, letter badge; responsive folding at 980 /
  860 / 560 px.
- `frontend/i18n.js` — new PHRASES (`Returned`, `Submitted`, `All`,
  `Assigned courses`, `No students match this filter.`) and PHRASE_PATTERNS
  (reworked course meta line with/without deadline, `N of M submitted`,
  `N course(s)`) in om + am.
- `tests/teacherGradesRedesign.test.js` — NEW 8-test lock of the markup ids,
  status mapping, revision callout, toolbar contract, styles, translations and
  the cache-busted stylesheet link.
- `tests/dashboardGlassTheme.test.js` — stylesheet-link assertion now accepts
  the `?v=` cache-bust suffix.
- `scripts/teacher_grades_shot.js` — Playwright verification harness: mock
  /api server (teacher session, 3 courses, 10-student roster incl. 2 returned
  with registrar notes) + screenshots of course list, roster, returned filter
  and mobile views; asserts returned-filter rows, note visibility, search and
  letter preview.

### Verification

Headless Chromium over the real `index.html`: course list renders 3 glass
cards with correct aggregate stats (29/13/3/45 for the mock data); roster
shows chips 10 All / 3 Not submitted / 3 Awaiting review / 2 Returned /
2 Approved and the `7 of 10 submitted` counter; the Returned filter isolates
the 2 revision rows with visible note callouts and editable scores; search
`hann` narrows to 1 row; mobile 390 px stacks id → status → score → action.
Full suite 457/459 (only the 2 live-PostgreSQL preflight tests, environmental);
JS dynamic-gap audit 0 strong gaps, menu audit 0, nested-template audit clean.

## 2026-12-13 — the refreshed college logo is used everywhere, start to end

The registrar supplied the refreshed official badge (600×600 master,
653 KB — replaces the retired 500×500 export) and asked for it to be used in
every place across the system, from the first login page to the last printed
document. Because the whole codebase funnels through the single asset
`frontend/opc-logo.png`, the master file was swapped in place and every
reference was made stale-proof and favicon-complete.

### What changed

- `frontend/opc-logo.png` — replaced with the 600×600 official master
  (md5 10f5b48d81cf802fd81d25462b599b6f). Every consumer updates at once:
  20 live pages, CSS watermarks, the JS slip header, and the backend PDF
  grade-report branding (sharper 56×56 pt print badge).
- **Cache-busting `?v=20261213`** applied to every reference so no visitor
  ever sees the cached 500×500 badge: all 20 live `<img src="opc-logo.png">`
  tags, `script.js` profile-photo onerror fallback, `student-grades.js` slip
  header, and the four `url("/opc-logo.png")` background/watermark rules in
  `style.css` (ID-card front header, back watermark, login scenes).
- **Favicon added** — `<link rel="icon" type="image/png" href="opc-logo.png?v=20261213">`
  now sits in the `<head>` of every live page (there was no favicon before),
  so the badge also marks the browser tab from login to portal.
- `frontend/verify.html` — logo src switched from the absolute
  `/opc-logo.png` to the relative path so the document-verification page
  renders its badge under every deployment shape, not only behind the
  express static root.
- `scripts/apply_logo_everywhere.js` — NEW auditable sweep that performed the
  cache-bust + favicon insertion (20 html + 3 js/css files) and prints a
  per-file change report.
- `tests/logoEverywhere.test.js` — NEW 5-test lock: the deployed logo IS the
  600×600 master; every live page shows the badge AND carries the favicon;
  every html/js/css reference is cache-busted (no unversioned refs left);
  backend PDF branding still reads the same master.
- `tests/loginV7Design.test.js`, `tests/studentLoginDesign.test.js`,
  `tests/registrationAccountV7Design.test.js` — logo-markup assertions now
  accept the `?v=` cache-bust suffix (same pattern as the stylesheet links).

### Verification

Playwright sweep over all 20 live pages (`scripts/logo_everywhere_shot.js`):
login family renders the ring badge live (83×83 / 123×123 px); dashboard,
profile, student portal, application, and the five official documents
(transcript, grade report, registration slip, receipt, clearance, ID card
with its watermark) all show the refreshed badge with 0 broken images and
the favicon present. Screenshots in `tmp/logo-sweep/`. Full suite
457/459 — the only failures remain the 2 live-PostgreSQL preflight tests
(environmental, no live database in the build sandbox). Menu / nested-template
/ JS dynamic-gap audits unchanged-clean.

## 2026-12-13 — THE CHANGE BELL: any change by admin / super admin / registrar / teacher notifies automatically

The registrar's rule this pass: when ANY staff member adds or changes anything
in the system — no matter which desk or screen — the staff must hear about it
AUTOMATICALLY. The previous pass made the student-facing events automatic;
this pass closes the staff side for the WHOLE system with one central
mechanism instead of dozens of hand-written calls.

### How it works

- NEW `backend/changeNotify.js` — "the change bell": a single express
  middleware mounted in `server.js` BEFORE every `/api` route. On every
  successful (2xx) mutation from a STAFF session (super_admin, admin,
  registrar, teacher) it looks the method+path up in a declarative event map
  and drops one staff notification into `staff_notifications` — the same
  fan-out table the bell already reads, so it appears live for every staff
  role (20 s polling + toast + swing, unchanged).
- A notification failure NEVER fails the request (best-effort, catch-all,
  fire-on-"finish" so responses are untouched).
- Messages always name the actor: "<username> (<Role>) <did what> <to what>.",
  built defensively from params/body — no "undefined" leakage; each carries a
  deep link straight to the screen the change belongs to (#students, #users,
  #structure, #finance, #teacherGrades, ...).

### Coverage — 60+ events across every desk

User accounts (created / renamed / role changed / password set / activated /
deactivated / deleted / reset request completed), students (registered /
updated / deleted / restored / permanently deleted), academic structure
(colleges, faculties, departments, programs, courses added/updated), academic
calendar (term created / ACTIVATED / closed), results (published / removed),
grade corrections, grading policy (repeat + scale), portal account creation,
teacher gradebook (course assignment, settings, grade-file upload, submit,
submit-batch, review decision), promotions, attendance, finance
(payment / fee charge), sponsors, ID cards (photo / issued), documents,
clearance (opened / check decided / cancelled), discipline decisions (recorded /
attachment / reinstate / resolve / extend / cancel), application decisions,
bulk imports (structure / terms / students), SYSTEM RESTORE, and student
announcements.

### No double bells, no noise

- Already-notifying flows stay silent in the bell map: password-reset
  requests, new online applications and grade complaints (each keeps its own
  targeted staff notification).
- Self-service and public mutations never notify: login/logout, own-language,
  own password, the whole applicant account flow, read receipts, restore
  dry-run preview.
- Student-facing notifications (clearance, finance, ID card, promotion,
  admission, grade publication) are unchanged — the bell adds the STAFF
  layer on top.

### Locked forever

- NEW `tests/changeNotify.test.js` (11 tests, registered in package.json):
  1. TOTAL COVERAGE — statically scans EVERY mutation endpoint in every route
     file and FAILS unless it is mapped or consciously excluded, so any
     future endpoint silently skipping the bell is caught at test time
     (65+ endpoints scanned);
  2. matcher resolves parametrized / trailing-slash / query paths to the
     right event and stays silent on the excluded list;
  3. message building carries actor + role + object with no placeholder
     leakage; dynamic titles (deactivation vs activation, charge vs payment);
  4. middleware behaviour with an injected notifier: exactly one bell per
     successful staff mutation, silence on 4xx/5xx, on applicant sessions and
     on unauthenticated paths; a notifier crash never breaks the request; GET
     requests are not wrapped at all;
  5. `server.js` mounts the bell before every route.
- `backend/notifications.js` — usage-map header now documents changeNotify.js.

### Verification

Full suite 468/470 (only the 2 live-PostgreSQL preflight tests remain
environmental failures). Menu audit 0, nested-template audit 0 strong /
0 key, JS dynamic-gap audit clean — all unchanged from baseline.

## 2026-12-14 — v6.5 "SaaS flat" dashboard layer (quick actions + flat data rows)

The registrar approved evolving the staff dashboard toward a SaaS layout.
The notification half of that plan (topbar bell, inbox, toasts, 20 s live
polling) already shipped on 2026-12-13 together with the change-bell
middleware, so this round delivers the two remaining pieces:

### Quick actions strip (role-gated SaaS command row)

- NEW `#quickActions` strip in `index.html`, placed between the dashboard
  hero and the academic-term panel: one-click tiles for the screens each
  role uses most — Register student, Student directory, Grade review,
  Reports, Course results, Grade corrections, Manage users, Fees &
  payments, Academic calendar, My gradebook.
- ZERO new permission logic: every tile reuses the exact role classes the
  sidebar already uses (`registrar-admin-only`, `admin-only`,
  `grade-reviewer`, `grade-corrector`, `teacher-only`, `staff-only`) and
  starts inline `display:none`, so `script.js`'s session gate unhides the
  right subset with no flash of unauthorized content. Verified live per
  role via Playwright + mocked session: super admin 9 tiles, registrar 4,
  teacher 2.
- Every tile target is a real `script.js` navigation function; the test
  suite now fails if a tile ever points at a function that does not exist.

### NEW `frontend/dashboard-v65.css` — the flat refinement layer

- Loads on index.html ONLY, AFTER dashboard-v64.css (same identity rule
  the v64 test enforces; cache-busted `?v=20261214`).
- Quick actions: 4-column SaaS grid (4/3/2/1 responsive), flat white
  tiles, icon chips, hover lift, `:focus-visible` ring, ellipsized labels.
- Flat data rows: `main .promotion-row` and `main .grade-row` (finance,
  attendance, sponsors, ID cards, documents, promotions, calendar lists)
  become white hairline surfaces with muted secondary text — no glass
  blur, no shadow stacking, so dense lists read like SaaS tables. The
  semantic left rail (e.g. promotion-eligible green) is preserved.
- Inherits the v64 `--v64-*` token system (no new palette) and mirrors
  the v64 `prefers-reduced-motion` contract.

### i18n

- 21 new keys (`quickActionsAria` + 10 tile labels + 10 hints) shipped in
  ALL THREE dictionaries (en / om / am), reusing the official sidebar
  terminology for om and am. Menu i18n audit stays at 0 gaps.

### NEW `tests/saasDashboardV65.test.js` (8 tests, registered in package.json)

Locks: load order style.css < v64 < v65 with cache-bust; v65 referenced by
index.html only; strip staff-gated + hidden until session load; every tile
carries exactly one real role class and a REAL script.js function; every
strip string ships en/om/am exactly once; flat layer targets the real row
classes, collapses responsively, reuses v64 tokens and adds no new blur.

### Known pre-existing item (unchanged, noted for the next round)

The dashboard hero ("REGISTRAR OVERVIEW") and its action buttons are not
role-gated, so a teacher reaching the dashboard via deep link sees that
hero text; the quick actions themselves are correctly gated.

### Verification

Full suite 476/478 (only the 2 live-PostgreSQL preflight tests remain
environmental failures, same as baseline). Playwright visual check for
super admin / registrar / teacher confirms the gate per role and clean
rendering inside the glass theme.

## 2026-12-14 — v6.5 "SaaS flat table tools": role-gated heroes + directory pagination + list filter bars

The registrar said "go safely", so this round finishes the two pieces the
previous v6.5 round explicitly left open — the flagged hero gap and the
functional half of the flat-data-table plan (the previous round shipped the
flat STYLING; this round ships the table TOOLS).

### 1. The dashboard hero is now role-gated (fixes the flagged known item)

- The registrar hero ("REGISTRAR OVERVIEW") carries `registrar-admin-only`
  and starts `display:none`, exactly like the quick-actions strip, so
  `script.js`'s session gate unhides it for super admin / admin / registrar
  and it never flashes for anyone else.
- NEW teacher hero ("TEACHER OVERVIEW" / "My teaching dashboard") with
  `teacher-only`: a deep-linking teacher now lands on their own hero whose
  two buttons are the screens they actually use — Student directory and
  My gradebook (both real `script.js` functions, verified by click-through
  in Playwright). Labels reuse the already-translated quick-action keys, so
  no duplicated copy.

### 2. Student directory pagination (client-side, composes with filters)

- NEW pagination strip under the directory table: `← Previous` /
  `Page N of M · X students` / `Next →`, 15 rows per page
  (`STUDENT_PAGE_SIZE = 15`), plus a "no students match" empty hint.
- `applyStudentFilters()` stays the ONE gate: it recomputes the matching
  rows into `studentMatchedRows`, resets to page 1 and re-renders; the
  Prev/Next buttons only move the page window (`changeStudentPage`), so the
  visible result is always exactly what the user searched/filtered. Fresh
  loads paginate automatically (loadStudents already ended with the filter
  gate). Page windowing uses a row→index Map, not O(n²) lookups.
- The status line's WORDS live in the HTML as `data-i18n` nodes (Page / of /
  student / students) and the script only fills in the numbers and swaps
  singular/plural — the i18n dynamic-string auditor rejects any English
  sentence composed in script.js, and this keeps the line fully translatable
  without inventing a placeholder-substitution framework.

### 3. Live filter bars for the growing admin lists

- NEW `filterGradeList()` + `applyGradeListFilter()` shared helpers and two
  filter inputs: Correction history ("Filter by course, student, or
  reason...") and the grade-error inbox ("Filter by student, course, or
  status..."). Pure client-side text narrowing of the rendered `.grade-row`s
  — no refetch — and a reload re-applies the current filter so the narrowed
  view survives `loadCorrectionHistory()` / `loadGradeComplaints()`.
- Inputs carry `data-i18n-placeholder` + `data-i18n-aria-label` (no
  visually-hidden label needed) — static audit clean.

### 4. i18n — 11 new keys in ALL THREE dictionaries

`pagePrev, pageNext, pageWord, pageOfWord, pageStudentOne, pageStudentMany,
studentsNoMatch, correctionHistorySearchPlaceholder,
correctionHistorySearchLabel, complaintSearchPlaceholder,
complaintSearchLabel` (en / om / am), reusing established vocabulary
("Itti fufi", "Gara deebi'i", "Gabaasa dogoggora qabxii", ...). The
"TEACHER OVERVIEW" eyebrow ships as a PHRASES entry next to
"REGISTRAR OVERVIEW" (the eyebrows are observer-translated, not keyed).
Both auditors report zero: strong gaps 0, static untranslated 0, key
issues 0 (weak literals unchanged at the 86 baseline).

### NEW `tests/saasTableToolsV65.test.js` (9 tests, registered in package.json)

Locks: registrar hero gated + teacher hero gated with real functions and
translated labels; pagination markup wired to `changeStudentPage` with the
empty hint; the filter gate recomputes matches and resets to page 1, the
page window uses a Map and no English status sentence is composed in
script.js; both filter bars wired and reload-proof; all 13 new keys in
en/om/am exactly once; "TEACHER OVERVIEW" in the phrase table; the v65 css
styles the new controls with v64 tokens and still adds no blur.

### Verification

Full suite 485/487 (only the 2 live-PostgreSQL preflight tests remain
environmental failures, same as baseline). Playwright
(`scripts/saas_tables_shot.js`, mocked session/APIs) confirms: registrar sees
the registrar hero and never the teacher hero; teacher sees "My teaching
dashboard" and its gradebook button navigates to #teacherGrades; 42 mocked
students paginate 15/15/12 across "Page 1 of 3 · 42 students", Next moves to
page 2 with Prev enabled, searching "Zelalem" narrows to 5 rows, a
no-match search shows the empty hint and hides the strip; the correction
history filter narrows 6 rows to exactly the 2 matching "CS-101".
Screenshots: tmp/saas-tables-shots/.

## v6.6 — Sidebar menu groups + dashboard de-duplication (2026-12-14)

User report: "saas system is confused to side panel menu dashboard". Two
root causes found and fixed:

1. **The side panel was still one flat wall.** The sidebar listed all 29
   menu links under a single "MAIN MENU" title, so a super admin scrolled
   an unscanned wall while the SaaS dashboard beside it pretended
   everything was organized. The menu is now grouped into five labeled
   sections — `OVERVIEW` (Dashboard), `STUDENTS` (Students, Archived,
   Register, Online Applications, ID Cards, Documents, Promotion,
   Clearance, Graduation), `ACADEMICS` (Programs, Departments & Programs,
   Calendar, Attendance, Course Results, Grade Review, Grade Corrections,
   My Grades, Transcripts, Decisions, Reports), `FINANCE` (Fees &
   Payments, Sponsors, Financial Reports) and `ADMINISTRATION` (User
   Management, Audit Log, Export & Backup, Restore Data, Admin desk).
   Headings reuse the existing glass `sidebar-section-title` style;
   spacing rules live in `dashboard-v65.css`. Every one of the 29
   `data-page` targets survives the reorganization, and every role class
   (`admin-only`, `registrar-admin-only`, `grade-reviewer`,
   `grade-corrector`, `registrar-only`, `teacher-only`,
   `dashboard-nav`) is unchanged — permission logic is untouched.

2. **The same jumps appeared three times on one screen.** The dashboard
   heroes carried their own buttons ("View students" / "+ Register
   student"; teacher: "Student directory" / "My gradebook") directly above
   the v6.5 quick-actions strip offering the same destinations. Both hero
   action rows are removed — the quick-actions strip is now the single
   shortcut row, and the heroes keep only their eyebrow, title and
   description. (The `dashboard-primary-action` class remains on the
   Exports page "Download data backup" link, which is unrelated.)

**Empty groups hide themselves.** `refreshSidebarGroups()` in script.js
runs right after the role-gating block and drops any group heading left
with zero visible links, so a teacher never sees empty FINANCE /
ADMINISTRATION headings and a registrar never sees ADMINISTRATION.

**i18n.** The five headings ship as PHRASES entries next to "MAIN MENU":
`OVERVIEW` (om OVARVIYUU / am አጠቃላይ እይታ), `STUDENTS` (BARATTOOTA /
ተማሪዎች), `ACADEMICS` (BARNOOTAA / ትምህርት), `FINANCE` (MAALLII / ፋይናንስ),
`ADMINISTRATION` (BULCHINSAA / አስተዳደር).

### NEW `tests/saasSidebarGroups.test.js` (8 tests, registered in package.json)

Locks: the five headings exist in reading order; all 29 data-pages still
present with no duplicates; role classes survive the reorganization
(spot-checks on archivedStudents, registration, gradeReview,
gradeCorrections, gradeComplaints, teacherGrades, dashboard); every
heading sits directly before its first member link (contiguous groups);
`refreshSidebarGroups` is defined and called AFTER the role-gating block
counting only links gating left visible; neither hero contains any
`<button>` and `dashboard-hero-actions` is gone while the quick-actions
strip remains; the five headings translate in om+am; dashboard-v65.css
styles the grouped headings.

### Verification

Full suite 493/495 (only the 2 live-PostgreSQL preflight tests remain
environmental failures, same as baseline; +8 new tests). Playwright
(`scripts/sidebar_groups_shot.js`, scripts stripped + CSS-forced
super-admin view) confirms the grouped sidebar renders in the glass style
with clean section spacing and the dashboard shows heroes without jump
buttons, the quick-actions strip, term panel and stat cards intact.
Screenshots: /tmp/v66-shot/.

## v6.7 — Sidebar navigation styles: accordion + expanding rail + overlay drawer + floating (2026-12-14)

User recommendation: choose from the eight classic sidebar patterns
(overlay, push, reveal, icon rail, expanding, accordion, two-level,
floating). For a many-page SaaS dashboard the four that fit are
implemented with ONE header toggle (`#sidebarToggle`) driving them:

1. **ACCORDION** — the five v6.6 groups (OVERVIEW / STUDENTS / ACADEMICS /
   FINANCE / ADMINISTRATION) now live in `.sidebar-group` containers whose
   heading is a real `<button class="sidebar-group-toggle">` with a
   rotating chevron and `aria-expanded`. Clicking toggles the links in
   place; per-group state persists in `localStorage` (`ucrsmSidebarGroups`)
   and survives reloads.
2. **EXPANDING ICON RAIL (desktop)** — the toggle collapses the panel to a
   76px icon rail via `body.sidebar-rail { --sidebar-width: 76px }`: labels
   hide (font-size 0), icons stay centered, group headings collapse to
   `•` markers, the brand keeps only the logo. Content reclaims the gutter
   (260 -> 76). Hovering the rail overlays the full labels at 288px with a
   soft shadow — the reserved gutter never changes on hover, so the page
   never reflows. Rail state persists (`ucrsmSidebarRail`); links carry
   native `title` tooltips.
3. **OVERLAY DRAWER (mobile ≤700px)** — replaces the old stacked menu
   block: the sidebar is fixed, off-canvas (`translateX(-105%)`), and the
   same toggle slides it in over `#sidebarBackdrop`. Escape, backdrop
   click, choosing a destination, or resizing back to desktop close it.
4. **FLOATING feel** — rounded outer corners (`border-radius: 0 18px 18px
   0`) + soft shadow on the glass panel, desktop and drawer alike.

The other four styles were deliberately rejected: overlay/push/reveal are
mobile-drawer variants already covered by the overlay drawer, and a
two-level sidebar would duplicate the accordion groups. No new
`backdrop-filter` is added; the v64 glass stays untouched. Reduced-motion
users get the new transitions disabled.

**Empty-group hiding rewritten.** `refreshSidebarGroups()` now walks
`:scope > .sidebar-group` containers and hides any group left with zero
role-visible links (a teacher never sees FINANCE/ADMINISTRATION) — same
call site, after the role-gating block. `initSidebarNav()` wires accordion
memory, rail persistence, drawer lifecycle and rail tooltips.

**i18n.** `sidebarToggle` ships in en ("Menu"), om ("Meenyuu") and am
("ሜኑ"); group headings keep translating through the existing PHRASES
entries. The dynamic-string auditor gained one accepted rule for
`matchMedia` viewport probes (`(max-width: NNNpx)`) — CSS queries, never
rendered text; strong gaps stay 0, weak gaps stay at the 86 baseline.

### NEW `tests/sidebarStylesV67.test.js` (8 tests) + updated `tests/saasSidebarGroups.test.js` (8 tests)

Locks: one toggle with aria-controls + translatable label; backdrop
element; five named accordion groups with toggles + chevrons; localStorage
keys and controller wiring; drawer closes from backdrop/Escape/navigation/
resize; viewport-based drawer-vs-rail decision; all four CSS patterns
(reserved 76px rail var, 288px hover overlay, off-canvas drawer, collapsed
accordion, reduced-motion) with zero added blur; en/om/am toggle label;
all 29 menu items + role classes intact.

### Verification

Full suite 501/503 (only the 2 live-PostgreSQL preflight tests remain
environmental failures, same as baseline; +8 new tests, auditor 0 strong
gaps). Playwright (`scripts/sidebar_styles_shot.js`, mocked session/APIs)
passes 12 behavioural checks: 5 groups render; STUDENTS collapses with
aria-expanded=false and survives a reload; the rail collapses to 76px with
labels hidden while main reclaims the gutter (260 -> 76); rail hover
overlays labels at 288px with zero content reflow; rail state persists;
mobile starts off-canvas, the drawer slides in over a lit backdrop and
Escape closes it; a teacher sees empty FINANCE/ADMINISTRATION hidden with
My Grades visible. Screenshots: tmp/sidebar-v67-shots/.

---

## V11 — SaaS menu becomes a sidebar setting; OTP email verification ported

Two changes on the December-14 archive (which carries the v6.5/v6.7
dashboard work, the Admin desk and the ops hardening on a parallel line
that did not include the V10 delivery — V10 is re-applied here on top).

### 1. SaaS menu removed from the pages, kept as a sidebar setting

Client request: "remove saas menu on whole pages keep saas mode seeting
on side bar setting".

- The v6.5 SaaS quick actions menu (the only SaaS-branded menu in the
  app, and only on index.html) no longer ships visible: the strip starts
  hidden and is NOT in the staff-only sweep any more, so no session load
  can force-show it. No other page carries it at all.
- New sidebar SETTINGS section (next to the language control, same glass
  panel) with a "SaaS mode" switch (`#saasModeToggle`, role=switch,
  label + hint fully translated en/om/am; the SETTINGS heading joins the
  PHRASES group-heading map). script.js: `ucrsmSaasMode` localStorage
  key, `saasModeOn()` reader, `applySaasMode()` — the strip appears only
  for a signed-in staff role (super_admin/admin/registrar/teacher) AND
  with the switch on; the choice persists per browser like the rail and
  accordion preferences. Toggling re-applies immediately; session load
  re-applies after role gating.
- dashboard-v65.css styles the switch (track, sliding thumb, azure
  checked state, focus-visible ring) consistent with the v6.7 sidebar.

### 2. V10 OTP email verification re-applied on this base

- backend/routes/applications.js: `applicant_otp_codes` table (codes
  stored only as SHA-256 hashes), `POST /account/otp/start` (already-
  registered refusal, 45s resend window, nodemailer delivery, 502 on
  mail failure — never a fake success), `POST /account/otp/verify`
  (5 wrong attempts max, constant-time compare, single-use signup token
  valid 15 minutes), and POST /account now REQUIRES the verified,
  email-bound, unconsumed token.
- frontend: the four-view V7 account card gains the animated OTP step
  (six boxes, auto-advance/backspace/arrows/paste, auto-verify on the
  sixth digit, staggered pop-in, filled bounce, error shake, success
  pulse + check mark, 45s resend countdown, reduced-motion off switch).
  The registration page keeps its staff-account exits.
- i18n: the OTP strings ship in en/om/am; the six digit labels REUSE the
  existing `otpDigit1..6` keys (shared with otp-verification.html) so no
  key is duplicated.
- tests: registrationOtpFlow.test.js (10 contract tests) and
  saasModeSetting.test.js (6 preference tests) added;
  saasDashboardV65/saasSidebarGroups now lock the hidden-by-default
  contract; registrationAccountV7Design counts include the fourth view
  (4 CTAs, 4 arrows, 8 links).

### Verification

Full suite 596 tests: 537 pass / 59 fail — the 59 are byte-for-byte the
same failures as the pristine December-14 archive baseline (stale
V3–V6 login design tests and live-PostgreSQL/live-MySQL preflight
tests; ECONNREFUSED in this sandbox), verified by running the identical
suite against a pristine extraction. Nothing pre-existing regressed;
all 15 new/updated tests pass. Headless-browser E2E against the mock:
SaaS menu hidden by default with the SETTINGS switch visible; toggle ON
reveals the 9 role-gated tiles and persists `ucrsmSaasMode=1`; toggle
OFF removes it again; the OTP flow (step reveal, wrong-code shake,
correct code, check mark, hand-off to the wizard) completes on this
base. Screenshots: v11-saas-menu-removed.png, v11-saas-mode-on.png,
v10-otp-step.png, v10-otp-shake.png, v10-otp-success.png,
v10-registered.png.

---

## V12 — Department Head role, three-stage grade workflow, deadline alerts, decision notifications

Four missions from the December-14 follow-up.

### 1. Department Head account and role

- New role `department_head`: users-table check widened (fresh CREATE +
  constraint migration for existing databases), `users.department_id`
  affiliation column, `users.js` creates the role only with a REAL
  department (validated against `departments`), administrators may manage
  it like registrar/teacher, notifications `STAFF_ROLES` and
  `changeNotify` labels include it.
- Frontend: role card, role option + department picker on the create form,
  Department column in the account directory, `roleLabel` key + full
  en/om/am translations, role badge, menuGap-audited strings.

### 2. Teacher → Department Head → Registrar

- `grade_submissions` gains the `forwarded` stage (+ dept-head reviewer
  columns and constraint migration): teacher submits → department head
  approves/returns → registrar approves (publishes) or returns.
- `GET /api/teacher/review` is stage-scoped: a department head sees ONLY
  their department's `submitted` grades (courses joined through programs →
  departments); the registrar sees only `forwarded`. `PUT /review` enforces
  the stage-per-role rule (department heads can never publish).
- Teacher's pages speak the new flow ("Awaiting department head",
  "Forwarded to registrar"); the review page renders per stage with
  "Approve & forward to Registrar" vs "Approve & publish".
- Alerts follow the submission: submit → department head(s) of the course's
  department (admins as fallback), forward → registrar bell + teacher note,
  return → the teacher with the reason (new `notifyUser` for staff
  accounts; `createNotification` stays student-scoped by design).

### 3. Grade submission deadline alerts

- `academic_terms.grade_submission_end` (migration + term form + a
  `PUT /:termId/deadline` setter with a "Grade deadline" action per term;
  falls back to exam_end → teaching_end).
- `GET /api/teacher/grade-deadline` computes per-course outstanding work
  (pending or returned); when the deadline passed (or ≤3 days), the teacher
  gets a bell alert — once per 24h so it stays visible without flooding —
  and the My Grades page shows the red/amber deadline banner listing the
  exact courses. changeNotify maps the deadline setter to the staff bell.

### 4. Self-registration decision notifications

- The confusing "Decision history" heading is now "Application decisions"
  (translated om/am).
- Approving/rejecting now ALSO bell-notifies super_admin/admin/registrar
  with the full decision: reference · applicant · programme · Decision ·
  reviewer · email outcome ("Email FAILED … follow up").
- The applicant's portal notification carries programme, reviewer, date and
  the registrar's note.
- "Email failed" is actionable: `POST /api/applications/:id/resend-email`
  (registrar/admin) retries the decision email; a "Resend decision email"
  button appears on failed/skipped rows. Audits cover the retry.

### Verification

Full suite 608 tests: 549 pass / 59 fail — the 59 are byte-for-byte the
pristine archive baseline (stale V3–V6 login design tests + live-DB
preflight tests; verified by sorted-name diff against a pristine
extraction). +12 new tests (departmentHeadWorkflow) and updated contracts
in teacher-review-concurrency / notifications / changeNotify / auditors /
teacherGradesRedesign. Headless E2E: department head signs in and sees the
department-stage queue with forward/return; teacher sees the overdue
deadline banner with per-course counts; admin sees the Department Head
role + department column and the Application decisions section with the
resend action. Screenshots: v12-dept-head-review.png,
v12-deadline-banner.png, v12-users-dept-head.png,
v12-application-decisions.png.

### V12.1 — "Choose a valid account role." when creating a Department Head

Diagnosis: the delivered code already accepts the role — `validRoles` in
`backend/routes/users.js` (create + role-change) contains
`department_head`, verified inside the shipped zip. That error string is
returned ONLY by POST /api/users when the SERVER process still runs the
pre-v12 module: browsers load the new frontend files immediately, but Node
keeps the old route code until restart. Fix on the deployment side: restart
the backend (`node server.js`) after replacing the files.

Hardened anyway, so one restart fully heals every layer:

- The v12 migration now sweeps EVERY CHECK constraint on `users` (and on
  `grade_submissions`) regardless of its name — a database whose old
  constraint was created under a different name used to keep the narrow
  role list silently, which would reject `department_head` at INSERT time.
- If such a stale database rule ever surfaces, POST /api/users now answers
  with an actionable 503 ("Restart the server once so the Department Head
  migration runs, then create the account again") instead of a bare 500.
- New tests in tests/departmentHeadWorkflow.test.js cover both behaviours
  (14 total, all green). Full suite: 551 pass / 59 fail — unchanged from
  the verified pre-change baseline.

### V12.2 — SaaS mode removed completely + Department Head proven end to end

1. SaaS mode removal (user request: "remove it completely"). The sidebar
   SETTINGS switch, the dashboard quick-actions strip, `applySaasMode` /
   `saasModeOn` / `SAAS_MODE_KEY` / `sessionRole`, all quick-action i18n keys
   in en+om+am, and every quick-action CSS rule are gone; `scripts/remove_
   saas_mode.js` performed the cuts with anchored assertions. The v6.5
   flat-table pagination/filter utilities and the grouped sidebar remain —
   they are independent features. Zero "saas" references left in frontend/.
   Deleted tests/saasModeSetting.test.js; rewrote saasDashboardV65 to lock
   the REMOVAL; updated saasSidebarGroups + two stale v6.5 hero tests.

2. Department Head creation: proved against a REAL PostgreSQL (pgserver) +
   the REAL express server — scripts/e2e_dept_head.sh, 6/6 PASS:
   sign-in as super admin → department via POST /api/structure/departments
   → POST /api/users {role: department_head} → 201 → the new head signs in
   with role=department_head → /api/health reports 12.2 → role "dean" is
   rejected 400 → the DB CHECK accepts department_head and rejects "dean"
   (CheckViolation). The "Choose a valid account role." symptom on
   deployments is a STALE BACKEND PROCESS: browsers load fresh static files
   but Node keeps old route code until restart.

3. Version diagnostic: new public GET /api/health reports the running
   backend version; the account panel shows "Backend v12.2 — up to date",
   or an explicit "restart the server to enable Department Head creation"
   warning when an older process answers. Strings ship om+am through
   PHRASE_PATTERNS (nested-template auditor: zero gaps again).

4. npm test now includes tests/departmentHeadWorkflow.test.js. Full suite:
   545/604 pass, failure set identical to the pre-change baseline (35
   unique pre-existing items, none new).

### V12.2.1 — the "v?" badge explained; one true /api/health

User report: the account badge showed "Backend v? is outdated". Root cause
mapping: the PRE-12.2 backend still has its legacy auth-required
/app/api/health (DB-name check). The badge fetch hits it unauthenticated,
receives the 401 JSON ({"success":false,"message":"Please sign in…"}), which
parses fine but carries NO version — hence "v?". This is itself the proof
the deployment runs an old process.

- Removed the legacy requireAuth'd /api/health from server.js (it had no
  callers; /healthz remains the public DB probe). There is now exactly ONE
  /api/health — the public version report — and a test pins that a duplicate
  can never shadow it again.
- The badge now distinguishes three cases with explicit fixes: up to date /
  answered-but-older-build ("no version reported") / did not answer. All
  messages ship om+am (nested-template auditor: zero gaps).
- e2e now also asserts GET /healthz → {"status":"ok"}: 7/7 PASS.
- New DEPLOY-RESTART.md ships in the zip root: stop → start-from-the-updated-
  folder → verify, for Windows services/pm2 and Linux systemd/pm2/nohup.

### V12.2.2 — Department Head dropdown never appeared (the real creation bug)

User report (screenshot): after the restart the badge read "Backend v12.2 —
up to date", yet creating a Department Head still failed with "Choose the
department this Department Head leads." — and NO department dropdown was
visible.

Root cause: index.html ships `<select id="newUserDepartment" hidden>` (a
BARE select, no wrapper), but toggleNewUserDepartment() toggled
`#newUserDepartmentWrap` — an element that exists NOWHERE in the project.
`if (wrap)` was always null, so the hidden attribute was never lifted: the
dropdown stayed invisible forever and every POST went out with
department_id=null, which the server correctly rejected.

- toggleNewUserDepartment() now toggles the shipping select's own hidden
  attribute. No new markup needed — the element was there all along.
- populateNewUserDepartments() no longer fails silently: if /api/structure
  errors, the dropdown itself shows "Departments could not be loaded —
  reopen this page" (om+am shipped).
- createUser() guards client-side: department_head without a selection gets
  the actionable message instantly, no wasted POST.
- The workflow test now pins the HTML↔JS pairing (the select ships hidden;
  the toggle targets THAT select; zero references to a phantom wrapper) —
  the exact gap that let this slip through v12.2's tests.
- e2e gained "GET /api/structure feeds the dropdown" (departments > 0):
  8/8 PASS against real PostgreSQL + real server.

### V12.2.3 — missions status sweep + form corner cleanup + suite hygiene

Status sweep of the outstanding mission list (verification, not guesswork —
each item confirmed against code + tests):

- Department Head creation: DONE (v12.2.2 fix verified by 16/16 workflow tests
  and the e2e below).
- SaaS mode removal: DONE in v12.2 and test-locked ("no strip markup, no
  toggle, no applySaasMode, no orphan i18n keys" — saasDashboardV65).
- Teacher → Dept Head → Registrar approval chain: DONE — two-stage
  /api/teacher/review (approve / return-with-note), departmentStage
  forwarding, FOR UPDATE locking, post-commit notifications to the teacher.
- Deadline-end teacher alert: DONE — persistent alert once the deadline
  passes with grades still unsubmitted (teacher.js), entry lock enforced.
- Decision history notification: DONE — approval provisions the applicant's
  portal bell ("Admission approved" with student number, programme, reviewer,
  registrar note), staff bell carries the email-delivery outcome, and
  POST /:id/resend-email retries a failed decision email.
- Email verification + OTP v10: DONE — applicant_otp_codes (10-minute code
  TTL, 15-minute token TTL, 45-second resend wait, 5 attempts), the six
  v7-otp boxes animate (staggered pop-in, per-digit bounce, shake on error,
  green pulse on verify, reduced-motion honoured), OTP mail failures are
  caught and surfaced.
- Corner decorations: REMOVED this round (see below).

Changes this round:

1. Removed the V7 corner brackets from the online-registration form (element
   + css + header comment). On the deployed build they collapsed onto the
   card's top edge as stray curved hooks at the form's top-left/top-right.
   The dark glass card, gold accents and logo watermark are untouched;
   a headless screenshot of #accountCard confirms clean corners.
2. Deleted the retired applicant-chat.js leftover (no HTML references; its
   removal was already committed — eb71ee3 — but the archive snapshot
   brought the file back).
3. Retired five superseded design-lock tests to dated .bak files (login V3 /
   V4 / V6, footer revision lock, applicant chat design). They locked
   intentionally replaced designs and blocked the suite from ever going
   green; the current-design locks (loginV7Design, registrationAccountV7,
   footerCurrent) stay active.
4. Retired teacher-mysql-concurrency.test.js to .bak — its scenario is fully
   ported to PostgreSQL (teacher-postgres-concurrency), which now runs GREEN
   against a real server via scripts/run_concurrency_tests.sh (role
   provisioning included).
5. Hardened scripts/e2e_dept_head.sh against leaked processes: it now evicts
   stale "node backend/server.js" instances and stale pg-e2e-data holders
   before booting. (A leaked 13:48 server on port 5111 made two e2e runs
   answer from a dead database — "relation users does not exist".)

Verification: full suite *.test.js all green (only the PG concurrency file
needs its runner, which passes 1/1); real-server e2e 8/8 PASS on fresh
PostgreSQL.
