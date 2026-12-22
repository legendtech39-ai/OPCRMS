
const express = require("express");
const { randomUUID, randomBytes } = require("crypto");
const QRCode = require("qrcode");
const db = require("../db");
const {
    requireAuth,
    requireAdmin,
    requireSuperAdmin
} = require("../auth");
const { recordAudit } = require("../audit");

const router = express.Router();

const STUDENT_STATUSES = [
    "active",
    "inactive",
    "graduated",
    "suspended",
    "dismissed",
    "probation",
    "eligible_for_reinstatement"
];

const FRESH_EDUCATION_LEVELS = new Set(["Grade 12", "Certificate", "Diploma", "Bachelor degree", "Master degree", "Other"]);
const ADMISSION_LETTER_SOURCES = new Set(["Oromia Police College", "Employer or police institution", "Regional government office", "Federal government office", "Other authorized institution"]);
const EMPLOYMENT_ID_TYPES = new Set(["National ID", "Police service ID", "Passport", "Other"]);
const ADMISSION_TYPES = new Set(["fresh", "senior", "junior", "graduate"]);

const STUDENT_NAME_PATTERN = /^[\p{L}][\p{L}\s.'-]{1,79}$/u;

function validStudentName(value) {
    return typeof value === "string" && STUDENT_NAME_PATTERN.test(value.trim());
}

function requireRegistrarOrAdmin(req, res, next) {
    if (!["super_admin", "admin", "registrar"].includes(req.user?.role)) {
        return res.status(403).json({
            success: false,
            message: "Registrar or Administrator access is required."
        });
    }

    next();
}

// Same rule as the applicant flow in applications.js: email is optional, but a
// provided value must be a plausible address that fits the VARCHAR(255) column.
function validEmail(value) {
    const email = String(value || "").trim().toLowerCase();

    if (
        email.length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) return null;

    return email;
}

function createVerificationToken() {
    return randomBytes(16).toString("hex");
}

// Shared by the manual registration form (POST /) and the spreadsheet import
// (/api/import/students) so both paths reserve student numbers the same way.
// Must run inside an open transaction on the given connection.
async function insertStudentRecord(connection, record) {
    const temporaryNumber =
        `TEMP-${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    const [result] = await connection.execute(
        `INSERT INTO students
        (student_number, admission_type, first_name, middle_name, last_name,
         email, enrollment_year, current_year, registration_date,
         program_id, registration_mode, education_level,
         admission_letter_source, admission_letter_number,
         employment_id_type, employment_id_number,
         student_status, term, verification_token)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            temporaryNumber,
            record.admissionType || "fresh",
            record.firstName,
            record.middleName,
            record.lastName,
            record.email,
            record.enrollmentYear,
            record.enrollmentYear,
            record.programId,
            record.registrationMode,
            record.educationLevel || null,
            record.admissionLetterSource || null,
            record.admissionLetterNumber || null,
            record.employmentIdType || null,
            record.employmentIdNumber || null,
            record.studentStatus,
            record.term || null,
            createVerificationToken()
        ]
    );

    const currentYear = new Date().getFullYear();

    await connection.execute(
        `INSERT INTO student_number_sequences (year, last_number)
         VALUES (?, 1)
         ON CONFLICT (year) DO UPDATE SET last_number = student_number_sequences.last_number + 1`,
        [currentYear]
    );

    const [sequenceRows] = await connection.execute(
        `SELECT last_number
         FROM student_number_sequences
         WHERE year = ?
         FOR UPDATE`,
        [currentYear]
    );

    const sequenceNumber = sequenceRows[0].last_number;

    const studentNumber =
        `OPC${currentYear}-${String(sequenceNumber).padStart(4, "0")}`;

    await connection.execute(
        "UPDATE students SET student_number = ? WHERE student_id = ?",
        [studentNumber, result.insertId]
    );

    return { studentId: result.insertId, studentNumber };
}

function documentReference(token) {
    return `UCRMS-DOC-${token}`;
}

