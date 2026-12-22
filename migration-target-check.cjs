require("dotenv").config();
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

(async () => {
    const pool = new Pool({
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT) || 5432,
        user: process.env.PGUSER || "ucrsm_app",
        password: process.env.PGPASSWORD,
        database: process.env.PGDATABASE || "ucrsm_test"
    });

    try {
        console.log("POSTGRESQL TARGET TABLE COUNTS:");
        for (const table of tables) {
            const result = await pool.query(
                `SELECT COUNT(*) AS total FROM public."${table}"`
            );
            console.log(`${table}: ${result.rows[0].total}`);
        }
    } catch (error) {
        console.error("CHECK ERROR:", error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
})();
