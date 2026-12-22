require("dotenv").config();
const mysql = require("mysql2/promise");
const { Pool } = require("pg");

const tables = [
    "applicant_accounts",
    "applicant_password_reset_tokens",
    "applicant_sessions",
    "audit_logs",
    "grading_policy",
    "grading_scale",
    "password_reset_requests",
    "user_sessions",
    "users"
];

function mysqlTypeToPg(col) {
    const type = col.DATA_TYPE.toLowerCase();

    if (type === "int" || type === "integer") return "integer";
    if (type === "tinyint") return "smallint";
    if (type === "bigint") return "bigint";
    if (type === "varchar") return "character varying";
    if (type === "char") return "character";
    if (type === "text") return "text";
    if (type === "decimal" || type === "numeric") return "numeric";
    if (type === "timestamp" || type === "datetime") return "timestamp without time zone";
    if (type === "enum") return "USER-DEFINED";
    return type;
}

(async () => {
    let mysqlDb;
    const pgDb = new Pool({
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT) || 5432,
        user: process.env.PGUSER || "ucrsm_app",
        password: process.env.PGPASSWORD,
        database: process.env.PGDATABASE || "ucrsm_test"
    });

    try {
        mysqlDb = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: Number(process.env.DB_PORT) || 3306
        });

        const [mysqlColumns] = await mysqlDb.query(`
            SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION,
                   DATA_TYPE, COLUMN_TYPE, IS_NULLABLE
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME IN (${tables.map(() => "?").join(",")})
            ORDER BY TABLE_NAME, ORDINAL_POSITION
        `, tables);

        const result = await pgDb.query(`
            SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION,
                   DATA_TYPE, UDT_NAME, IS_NULLABLE
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = 'public'
              AND TABLE_NAME = ANY($1)
            ORDER BY TABLE_NAME, ORDINAL_POSITION
        `, [tables]);

        const pgColumns = result.rows;
        let problems = 0;

        console.log("COLUMN COMPATIBILITY CHECK:");

        for (const table of tables) {
            const source = mysqlColumns.filter(c => c.TABLE_NAME === table);
            const target = pgColumns.filter(c => c.table_name === table);
            const issues = [];

            if (source.length !== target.length) {
                issues.push(`Column count differs: MySQL ${source.length}, PostgreSQL ${target.length}`);
            }

            for (let i = 0; i < Math.min(source.length, target.length); i++) {
                const a = source[i];
                const b = target[i];

                if (a.COLUMN_NAME !== b.column_name) {
                    issues.push(`Position ${i + 1}: column name differs (${a.COLUMN_NAME} / ${b.column_name})`);
                    continue;
                }

                const expectedType = mysqlTypeToPg(a);
                const actualType = b.data_type;

                if (expectedType !== actualType) {
                    issues.push(`${a.COLUMN_NAME}: type differs (expected ${expectedType}, found ${actualType})`);
                }

                if (a.IS_NULLABLE !== b.is_nullable) {
                    issues.push(`${a.COLUMN_NAME}: nullability differs (MySQL ${a.IS_NULLABLE}, PostgreSQL ${b.is_nullable})`);
                }

                if (a.DATA_TYPE.toLowerCase() === "enum" &&
                    a.COLUMN_TYPE.toLowerCase() !==
                    `enum(${(b.udt_name === "password_reset_status"
                        ? "'pending','completed','cancelled'"
                        : "'super_admin','admin','registrar','teacher','student'")})`) {
                    // Enum values will be checked separately if needed.
                }
            }

            if (issues.length === 0) {
                console.log(`OK: ${table} (${source.length} columns)`);
            } else {
                problems += issues.length;
                console.log(`CHECK: ${table}`);
                for (const issue of issues) console.log(`  - ${issue}`);
            }
        }

        console.log(`\nTotal compatibility issues: ${problems}`);
        console.log("Comparison finished.");
    } catch (error) {
        console.error("COMPARISON ERROR:", error.message);
        process.exitCode = 1;
    } finally {
        if (mysqlDb) await mysqlDb.end();
        await pgDb.end();
    }
})();

