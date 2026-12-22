require("dotenv").config();
const mysql = require("mysql2/promise");
const { Pool } = require("pg");

/**
 * UCRSM full data migration: MySQL -> PostgreSQL.
 *
 * Copies ALL 41 application tables (authentication, audit and business data,
 * including the staff notification bell tables staff_notifications and
 * staff_notification_reads)
 * in foreign-key-safe order, converts values to the PostgreSQL column types,
 * preserves identity/sequence values, and verifies every table row-by-row
 * count against the source before committing.
 *
 * Usage (run with the application STOPPED so MySQL does not change mid-copy):
 *   DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... DB_PORT=3306 \
 *   PGHOST=... PGUSER=... PGPASSWORD=... PGDATABASE=... PGPORT=5432 \
 *   node migrate-mysql-to-postgres.cjs
 *
 * The target PostgreSQL database must already contain the schema
 * (start the backend once so every initializer creates its tables, then stop it).
 * Seeded reference rows created by the initializers (grading scale, bootstrap
 * admin, repeat policy) are cleared by this script inside the migration
 * transaction, so the target ends up as an exact copy of the MySQL data.
 * On any failure the transaction rolls back and the target is left unchanged.
 */

// FK-safe order: parents before children (hard FOREIGN KEYs and soft id references).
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

const quotePg = name => String.fromCharCode(34) + name.replaceAll(String.fromCharCode(34), String.fromCharCode(34, 34)) + String.fromCharCode(34);
const quoteMySQL = name => String.fromCharCode(96) + name.replaceAll(String.fromCharCode(96), String.fromCharCode(96, 96)) + String.fromCharCode(96);

// Rows per INSERT statement so column count x rows stays far below the
// PostgreSQL 65535 bind-parameter limit even for the widest tables.
const MAX_PARAMS = 60000;
const chunkSizeFor = colCount => Math.max(1, Math.min(500, Math.floor(MAX_PARAMS / Math.max(colCount, 1))));

/**
 * Convert a raw MySQL value to what the matching PostgreSQL column expects.
 * pgTypes: { [columnName]: dataType } from information_schema.
 */
function coerceValue(value, pgType) {
    if (value === undefined || value === null) return null;

    if (pgType === "boolean") {
        if (typeof value === "number") return value !== 0;
        if (typeof value === "string") {
            if (value === "0" || value === "1") return value === "1";
            if (/^t/i.test(value)) return true;
            if (/^f/i.test(value)) return false;
        }
        if (Buffer.isBuffer(value)) return value[0] !== 0; // BIT(1)
        return value;
    }

    if (typeof value === "string") {
        const isDateLike = pgType === "date" || pgType.startsWith("timestamp");
        if (isDateLike && (value.trim() === "" || value.startsWith("0000-00-00"))) return null;
    }

    return value;
}

