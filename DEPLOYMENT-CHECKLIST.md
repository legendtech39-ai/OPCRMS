# OPCRMS Deployment Checklist

## Before deployment

- Set production environment values in `.env`; never commit `.env` or credentials.
- Use a dedicated PostgreSQL application user, not a database superuser.
- Configure HTTPS and the production hostname.
- Confirm database backup and test a restore to a separate database.
- Confirm the official college profile and document numbering settings.
- Confirm the real official stamp file is available before issuing printable documents.

## Start and verify

- Run `npm ci --omit=dev`.
- Start with `npm start` from the OPCRMS folder.
- Confirm `/api/health` returns `success: true`.
- Confirm published class and exam timetable endpoints return HTTP 200.
- Sign in with a test account for each role and verify menu visibility.
- Confirm Registrar/Admin can publish, cancel, and reschedule schedules.
- Confirm students can view only published schedules and their own private records.

## Security checks

- Rotate any development passwords, recovery codes, and mail credentials.
- Keep maintenance mode available to Super Admin only.
- Confirm audit logging is active.
- Confirm backups are protected and not publicly downloadable.
- Confirm rate limiting, HTTPS, secure cookies, and security headers are active.
- Do not expose `.env`, database credentials, student documents, or private reports.

## Current verification

- Local server on port 4000: healthy.
- Class timetable endpoint: HTTP 200.
- Exam timetable endpoint: HTTP 200.
- Regression suite: 88 passed, 0 failed.
- Browser visual smoke test: still requires manual Firefox verification because browser automation is unavailable in this session.
