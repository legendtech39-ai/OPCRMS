#!/usr/bin/env node

/**
 * One-shot PostgreSQL connection diagnostic for UCRSM.
 *
 * Usage:  npm run check-db
 *
 * Prints the exact target the backend would use (the password is never shown)
 * and, on failure, the most likely fix for the specific error. Exit code
 * 0 = connected, 1 = failed, so it can be used in scripts.
 */

require("dotenv").config();
const db = require("./backend/db");

(async () => {
    const target = db.describeTarget();
    console.log("UCRSM database check");
    console.log(`  Target  : ${target.summary}`);
    if (target.port === 3306) {
        console.log("  NOTE    : port 3306 is MySQL's default - PostgreSQL normally uses 5432.");
    }

    try {
        const [rows] = await db.execute(
            "SELECT current_database() AS database_name, current_user AS connected_as, version() AS pg_version"
        );
        console.log("  Result  : connected");
        console.log(`  Database: ${rows[0].database_name}`);
        console.log(`  User    : ${rows[0].connected_as}`);
        console.log(`  Server  : ${String(rows[0].pg_version).split(",")[0]}`);

        const [tables] = await db.execute(
            "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'"
        );
        console.log(`  Tables  : ${tables[0].total} base tables in schema "${rows[0].database_name}"`);
        if (Number(tables[0].total) === 0) {
            console.log("  NOTE    : no tables yet - start the backend once (npm start) so the schema initializers run.");
        }
        console.log("OK");
    } catch (error) {
        console.log("  Result  : FAILED");
        console.log(`  Error   : ${error && error.code ? error.code + " " : ""}${error.message}`);
        console.log(`  Likely fix: ${db.explainConnectionError(error)}`);
        process.exitCode = 1;
    } finally {
        await db.end();
    }
})();
