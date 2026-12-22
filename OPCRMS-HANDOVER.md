# OPCRMS Handover Guide

## System purpose

OPCRMS manages student registration, academic records, teacher assignments, grades, schedules, examinations, receipts, reports, notifications, and official documents for Oromia Police College.

## Main areas

- Dashboard and Registrar workflow queue
- Student registration and student records
- Teacher assignment and grade workflow
- Academic terms, class schedules, and exam schedules
- Finance, receipts, reports, transcripts, and grade slips
- Applications, clearance, and graduation
- System settings, institution profile, translations, audit history, health, and maintenance mode

## Key role rules

- Super Admin: full system administration and maintenance control.
- Administrator: user, academic, scheduling, reporting, and settings management.
- Registrar: registration, records, grade review, scheduling workflow, and published documents.
- Department Head: department grade review and academic oversight.
- Teacher: assigned courses, grade submission, and published schedules.
- Student: own profile, documents, grades, notifications, and published schedules.
- Public visitor: published class and exam timetables only, plus public document verification.

## Deployment

1. Back up the production database.
2. Copy the project to the production server.
3. Create `.env` from `.env.example` and set production values privately.
4. Run `npm ci --omit=dev`.
5. Start with `npm start`.
6. Confirm `/api/health` returns HTTP 200 and `success: true`.
7. Sign in with one test account per role.
8. Confirm published timetable, document printing, audit logging, and maintenance mode.

## Security requirements

- Use HTTPS and secure cookies in production.
- Never commit `.env`, passwords, recovery codes, or database backups.
- Use a least-privilege PostgreSQL account.
- Rotate development credentials before launch.
- Protect student documents and uploaded files.
- Test database restore before relying on backups.
- Keep publishing, cancellation, rescheduling, role changes, and maintenance controls restricted.

## Backup and restore

- Schedule regular PostgreSQL backups.
- Store backups outside the application web root.
- Keep at least one offline or separately protected copy.
- Test restoration to a separate database before production recovery.
- Use the application restore preview before applying any restore.

## Current verification

- Local server: healthy on port 4000.
- Published class timetable endpoint: HTTP 200.
- Published exam timetable endpoint: HTTP 200.
- Regression suite: 134 passed, 0 failed.
- Browser visual check: completed manually in Chrome.

## Known limitations

- Outgoing email remains disabled until a verified mail service is configured.
- OTP has been removed from the system.
- The official Registrar stamp must be supplied before final production printing.
- Empty timetable responses are expected until schedules are published.
