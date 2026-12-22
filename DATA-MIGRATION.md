# UCRSM Data Migration Runbook — MySQL to PostgreSQL (Phase 2, full data)

This is the production procedure for moving **all application data** from MySQL to
PostgreSQL. It extends the original 9-table (authentication/audit) migration to the
complete schema: **41 tables, every business record** (students, programs, courses,
enrollments, results, attendance, finance, clearance, documents, applications, audit,
staff notifications).

Two scripts do the work:

| Script | Purpose | Writes to |
| --- | --- | --- |
| `migrate-mysql-to-postgres.cjs` | Full data copy inside one PostgreSQL transaction | PostgreSQL only |
| `verify-mysql-postgres-data.cjs` | Row-by-row SHA-256 content comparison after the copy | Neither (read-only) |

## What the migration script does

1. **Preflight** — verifies all 41 tables exist on both sides and are reachable.
2. **Copy** — in one `BEGIN ... COMMIT` transaction:
   - `TRUNCATE`s the PostgreSQL target tables (this clears the reference rows the
     schema initializers seeded: default grading scale, bootstrap admin, repeat policy),
   - inserts every MySQL row in **foreign-key-safe order** (parents before children:
     colleges → faculties → departments → programs → students → ... → student_number_sequences),
   - converts values per the PostgreSQL column types:
     `tinyint(1)` → `boolean` (0/1 → false/true), `0000-00-00`/empty dates → `NULL`,
     `LONGTEXT` → `text`, JSON stays text,
   - **preserves identity values** — every PostgreSQL identity sequence is set to the
     next MySQL `AUTO_INCREMENT` value, so new inserts continue without ID collisions,
   - **verifies every table's row count** against the live MySQL source before committing.
3. On any error the transaction **rolls back** — PostgreSQL is left exactly as before.

## Preconditions

- The PostgreSQL database already contains the schema: start the backend once
  (`npm start`) so all 20 schema initializers run, then **stop the backend**.
- The **MySQL application must be stopped** (or in maintenance) during the copy so
  source data does not change mid-migration.
- Connection environment variables:

```bash
DB_HOST=... DB_PORT=3306 DB_USER=... DB_PASSWORD=... DB_NAME=ucrsm
PGHOST=... PGPORT=5432 PGUSER=... PGPASSWORD=... PGDATABASE=ucrsm
```

## Cutover sequence

1. Stop the UCRSM application (both MySQL-mode and any PostgreSQL test instance).
2. Take a final MySQL backup (`mysqldump --single-transaction ucrsm > backup.sql`).
3. Ensure PostgreSQL schema exists (start backend once, stop it).
4. Run the migration (equivalently `npm run migrate`):
   ```bash
   node migrate-mysql-to-postgres.cjs
   ```
   Expected result: `DATA MIGRATION SUCCESSFUL`, 41 tables, all row counts verified.
   Tables that exist only in PostgreSQL (the staff notification tables) print
   `0 records (no MySQL source table)` — that is expected, not a failure.
5. Verify content (equivalently `npm run verify-data`):
   ```bash
   node verify-mysql-postgres-data.cjs
   ```
   Expected result: `DATA CONTENT COMPARISON PASSED`, 0 mismatches.
   This hashes every row on both engines and compares them; boolean, timestamp and
   date columns are normalized so engine type differences do not cause false alarms.
6. Point the backend at PostgreSQL (`.env`: `PGHOST`, `PGUSER`, `PGPASSWORD`,
   `PGDATABASE`, `PGPORT`) and start it. Spot-check the UI: student list, a grade
   report, finance ledger, one audit log page.
7. Keep the MySQL server running read-only for a fallback period. Do not write to it.

## Go-live hardening checklist (do these before users are allowed in)

1. **Least-privilege role.** Run `node scripts/create-app-role.cjs` once (it needs
   an admin connection: `PGADMINUSER=postgres PGADMINPASSWORD=...`), then point
   `.env` at the generated `ucrsm_app` credentials. The application role owns the
   schema objects it needs for the self-migrating initializers but is not a
   superuser. Restart the backend afterwards. Details, verification steps and the
   stricter DML-only target model: `SECURITY-HARDENING.md` section 2.
2. **Rotate every secret** that ever left the machine: the registrar password
   (`REGISTRAR_PASSWORD`), the break-glass `ACCOUNT_RECOVERY_CODE`, and the Gmail
   app password (Google Account → Security → App passwords: revoke the old one,
   create a new one, put only the new one in `.env`).
3. **Production mode.** `NODE_ENV=production` in `.env`; put the app behind an
   HTTPS reverse proxy and set `TRUST_PROXY=1` so request origins are evaluated
   from `X-Forwarded-*` headers.
4. **Nightly backups.** Schedule `npm run backup-db` (see `BACKUPS.md` for the
   cron/Task Scheduler lines, the off-site copy step and the full restore drill).
   Do one restore drill into a scratch database and delete the drill database
   afterwards — the drill was verified on 12 December 2026: 0 errors, 41/41 tables,
   row counts identical.
5. **Smoke test.** `node scripts/audit_menu_gaps.js`, `npm test`, then a manual
   pass over: login, student registration, teacher grade submission + review,
   notifications bell, finance receipt, ID card. Run the suite once with an admin
   connection — `PGADMINUSER=postgres PGADMINPASSWORD=... npm test` — so the
   PostgreSQL concurrency scenario (`tests/teacher-postgres-concurrency.test.js`)
   executes instead of skipping; it proved on 12 December 2026 that a stale grade
   submission is rejected after a reassignment or grade-entry closure commits first.

## Known behaviour notes

- The migration is idempotent-safe to re-run: each run truncates and re-copies the
  full data set inside one transaction. Never re-run it after users have started
  writing to PostgreSQL — that would erase their new records.
- `course_enrollment_repair_backup` exists only in the legacy MySQL dump and is
  intentionally **not** migrated (the application schema has no such table).
- MySQL rows referencing missing parents that PostgreSQL foreign keys reject cannot
  be copied; the migration stops with a constraint error naming the table. Fix the
  orphan rows in MySQL first (this validation found none in the 1-Dec-2026 data).
- Sequence values come from `information_schema.TABLES.AUTO_INCREMENT`; after
  migration, new PostgreSQL IDs continue exactly where MySQL left off.
- The staff notification tables `staff_notifications` and `staff_notification_reads`
  (the staff bell behind Notifications → Send) are part of the 41-table list; earlier
  runs of this runbook covered only 39 tables and left those two behind. If PostgreSQL
  was already migrated with the old 39-table script, re-run the migration once before
  cutover so the staff notification history is carried over too.

## Validation already performed (6 December 2026)

The full pipeline was validated end-to-end against a restored copy of the live MySQL
dump (1 Dec 2026 snapshot): 46/46 structural checks passed, 331/331 rows compared
byte-identical (0 mismatches), identity sequences preserved, and the real backend
server booted against the migrated PostgreSQL and served migrated data
(`GET /api/applications/programs` returned the migrated programs).