function parseDocumentReference(value) {
    const match = String(value || "").match(/^UCRMS-DOC-([a-f0-9]{32})$/i);
    return match ? match[1].toLowerCase() : null;
}

async function initializeStudentFields() {
    const [columns] = await db.execute("SHOW COLUMNS FROM students");
    const names = new Set(columns.map(column => column.Field));

    if (!names.has("registration_mode")) {
        await db.execute(
            "ALTER TABLE students ADD COLUMN registration_mode VARCHAR(20) NOT NULL DEFAULT 'regular'"
        );
    }

    if (!names.has("current_year")) {
        await db.execute(
            "ALTER TABLE students ADD COLUMN current_year SMALLINT NULL"
        );
    }

    if (!names.has("verification_token")) {
        await db.execute(
            "ALTER TABLE students ADD COLUMN verification_token CHAR(32) NULL"
        );
    }

    if (!names.has("archived_at")) {
        await db.execute(
            "ALTER TABLE students ADD COLUMN archived_at TIMESTAMP NULL DEFAULT NULL"
        );
    }

    if (!names.has("admission_type")) {
        await db.execute("ALTER TABLE students ADD COLUMN admission_type VARCHAR(20) NOT NULL DEFAULT 'fresh'");
    }
    if (!names.has("term")) {
        await db.execute("ALTER TABLE students ADD COLUMN term VARCHAR(40) NULL");
    }

    for (const [name, definition] of [
        ["education_level", "VARCHAR(80) NULL"],
        ["admission_letter_source", "VARCHAR(180) NULL"],
        ["admission_letter_number", "VARCHAR(80) NULL"],
        ["employment_id_type", "VARCHAR(80) NULL"],
        ["employment_id_number", "VARCHAR(100) NULL"]
    ]) {
        if (!names.has(name)) await db.execute(`ALTER TABLE students ADD COLUMN ${name} ${definition}`);
    }

    await db.execute(
        "UPDATE students SET current_year = enrollment_year WHERE current_year IS NULL"
    );

    const [missingTokens] = await db.execute(
        "SELECT student_id FROM students WHERE verification_token IS NULL"
    );

    for (const student of missingTokens) {
        await db.execute(
            "UPDATE students SET verification_token = ? WHERE student_id = ? AND verification_token IS NULL",
            [createVerificationToken(), student.student_id]
        );
    }

    const [indexes] = await db.execute(
        "SHOW INDEX FROM students WHERE Key_name = 'students_verification_token'"
    );

    if (!indexes.length) {
        await db.execute(
            "ALTER TABLE students ADD CONSTRAINT students_verification_token UNIQUE (verification_token)"
        );
    }
}

// Document verification is public by design.
// All other student-record operations require authentication.
router.use((req, res, next) => {
    if (req.method === "GET" && req.path.startsWith("/verify/")) {
        return next();
    }

    return requireAuth(req, res, next);
});

// The registration screen selects a department. The linked academic program is
// resolved server-side, preserving the program-to-course relationship.
router.get("/departments", requireRegistrarOrAdmin, async (req, res) => {
    try {
        const [departments] = await db.execute(`SELECT d.department_id, d.department_name, f.faculty_name,
            COUNT(p.program_id) AS program_count
            FROM departments d
            LEFT JOIN faculties f ON f.faculty_id = d.faculty_id
            LEFT JOIN programs p ON p.department_id = d.department_id
            GROUP BY d.department_id, d.department_name, f.faculty_name
            ORDER BY f.faculty_name, d.department_name`);
        res.json({ success: true, departments });
    } catch (error) {
        console.error("DEPARTMENTS ERROR:", error.message);
        res.status(500).json({ success: false, message: "Unable to load departments." });
    }
});

router.get("/departments/:id/programs", requireRegistrarOrAdmin, async (req, res) => {
    const departmentId = Number(req.params.id);
    if (!Number.isInteger(departmentId) || departmentId < 1) return res.status(400).json({ success: false, message: "Invalid department." });
    try {
        const [programs] = await db.execute("SELECT program_id, program_name FROM programs WHERE department_id = ? ORDER BY program_name", [departmentId]);
        res.json({ success: true, programs });
    } catch (error) { res.status(500).json({ success: false, message: "Unable to load department programs." }); }
});

