require("dotenv").config();
const mysql = require("mysql2/promise");

(async () => {
    let connection;
    try {
        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: Number(process.env.DB_PORT) || 3306
        });

        const result = await connection.query(`
            SELECT
                DATABASE() AS database_name,
                VERSION() AS mysql_version,
                @@session.time_zone AS session_timezone,
                @@global.time_zone AS global_timezone,
                @@system_time_zone AS system_timezone
        `);

        console.log("MySQL connection successful:");
        console.log(result[0][0]);

        const tables = await connection.query(`
            SELECT COUNT(*) AS total_tables
            FROM information_schema.tables
            WHERE table_schema = DATABASE()
              AND table_type = 'BASE TABLE'
        `);

        console.log("MySQL tables:", tables[0][0].total_tables);
    } catch (error) {
        console.error("MySQL connection failed:", error.message);
        process.exitCode = 1;
    } finally {
        if (connection) await connection.end();
    }
})();
