
require("dotenv").config();

const mysql = require("mysql2/promise");
const { Pool, types } = require("pg");

types.setTypeParser(1114, value => value);
types.setTypeParser(1184, value => value);
types.setTypeParser(1082, value => value); // date: keep raw text (matches MySQL dateStrings)
types.setTypeParser(16, value => {         // boolean: map back to MySQL tinyint(1) 0/1
    // pg delivers the raw wire text "t"/"f" (not a JS boolean) to type parsers
    if (value === true || value === "t" || value === "true" || value === 1 || value === "1") return 1;
    if (value === false || value === "f" || value === "false" || value === 0 || value === "0") return 0;
    return value;
});
const crypto = require("crypto");

const tables = [
    "academic_terms",
    "colleges",
    "faculties",
    "departments",
    "programs",
    "students",
    "users",
    "grading_policy",
    "grading_scale",
    "applicant_accounts",
    "applicant_supporting_documents",
    "applicant_password_reset_tokens",
    "applicant_sessions",
    "admission_applications",
    "password_reset_requests",
    "user_sessions",
    "audit_logs",
    "notifications",
    "staff_notifications",
    "staff_notification_reads",
    "courses",
    "course_instructors",
    "course_grade_settings",
    "course_enrollments",
    "grade_submissions",
    "grade_corrections",
    "attendance_records",
    "academic_decisions",
    "academic_decision_attachments",
    "academic_standing_rules",
    "report_verifications",
    "sponsors",
    "student_sponsors",
    "student_finance_ledger",
    "student_exit_cases",
    "student_clearance_checks",
    "student_documents",
    "student_id_cards",
    "student_promotions",
    "program_graduation_requirements",
    "student_number_sequences"
];

const quotePg = name =>
    '"' + name.replaceAll('"', '""') + '"';

const quoteMySQL = name =>
    '`' + name.replaceAll('`', '``') + '`';

function normalize(value) {
    if (value === null || value === undefined) return null;

    if (Buffer.isBuffer(value)) {
        return { buffer: value.toString("hex") };
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === "bigint") {
        return value.toString();
    }

    if (typeof value === "object") {
        return JSON.stringify(value);
    }

    return String(value);
}

function rowHash(row, columns) {
    const values = columns.map(column => normalize(row[column]));
    return crypto
        .createHash("sha256")
        .update(JSON.stringify(values))
        .digest("hex");
}

(async () => {
    let source;
    let client;

    const pool = new Pool({
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT) || 5432,
        user: process.env.PGUSER || "ucrsm_app",
        password: process.env.PGPASSWORD,
        database: process.env.PGDATABASE || "ucrsm_test"
    });

    let totalCompared = 0;
    let totalMismatches = 0;

    try {
        source = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: Number(process.env.DB_PORT) || 3306,
            dateStrings: true
        });

        client = await pool.connect();

        console.log("Starting read-only data comparison...\n");

        for (const table of tables) {
            // Feature table absent from the MySQL dataset (e.g. staff_notifications):
            // compare the PostgreSQL table against an empty source instead of failing.
            const [[sourceExists]] = await source.query(
                `SELECT COUNT(*) AS total FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
                [table]
            );

            const [metadata] = sourceExists.total > 0 ? await source.query(
                `SELECT COLUMN_NAME
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE()
                   AND TABLE_NAME = ?
                 ORDER BY ORDINAL_POSITION`,
                [table]
            ) : [[]];

            const columns = metadata.map(item => item.COLUMN_NAME);

            const [mysqlRows] = columns.length > 0 ? await source.query(
                `SELECT ${columns.map(quoteMySQL).join(", ")}
                 FROM ${quoteMySQL(table)}`
            ) : [[]];

            const pgResult = await client.query(
                `SELECT ${columns.map(quotePg).join(", ")}
                 FROM public.${quotePg(table)}`
            );

            const mysqlHashes = mysqlRows
                .map(row => rowHash(row, columns))
                .sort();

            const pgHashes = pgResult.rows
                .map(row => rowHash(row, columns))
                .sort();

            let mismatches = 0;

            if (mysqlHashes.length !== pgHashes.length) {
                mismatches = Math.abs(
                    mysqlHashes.length - pgHashes.length
                );
            }

            const length = Math.min(
                mysqlHashes.length,
                pgHashes.length
            );

            for (let i = 0; i < length; i++) {
                if (mysqlHashes[i] !== pgHashes[i]) {
                    mismatches++;
                }
            }

            totalCompared += mysqlRows.length;
            totalMismatches += mismatches;

            const note = columns.length === 0 ? " (no MySQL source table)" : "";
            console.log(
                `${table}: MySQL ${mysqlRows.length}, PostgreSQL ${pgResult.rows.length}, mismatches ${mismatches}${note}`
            );
        }

        console.log("\n================================");
        console.log(`Total MySQL records: ${totalCompared}`);
        console.log(`Total mismatches: ${totalMismatches}`);

        if (totalMismatches === 0) {
            console.log("DATA CONTENT COMPARISON PASSED");
        } else {
            console.log("DATA CONTENT COMPARISON NEEDS INVESTIGATION");
        }

        console.log("Both databases were read only.");
        console.log("================================");

    } catch (error) {
        console.error("\nVERIFICATION ERROR:", error.message);
        process.exitCode = 1;

    } finally {
        if (source) await source.end();
        if (client) client.release();
        await pool.end();
    }
})();