// GET: Display all non-archived students.
// The roster is arranged by department and program (then student number) so
// records sit together under their academic unit instead of newest-first.
router.get("/", async (req, res) => {
    try {
        const [students] = await db.execute(`
            SELECT
                s.program_id,
                s.student_id,
                s.student_number,
                s.first_name,
                s.middle_name,
                s.last_name,
                s.email,
                s.enrollment_year,
                s.registration_mode,
                s.registration_date,
                s.student_status,
                p.program_name,
                p.program_code,
                d.department_name,
                COALESCE(decisions.case_count, 0) AS case_count,
                COALESCE(decisions.active_case_count, 0) AS active_case_count
            FROM students s
            LEFT JOIN programs p
                ON s.program_id = p.program_id
            LEFT JOIN departments d
                ON p.department_id = d.department_id
            LEFT JOIN (
                SELECT
                    student_id,
                    COUNT(*) AS case_count,
                    SUM(
                        CASE
                            WHEN decision_state IN (
                                'active',
                                'eligible_for_reinstatement'
                            ) THEN 1
                            ELSE 0
                        END
                    ) AS active_case_count
                FROM academic_decisions
                GROUP BY student_id
            ) decisions
                ON decisions.student_id = s.student_id
            WHERE s.archived_at IS NULL
            ORDER BY d.department_name NULLS LAST,
                     p.program_name NULLS LAST,
                     s.student_number,
                     s.student_id
        `);

        res.json({
            success: true,
            count: students.length,
            students
        });

    } catch (error) {
        console.error(
            "GET STUDENTS ERROR:",
            error.code ? `[${error.code}] ${error.message}` : error.message
        );

        res.status(500).json({
            success: false,
            message: "Unable to retrieve students"
        });
    }
});

router.get("/:id/performance", requireRegistrarOrAdmin, async (req, res) => {
    const studentId = Number(req.params.id);
    if (!Number.isInteger(studentId) || studentId < 1) return res.status(400).json({ success: false, message: "Invalid student ID." });
    try {
        const [studentRows] = await db.execute("SELECT student_id, student_number, first_name, middle_name, last_name, enrollment_year, student_status, program_id FROM students WHERE student_id = ?", [studentId]);
        if (!studentRows.length) return res.status(404).json({ success: false, message: "Student not found." });
        const [courses] = await db.execute(`SELECT e.enrollment_id, e.course_id, e.academic_year, e.semester, c.course_code, c.course_name,
            COALESCE(att.total_classes, 0) AS attendance_records, COALESCE(att.present_count, 0) AS present_count,
            COALESCE(att.late_count, 0) AS late_count, COALESCE(att.absent_count, 0) AS absent_count,
            COALESCE(fin.charges, 0) AS charges, COALESCE(fin.payments, 0) AS payments,
            COALESCE(gs.grade, '') AS grade, gs.score
            FROM course_enrollments e JOIN courses c ON c.course_id = e.course_id
            LEFT JOIN (SELECT enrollment_id, COUNT(*) AS total_classes, SUM(CASE WHEN attendance_status = 'present' THEN 1 ELSE 0 END) AS present_count, SUM(CASE WHEN attendance_status = 'late' THEN 1 ELSE 0 END) AS late_count, SUM(CASE WHEN attendance_status = 'absent' THEN 1 ELSE 0 END) AS absent_count FROM attendance_records GROUP BY enrollment_id) att ON att.enrollment_id = e.enrollment_id
            LEFT JOIN (SELECT student_id, SUM(CASE WHEN entry_type = 'charge' THEN amount ELSE 0 END) AS charges, SUM(CASE WHEN entry_type = 'payment' THEN amount ELSE 0 END) AS payments FROM student_finance_ledger GROUP BY student_id) fin ON fin.student_id = e.student_id
            LEFT JOIN grade_submissions gs ON gs.enrollment_id = e.enrollment_id AND gs.submission_status = 'approved'
            WHERE e.student_id = ? ORDER BY e.academic_year DESC, e.semester, c.course_code`, [studentId]);
        const summary = courses.map(row => ({ ...row, attendance_percent: Number(row.attendance_records) ? Math.round(((Number(row.present_count) + Number(row.late_count) * 0.5) / Number(row.attendance_records)) * 100) : null, payment_status: Number(row.payments) >= Number(row.charges) ? "cleared" : "pending" }));
        res.json({ success: true, student: studentRows[0], courses: summary });
    } catch (error) { console.error("STUDENT PERFORMANCE ERROR:", error.message); res.status(500).json({ success: false, message: "Unable to load student performance." }); }
});

