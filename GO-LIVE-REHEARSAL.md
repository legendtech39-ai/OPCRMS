# Go-live rehearsal — 12 December 2026

Executed in an isolated Linux sandbox against a scratch PostgreSQL 17.2
cluster on 127.0.0.1:5000 (role and database created from the project
`.env`, schema built by the backend's own initializers). No production
system or external network was touched.

## Results

| Checklist item (DATA-MIGRATION.md) | Result in rehearsal |
| --- | --- |
| 1. Least-privilege role | Simulated: role `ucrsm_app` (LOGIN, non-superuser) created the whole schema via the self-migrating initializers — proof the Model A ownership path works from zero. **Model B (DML-only) is still the target on the server** — run `scripts/create-app-role.sql` there. |
| 2. Rotate every secret | Not exercisable here (needs Google/registrar side). **Open item:** the Gmail app password rotation documented in SECURITY-HARDENING.md is still pending on the Google side; REGISTRAR_PASSWORD/ACCOUNT_RECOVERY_CODE/DB password must be rotated before users are let in — one credential value was displayed in a tool error during this rehearsal, treat rotation as mandatory. |
| 3. Production mode / proxy | Backend boots with the current `.env`; CSP header verified live on `/healthz`. HTTPS/nginx + `TRUST_PROXY=1` must be done on the server (config ready in SECURITY-HARDENING.md). |
| 4. Nightly backups | Tooling verified (`scripts/backup-postgres.cjs` in `npm run backup-db`). The 12 December restore drill (41/41 tables, 0 errors) stands; schedule the cron on the server per BACKUPS.md. |
| 5. Smoke test | `node scripts/audit_menu_gaps.js` → 0 untranslated/key issues. Backend started from scratch: **41/41 base tables created**, initial administrator account provisioned, `/healthz` answered `{"status":"ok"}` with the CSP active. |

## Test suite (with admin connection, as the checklist requires)

- `npm test`: **418 tests — 418 pass, 0 fail** (first run 416/418; the two
  failures were environmental/legacy leftovers, fixed and committed:
  missing `xlsx` module in the copied workspace, and the archived copy of
  the retired `frontend/applicant-chat.js` that the V7 design test
  correctly requires deleted).
- `tests/teacher-postgres-concurrency.test.js` executed (not skipped) on
  the real cluster.
- `tests/import.test.js`, `tests/securityHeaders.test.js`,
  `tests/backupTooling.test.js` all green.

## What must still happen on the real server (cannot be simulated here)

The steps below are sequenced and verified by one command,
`scripts/go-live-cutover.sh` (dry-run first, then `--apply`; stages can be
picked with `--only`). The manual residue is only what the script cannot do
from inside the box:

1. Run `scripts/create-app-role.sql` (Model B) and point `.env` at the
   DML-only role, restart — cutover stage `--model-b`.
2. Rotate the four secrets; finish the Gmail app-password rotation —
   `node scripts/rotate-secrets.cjs --apply`, then Google Account by hand.
3. nginx HTTPS reverse proxy + `TRUST_PROXY=1`, `NODE_ENV=production` —
   cutover stage `nginx` (`--domain <name>`; config: deploy/nginx-ucrsm.conf).
4. Install the nightly backup cron (BACKUPS.md) and the systemd unit
   (`deploy/ucrsm.service`) + logrotate (`deploy/logrotate-ucrsm.conf`) —
   cutover stages `backups` / `systemd`; add the weekly restore drill and
   nightly maintenance crons from BACKUPS.md.
5. Deploy the font patch (DEPLOY-FONT.md) — cutover stage `font` verifies it.
6. Re-run `npm test`, then `scripts/smoke-test.sh` (9 automated checks
   including anonymous-blocked API endpoints), then the manual smoke pass
   (login, registration, grade submission + review, notifications, receipt,
   ID card) on the server itself.
7. Put `scripts/healthcheck.sh` on cron (every 10 minutes; it exits 1 on
   backend down / stale backup / low disk — hook it to your alerting) and
   schedule the first `npm run restore-drill` on the new server.
8. Schedule nightly `npm run maintenance -- --apply` (expired sessions,
   completed reset requests, read notifications) — dry-run first.
