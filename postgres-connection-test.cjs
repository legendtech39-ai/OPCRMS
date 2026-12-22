require("dotenv").config();
const db = require("./backend/db");

(async () => {
    try {
        let result;
        let lastError;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
            try {
                [result] = await db.execute("SELECT current_database() AS database, current_user AS username");
                break;
            } catch (error) {
                lastError = error;
                if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 500));
            }
        }
        if (!result) throw lastError;
        console.log("Connection successful:");
        console.log(result[0]);

        const [tables] = await db.execute("SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'");
        console.log("PostgreSQL tables:", tables[0].total);
    } catch (error) {
        console.error("Connection failed:", error.code || "unknown", error.message || String(error));
        process.exitCode = 1;
    } finally {
        await db.end();
    }
})();