// GET: Display archived students
router.get("/archived", requireAdmin, async (req, res) => {
    try {
        const [students] = await db.execute(`
            SELECT
                s.student_id,
                s.student_number,
                s.first_name,
                s.middle_name,
                s.last_name,
                s.email,
                s.enrollment_year,
                s.registration_mode,
                s.registration_date,
                s.student_status,
                s.archived_at,
                p.program_name,
                p.program_code,
                d.department_name
            FROM students s
            LEFT JOIN programs p
                ON s.program_id = p.program_id
            LEFT JOIN departments d
                ON p.department_id = d.department_id
            WHERE s.archived_at IS NOT NULL
            ORDER BY d.department_name NULLS LAST,
                     p.program_name NULLS LAST,
                     s.student_number,
                     s.archived_at DESC
        `);

        return res.json({
            success: true,
            count: students.length,
            students
        });

    } catch (error) {
        console.error("GET ARCHIVED STUDENTS ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve archived students"
        });
    }
});

// POST: Register a new student
router.post("/", requireRegistrarOrAdmin, async (req, res) => {
    const {
        first_name,
        middle_name,
        last_name,
        admission_type,
        email,
        enrollment_year,
        program_id,
        department_id,
        education_level,
        admission_letter_source,
        admission_letter_number,
        employment_id_type,
        employment_id_number,
        student_status,
        registration_mode
        ,term
    } = req.body || {};

    if (
        !validStudentName(first_name) ||
        !validStudentName(last_name) ||
        (middle_name?.trim() && !validStudentName(middle_name)) ||
        !enrollment_year ||
        (!program_id && !department_id) ||
        !ADMISSION_TYPES.has(String(admission_type || "").trim().toLowerCase()) ||
        (String(admission_type || "").trim().toLowerCase() === "fresh" &&
            (!String(education_level || "").trim() ||
             !String(admission_letter_source || "").trim() ||
             !String(employment_id_type || "").trim() ||
             !String(employment_id_number || "").trim()))
    ) {
        return res.status(400).json({
            success: false,
            message: "Select Fresh, Senior, Junior, or Graduate Class and enter valid student details."
        });
    }

    const year = Number(enrollment_year);
    const admissionType = String(admission_type).trim().toLowerCase();
    let programId = Number(program_id);
    const departmentId = Number(department_id);
    const status = student_status === undefined
        ? null
        : String(student_status).trim().toLowerCase();

    const normalizedEmail = validEmail(email);
    if (email?.trim() && normalizedEmail === null) {
        return res.status(400).json({
            success: false,
            message: "The email address is not valid"
        });
    }

    const registrationMode = String(
        registration_mode || "regular"
    ).trim().toLowerCase();

    if (
        !Number.isInteger(year) ||
        year < 1901 ||
        year > 2155 ||
        ((!Number.isInteger(programId) || programId < 1) && (!Number.isInteger(departmentId) || departmentId < 1)) ||
        (status !== null && !STUDENT_STATUSES.includes(status)) ||
        !["regular", "weekend", "extension", "night"].includes(registrationMode)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid enrollment year, department, or program"
        });
    }

    const freshFields = {
        admissionType,
        educationLevel: String(education_level || "").trim().slice(0, 80),
        admissionLetterSource: String(admission_letter_source || "").trim().slice(0, 180),
        admissionLetterNumber: null,
        employmentIdType: String(employment_id_type || "").trim().slice(0, 80),
        employmentIdNumber: String(employment_id_number || "").trim().slice(0, 100)
    };

    if (admissionType === "fresh" && (!FRESH_EDUCATION_LEVELS.has(freshFields.educationLevel) ||
        !ADMISSION_LETTER_SOURCES.has(freshFields.admissionLetterSource) ||
        !EMPLOYMENT_ID_TYPES.has(freshFields.employmentIdType))) {
        return res.status(400).json({
            success: false,
            message: "Select a valid education level, admission-letter source, and ID type."
        });
    }

    const effectiveStatus =
        ["super_admin", "admin"].includes(req.user.role) && status
            ? status
            : "active";

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [programs] = Number.isInteger(programId) && programId > 0
            ? await connection.execute("SELECT program_id FROM programs WHERE program_id = ?", [programId])
            : await connection.execute("SELECT program_id FROM programs WHERE department_id = ? ORDER BY program_id LIMIT 2", [departmentId]);

        if (programs.length !== 1) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: programs.length ? "This department has multiple academic programs. Complete its program setup before registering a student." : "The selected department has no academic program configured."
            });
        }
        programId = Number(programs[0].program_id);

        const { studentId: insertedId, studentNumber } =
            await insertStudentRecord(connection, {
                firstName: first_name.trim(),
                admissionType,
                middleName: middle_name?.trim() || null,
                lastName: last_name.trim(),
                email: normalizedEmail,
                enrollmentYear: year,
                programId,
                registrationMode,
                term: String(term || "").trim().slice(0, 40) || null,
                ...freshFields,
                studentStatus: effectiveStatus
            });

        if (!insertedId) {
            throw new Error("Student insert returned no id");
        }

        await connection.commit();

        await recordAudit(req.user, "created", "student", insertedId, {
            student_number: studentNumber,
            name: `${first_name.trim()} ${last_name.trim()}`
        });

        res.status(201).json({
            success: true,
            message: "Student registered successfully",
            student_id: insertedId,
            student_number: studentNumber
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error("STUDENT REGISTRATION ERROR:", error);

        res.status(500).json({
            success: false,
            message: "Student registration failed"
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// PUT: Update student information
router.put("/:id", requireAdmin, async (req, res) => {
    const studentId = Number(req.params.id);

    const {
        first_name,
        middle_name,
        last_name,
        email,
        enrollment_year,
        program_id,
        student_status,
        registration_mode
    } = req.body || {};

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    if (
        !first_name?.trim() ||
        !last_name?.trim() ||
        !enrollment_year ||
        !program_id
    ) {
        return res.status(400).json({
            success: false,
            message: "First name, last name, enrollment year and program are required"
        });
    }

    const year = Number(enrollment_year);
    const programId = Number(program_id);

    const status = student_status === undefined
        ? null
        : String(student_status).trim().toLowerCase();

    const registrationMode = String(
        registration_mode || "regular"
    ).trim().toLowerCase();

    const normalizedEmail = validEmail(email);
    if (email?.trim() && normalizedEmail === null) {
        return res.status(400).json({
            success: false,
            message: "The email address is not valid"
        });
    }

    if (
        !Number.isInteger(year) ||
        year < 1901 ||
        year > 2155 ||
        !Number.isInteger(programId) ||
        programId < 1 ||
        (status !== null && !STUDENT_STATUSES.includes(status)) ||
        !["regular", "weekend", "extension", "night"].includes(registrationMode)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid enrollment year or program ID"
        });
    }

    const effectiveStatus =
        ["super_admin", "admin"].includes(req.user.role)
            ? status
            : null;

    try {
        const [existing] = await db.execute(
            "SELECT enrollment_year, current_year FROM students WHERE student_id = ?",
            [studentId]
        );

        if (!existing.length) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        const admissionYear = Number(existing[0].enrollment_year);
        const currentYear = Number(existing[0].current_year);

        const nextCurrentYear =
            currentYear === admissionYear ? year : currentYear;

        const [programs] = await db.execute(
            "SELECT program_id FROM programs WHERE program_id = ?",
            [programId]
        );

        if (programs.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Selected program does not exist"
            });
        }

        const [result] = await db.execute(
            `UPDATE students
             SET first_name = ?,
                 middle_name = ?,
                 last_name = ?,
                 email = ?,
                 enrollment_year = ?,
                 current_year = ?,
                 registration_mode = ?,
                 program_id = ?,
                 student_status = COALESCE(?, student_status)
             WHERE student_id = ?`,
            [
                first_name.trim(),
                middle_name?.trim() || null,
                last_name.trim(),
                normalizedEmail,
                year,
                nextCurrentYear,
                registrationMode,
                programId,
                effectiveStatus,
                studentId
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        await recordAudit(
            req.user,
            effectiveStatus === null ? "updated" : "status_updated",
            "student",
            studentId,
            effectiveStatus === null ? {} : { status: effectiveStatus }
        );

        res.json({
            success: true,
            message: "Student updated successfully"
        });

    } catch (error) {
        console.error("UPDATE STUDENT ERROR:", error.message);

        res.status(500).json({
            success: false,
            message: "Student update failed"
        });
    }
});

// DELETE: Archive a student instead of permanently deleting
router.delete("/:id", requireAdmin, async (req, res) => {
    const studentId = Number(req.params.id);

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    try {
        const [existing] = await db.execute(
            "SELECT student_id, archived_at FROM students WHERE student_id = ?",
            [studentId]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        if (existing[0].archived_at) {
            return res.status(400).json({
                success: false,
                message: "Student is already archived"
            });
        }

        await db.execute(
            "UPDATE students SET archived_at = CURRENT_TIMESTAMP WHERE student_id = ?",
            [studentId]
        );

        await recordAudit(
            req.user,
            "archived",
            "student",
            studentId,
            { message: "Student archived successfully" }
        );

        return res.json({
            success: true,
            message: "Student archived successfully"
        });

    } catch (error) {
        console.error("ARCHIVE STUDENT ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Student archiving failed"
        });
    }
});

// PATCH: Restore an archived student
router.patch("/:id/restore", requireAdmin, async (req, res) => {
    const studentId = Number(req.params.id);

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    try {
        const [existing] = await db.execute(
            "SELECT student_id, archived_at FROM students WHERE student_id = ?",
            [studentId]
        );

        if (!existing.length) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        if (!existing[0].archived_at) {
            return res.status(400).json({
                success: false,
                message: "Student is not archived"
            });
        }

        await db.execute(
            "UPDATE students SET archived_at = NULL WHERE student_id = ?",
            [studentId]
        );

        await recordAudit(
            req.user,
            "restored",
            "student",
            studentId,
            { message: "Student restored successfully" }
        );

        return res.json({
            success: true,
            message: "Student restored successfully"
        });

    } catch (error) {
        console.error("RESTORE STUDENT ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Student restoration failed"
        });
    }
});



// DELETE: Permanently delete an archived student (super-admin only)
router.delete("/:id/permanent", requireSuperAdmin, async (req, res) => {
    const studentId = Number(req.params.id);

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [students] = await connection.execute(
            `SELECT student_id, student_number, archived_at
             FROM students
             WHERE student_id = ?
             FOR UPDATE`,
            [studentId]
        );

        if (!students.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        if (!students[0].archived_at) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: "Archive the student before permanently deleting."
            });
        }

        const [references] = await connection.execute(
            `SELECT rel.relname AS "TABLE_NAME",
                   attr.attname AS "COLUMN_NAME",
                   con.confdeltype AS "ON_DELETE"
             FROM pg_constraint con
             JOIN pg_class rel ON rel.oid = con.conrelid
             JOIN pg_namespace ns ON ns.oid = rel.relnamespace
             JOIN pg_class ref ON ref.oid = con.confrelid
             JOIN pg_namespace rns ON rns.oid = ref.relnamespace
             JOIN unnest(con.conkey) AS k(attnum) ON true
             JOIN pg_attribute attr ON attr.attrelid = rel.oid AND attr.attnum = k.attnum
             JOIN unnest(con.confkey) AS rk(attnum) ON true
             JOIN pg_attribute rattr ON rattr.attrelid = ref.oid AND rattr.attnum = rk.attnum
             WHERE con.contype = 'f'
               AND rns.nspname = current_schema()
               AND ref.relname = 'students'
               AND rattr.attname = 'student_id'`
        );

        const dependentTables = [];

        // Check all declared foreign-key dependencies. FKs declared ON DELETE CASCADE
        // ('c' in pg_constraint.confdeltype) clean up after themselves when the student
        // row goes — e.g. the student portal account in users and the student's
        // documents — so only non-cascading references can block deletion here.
        for (const reference of references) {
            if (String(reference.ON_DELETE) === "c") continue;

            const tableName = String(reference.TABLE_NAME)
                .replace(/`/g, "``");

            const columnName = String(reference.COLUMN_NAME)
                .replace(/`/g, "``");

            const [rows] = await connection.execute(
                `SELECT 1
                 FROM \`${tableName}\`
                 WHERE \`${columnName}\` = ?
                 LIMIT 1`,
                [studentId]
            );

            if (rows.length > 0) {
                dependentTables.push(reference.TABLE_NAME);
            }
        }

        // Finance records must be preserved when permanently deleting students.
        const [financeEntries] = await connection.execute(
            `SELECT 1
             FROM student_finance_ledger
             WHERE student_id = ?
             LIMIT 1`,
            [studentId]
        );

        if (financeEntries.length > 0) {
            dependentTables.push("student_finance_ledger");
        }

        if (dependentTables.length > 0) {
            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "This student has related records and cannot be permanently deleted.",
                related_tables: [...new Set(dependentTables)]
            });
        }
        await connection.execute(
            "DELETE FROM students WHERE student_id = ?",
            [studentId]
        );

        await connection.execute(
            `INSERT INTO audit_logs
             (user_id, username, action, entity_type, entity_id, details)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                req.user?.userId || null,
                req.user?.username || "system",
                "permanently_deleted",
                "student",
                studentId,
                JSON.stringify({
                    student_number: students[0].student_number,
                    message: "Archived student permanently deleted"
                })
            ]
        );

        await connection.commit();

        return res.json({
            success: true,
            message: "Student permanently deleted."
        });

        } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error(
                    "STUDENT DELETE ROLLBACK ERROR:",
                    rollbackError
                );
            }
        }

        console.error("PERMANENT STUDENT DELETE ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Permanent student deletion failed."
        });

        } finally {
        if (connection) {
            connection.release();
        }
    }
});

// GET: Student enrollment statistics by academic year
// GET: Student enrollment statistics by academic year
router.get("/statistics/enrollment", async (req, res) => {
    try {
        const [statistics] = await db.query(`
            SELECT
                enrollment_year,
                COUNT(*) AS total_students
            FROM students
            WHERE archived_at IS NULL
            GROUP BY enrollment_year
            ORDER BY enrollment_year ASC
        `);

        res.json({
            success: true,
            statistics
        });

    } catch (error) {
        console.error("Enrollment Statistics Error:", error);

        res.status(500).json({
            success: false,
            message: "Unable to load enrollment statistics"
        });
    }
});

// GET: Generate a scannable verification code for an official student document
router.get("/qr/:documentNumber", async (req, res) => {
    const token = parseDocumentReference(req.params.documentNumber);

    if (!token) {
        return res.status(400).json({
            success: false,
            message: "Invalid document reference number"
        });
    }

    try {
        const [students] = await db.execute(
            "SELECT student_id FROM students WHERE verification_token = ?",
            [token]
        );

        if (!students.length) {
            return res.status(404).json({
                success: false,
                message: "Document could not be verified"
            });
        }

        const verificationUrl =
            `${req.protocol}://${req.get("host")}` +
            `/verify.html?document=${encodeURIComponent(documentReference(token))}`;

        const qrCode = await QRCode.toDataURL(verificationUrl, {
            width: 220,
            margin: 1,
            color: {
                dark: "#17365D",
                light: "#FFFFFF"
            }
        });

        res.json({
            success: true,
            qr_code: qrCode
        });

    } catch (error) {
        console.error("QR CODE ERROR:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to generate verification code"
        });
    }
});

