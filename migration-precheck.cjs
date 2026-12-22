require("dotenv").config();
const mysql = require("mysql2/promise");

(async () => {
    let db;
    try {
        db = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: Number(process.env.DB_PORT) || 3306
        });

        const [users] = await db.query(`
            SELECT
                COUNT(*) AS total_users,
                COUNT(student_id) AS users_linked_to_students
            FROM users
        `);

        console.log("USER RELATIONSHIP CHECK:");
        console.log(users[0]);

        const [foreignKeys] = await db.query(`
            SELECT
                TABLE_NAME,
                COLUMN_NAME,
                REFERENCED_TABLE_NAME,
                REFERENCED_COLUMN_NAME
            FROM information_schema.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = DATABASE()
              AND REFERENCED_TABLE_NAME IS NOT NULL
              AND TABLE_NAME IN (
                  'applicant_password_reset_tokens',
                  'applicant_sessions',
                  'password_reset_requests',
                  'user_sessions',
                  'users'
              )
            ORDER BY TABLE_NAME, COLUMN_NAME
        `);

        console.log("\nFOREIGN KEY RELATIONSHIPS:");
        console.table(foreignKeys);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    } finally {
        if (db) await db.end();
    }
})();
