# OPCRMS Administrator Manual

## 1. Sign in

1. Open the OPCRMS address.
2. Enter the assigned username and password.
3. Confirm the correct language.
4. Select **Sign in**.

## 2. Register a student

1. Open **Students** and select **Register Student**.
2. Choose Fresh Student, Senior Student, Junior Student, or Graduate Class.
3. Enter the student's official names, email, level, program, and academic term.
4. For a fresh student, attach the required admission or education document.
5. Select the identification type and enter the identification number.
6. Review the information and submit.
7. Confirm the generated student number.

## 3. Assign a teacher

1. Open **Academics** and select **Teacher Assignment**.
2. Choose the academic year and semester.
3. Select the course.
4. Select an active registered teacher.
5. Save the assignment.
6. Confirm that the assignment appears in the course list.

## 4. Create and publish a class schedule

1. Open **Academic Scheduling**.
2. Load the courses and registered teachers for the selected term.
3. Select the course, teacher, date, start time, and room.
4. Save the draft schedule.
5. Review the conflict checks.
6. Select **Publish** when the schedule is approved.
7. Use **Cancel** or **Reschedule** only with a clear reason.

## 5. Create and publish an exam schedule

1. Open **Academic Scheduling**.
2. Create the exam date, time, room, course, and teacher.
3. Review teacher, room, and student-group conflict warnings.
4. Publish the exam when approved.
5. Cancellation and rescheduling require a reason and are recorded in the audit trail.

## 6. Grade workflow

1. The teacher enters grades for assigned students.
2. The teacher submits the grade batch.
3. The Department Head reviews the submission where required.
4. The Registrar reviews and approves or returns the submission.
5. Approved grades become published student results.
6. Students receive an in-app notification when results are published.

## 7. Reports and documents

1. Open **Reports** or the relevant student record.
2. Filter by academic year, semester, term, program, or status.
3. Review the results before printing or exporting.
4. Print grade reports, registration slips, receipts, transcripts, certificates, or profiles.
5. Confirm the official reference number and stamp area before issuing a document.

## 8. Maintenance mode

1. Sign in as Super Admin.
2. Open **System Settings** and **Maintenance Mode**.
3. Select the maintenance start and end time if scheduling maintenance.
4. Turn maintenance mode on.
5. Confirm that only Super Admin can access the dashboard.
6. Turn it off after maintenance and verify normal access.

## 9. Security and audit

- Review the audit trail after important administrative changes.
- Never share passwords, recovery codes, `.env` files, or database backups.
- Use least-privilege accounts.
- Test backups and restores before an emergency.
- Configure verified email service before relying on outgoing email.