// GET: Public verification of an official student document
router.get("/verify/:documentNumber", async (req, res) => {
    const token = parseDocumentReference(req.params.documentNumber);

    if (!token) {
        return res.status(400).json({
            success: false,
            message: "Invalid document reference number"
        });
    }

    try {
        const [students] = await db.execute(`
            SELECT
                s.student_number,
                s.first_name,
                s.middle_name,
                s.last_name,
                s.enrollment_year,
                s.student_status,
                p.program_name
            FROM students s
            LEFT JOIN programs p
                ON s.program_id = p.program_id
            WHERE s.verification_token = ?
        `, [token]);

        if (students.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Document could not be verified"
            });
        }

        res.json({
            success: true,
            verified: true,
            message: "Student document reference verified",
            student: students[0]
        });

    } catch (error) {
        console.error("DOCUMENT VERIFICATION ERROR:", error);

        res.status(500).json({
            success: false,
            message: "Document verification failed"
        });
    }
});

// GET: Read-only activity timeline for a student profile
router.get("/:id/timeline", requireRegistrarOrAdmin, async (req, res) => {
    const studentId = Number(req.params.id);

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    try {
        const [decisions] = await db.execute(
            `SELECT decision_id, decision_type, decision_state,
                reason, reference_number, start_date, end_date,
                created_by, created_at, completed_at
             FROM academic_decisions
             WHERE student_id = ?
             ORDER BY decision_id DESC`,
            [studentId]
        );

        const [activity] = await db.execute(
            `SELECT audit_id, username, action, details, created_at
             FROM audit_logs
             WHERE entity_type = 'student' AND entity_id = ?
             ORDER BY audit_id DESC
             LIMIT 100`,
            [studentId]
        );

        res.json({
            success: true,
            decisions,
            activity
        });

    } catch (error) {
        console.error("STUDENT TIMELINE ERROR:", error.message);

        res.status(500).json({
            success: false,
            message: "Unable to load student timeline."
        });
    }
});