async function loadPgColumnTypes(client) {
    const result = await client.query(`
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
    `);
    const map = {};
    for (const row of result.rows) {
        map[`${row.table_name}.${row.column_name}`] = row.data_type;
    }
    return map;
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

        console.log("Checking source and target before migration...");
        console.log("NOTE: the application must be STOPPED so MySQL data does not change during the copy.\n");

        // ------------------------------------------------ 1. preflight
        const sourceCounts = {};

        const [sourceTables] = await source.query(`
            SELECT TABLE_NAME FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE()
        `);
        const sourceTableNames = new Set(sourceTables.map(r => r.TABLE_NAME || r.table_name));

        const pgTables = await client.query(`
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        `);
        const pgTableNames = new Set(pgTables.rows.map(r => r.table_name));

        // Tables that exist in the PostgreSQL schema but not in the MySQL source
        // (features developed during the migration period, e.g. staff_notifications)
        // carry no MySQL data: they are truncated and left empty instead of aborting.
        const absentOnSource = new Set();

        for (const table of tables) {
            if (!pgTableNames.has(table)) {
                throw new Error(`PostgreSQL target is missing table "${table}". Run the backend schema initialization first. Aborting.`);
            }
            if (!sourceTableNames.has(table)) {
                absentOnSource.add(table);
                sourceCounts[table] = 0;
                console.log(`NOTE: MySQL source has no "${table}" table - nothing to copy, it will stay empty (feature added after the MySQL dataset).`);
                continue;
            }

            const [[sourceCount]] = await source.query(
                `SELECT COUNT(*) AS total FROM ${quoteMySQL(table)}`
            );
            sourceCounts[table] = Number(sourceCount.total);
        }

        const nonEmptySource = tables.filter(t => sourceCounts[t] > 0);
        if (nonEmptySource.length === 0) {
            throw new Error("Every source table is empty. Wrong database? Aborting.");
        }

        console.log(`Preflight OK: ${tables.length} tables checked, ${tables.length - absentOnSource.size} present on both sides, ${nonEmptySource.length} contain data, ${absentOnSource.size} empty (absent on MySQL).\n`);

        // ------------------------------------------------ 2. copy inside one transaction
        console.log("Starting PostgreSQL transaction...");
        await client.query("BEGIN");

        // Initializers may have seeded reference rows (grading scale, bootstrap
        // admin, repeat policy). Clear everything so the target becomes an exact
        // copy of MySQL. One statement handles cross-referencing foreign keys.
        await client.query(
            `TRUNCATE TABLE ${tables.map(t => `public.${quotePg(t)}`).join(", ")} RESTART IDENTITY`
        );
        console.log("Target tables truncated (initialization seed rows cleared).\n");

        const pgTypes = await loadPgColumnTypes(client);
        let totalCopied = 0;

        for (const table of tables) {
            // Feature table absent from the MySQL dataset: nothing to read, stays empty.
            if (absentOnSource.has(table)) {
                console.log(`Copied ${table}: 0 records (no MySQL source table)`);
                continue;
            }

            const [columns] = await source.query(`
                SELECT COLUMN_NAME
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = ?
                ORDER BY ORDINAL_POSITION
            `, [table]);

            const columnNames = columns.map(c => c.COLUMN_NAME);

            const [rows] = await source.query(
                `SELECT ${columnNames.map(quoteMySQL).join(", ")} FROM ${quoteMySQL(table)}`
            );

            const identityResult = await client.query(`
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = $1
                  AND is_identity = 'YES'
            `, [table]);
            const hasIdentity = identityResult.rows.length > 0;

            const chunkSize = chunkSizeFor(columnNames.length);
            let copied = 0;

            for (let start = 0; start < rows.length; start += chunkSize) {
                const chunk = rows.slice(start, start + chunkSize);
                if (chunk.length === 0) continue;

                const params = [];
                const valueGroups = chunk.map(row => {
                    const group = columnNames.map(name => {
                        params.push(coerceValue(row[name], pgTypes[`${table}.${name}`]));
                        return `$${params.length}`;
                    });
                    return `(${group.join(", ")})`;
                });

                const insertSql = `
                    INSERT INTO public.${quotePg(table)}
                    (${columnNames.map(quotePg).join(", ")})
                    ${hasIdentity ? "OVERRIDING SYSTEM VALUE" : ""}
                    VALUES ${valueGroups.join(", ")}
                `;

                await client.query(insertSql, params);
                copied += chunk.length;
            }

            if (copied !== sourceCounts[table]) {
                throw new Error(
                    `${table}: MySQL returned ${sourceCounts[table]} rows but ${copied} were prepared. Aborting.`
                );
            }

            totalCopied += copied;
            console.log(`Copied ${table}: ${copied} records`);
        }

        // ------------------------------------------------ 3. preserve identity values
        console.log("\nPreserving MySQL auto-increment values...");

        for (const table of tables) {
            // No MySQL source table: the (empty) PostgreSQL identity sequence keeps
            // its natural starting value, nothing to preserve.
            if (absentOnSource.has(table)) continue;

            const identityResult = await client.query(`
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = $1
                  AND is_identity = 'YES'
            `, [table]);

            for (const identity of identityResult.rows) {
                const [[sourceTable]] = await source.query(`
                    SELECT AUTO_INCREMENT
                    FROM information_schema.TABLES
                    WHERE TABLE_SCHEMA = DATABASE()
                      AND TABLE_NAME = ?
                `, [table]);

                if (sourceTable.AUTO_INCREMENT !== null) {
                    const sequenceResult = await client.query(
                        `SELECT pg_get_serial_sequence($1, $2) AS sequence_name`,
                        [`public.${table}`, identity.column_name]
                    );

                    const sequence = sequenceResult.rows[0].sequence_name;

                    if (sequence) {
                        await client.query(
                            `SELECT setval($1::regclass, $2::bigint, false)`,
                            [sequence, String(sourceTable.AUTO_INCREMENT)]
                        );
                        console.log(`${table}.${identity.column_name}: next ID preserved (${sourceTable.AUTO_INCREMENT})`);
                    }
                }
            }
        }

        // ------------------------------------------------ 4. verify counts before commit
        console.log("\nVerifying imported row counts...");

        let mismatch = 0;
        for (const table of tables) {
            const result = await client.query(
                `SELECT COUNT(*) AS total FROM public.${quotePg(table)}`
            );

            const actual = Number(result.rows[0].total);

            if (actual !== sourceCounts[table]) {
                mismatch += 1;
                throw new Error(
                    `${table}: expected ${sourceCounts[table]} PostgreSQL rows (source), found ${actual}.`
                );
            }

            console.log(`Verified ${table}: ${actual} records`);
        }

        await client.query("COMMIT");

        console.log("\n==================================");
        console.log("DATA MIGRATION SUCCESSFUL");
        console.log(`Tables migrated: ${tables.length}`);
        console.log(`Total records copied: ${totalCopied}`);
        console.log("All row counts verified against MySQL source.");
        console.log("MySQL source database was not modified.");
        console.log("==================================");

    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
                console.log("PostgreSQL transaction rolled back.");
            } catch (rollbackError) {
                console.error("Rollback error:", rollbackError.message);
            }
        }

        console.error("\nMIGRATION STOPPED:", error.message);
        if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
        process.exitCode = 1;

    } finally {
        if (source) await source.end();
        if (client) client.release();
        await pool.end();
    }
})();