// GET: Individual student profile
router.get("/:id", async (req, res) => {
    const studentId = Number(req.params.id);

    if (!Number.isInteger(studentId) || studentId < 1) {
        return res.status(400).json({
            success: false,
            message: "Invalid student ID"
        });
    }

    try {
        const [students] = await db.execute(`
            SELECT
                s.student_id,
                s.student_number,
                s.first_name,
                s.middle_name,
                s.last_name,
                s.email,
                s.enrollment_year,
                s.current_year,
                s.registration_date,
                s.student_status,
                s.program_id,
                s.verification_token,
                p.program_name,
                p.program_code
            FROM students s
            LEFT JOIN programs p
                ON s.program_id = p.program_id
            WHERE s.student_id = ?
              AND s.archived_at IS NULL
        `, [studentId]);

        if (students.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        const student = students[0];

        student.document_number = student.verification_token
            ? documentReference(student.verification_token)
            : null;

        delete student.verification_token;

        res.json({
            success: true,
            student
        });

    } catch (error) {
        console.error("STUDENT PROFILE ERROR:", error);

        res.status(500).json({
            success: false,
            message: "Unable to retrieve student profile"
        });
    }
});

module.exports = {
    router,
    initializeStudentFields,
    insertStudentRecord,
    documentReference,
    parseDocumentReference
};
