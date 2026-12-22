# Backup and restore routine (PostgreSQL)

This is the backup plan for the PostgreSQL database after the MySQL cutover.
The tooling already exists (`npm run backup-db` → `scripts/backup-postgres.cjs`);
this page records how to schedule it, how to rehearse a restore, and which
restore path to use for which failure.

## 1. What runs and where it lands

- `npm run backup-db` calls `pg_dump --format=custom` (`-Fc`) for the whole
  database (schema + data) and writes
  `database-backups/postgres/<database>-YYYY-MM-DD-HH-MM-SS.dump`.
- Custom format is compressed and restorable with `pg_restore`, including into
  a differently named database.
- Retention: the newest 14 dumps are kept (override with `RETENTION=<n>`).
- A dump smaller than 1 KB is treated as a failure and deleted, so a half-failed
  run never leaves a useless artifact behind.
- Connection settings come from the usual `PG*`/`DB*` variables in `.env`;
  the password is passed via `PGPASSWORD` only (never on a command line).
  If `pg_dump` is not on `PATH`, set `PG_DUMP_PATH=/usr/lib/postgresql/16/bin/pg_dump`
  (adjust to your install).

## 2. Nightly schedule **[server]**

Linux cron (as the user owning the project directory), nightly 02:30:

```
30 2 * * *  cd /opt/ucrsm && npm run backup-db >> backups.log 2>&1
```

Windows Task Scheduler: program `node.exe`, argument `scripts\backup-postgres.cjs`,
start-in the project directory, run daily.

After the first scheduled run, check `backups.log` for `BACKUP OK` and the
`database-backups/postgres/` directory for the file. A cron job that fails
silently is worse than none — add log shipping or a mail alert if you have one.

## 3. Copy backups off the machine **[server]**

A backup on the same disk as the database does not survive that disk. The
automated way — newest 7 dumps (configurable with `--keep`), dry-run first,
size-verified after copy:

```bash
scripts/sync-backups-offsite.sh --target backup-server:/backups/ucrsm          # dry run
scripts/sync-backups-offsite.sh --target backup-server:/backups/ucrsm --apply  # copy
```

Cron (nightly 02:50, after the 02:30 backup):

```
50 2 * * *  /opt/ucrsm/scripts/sync-backups-offsite.sh --target backup-server:/backups/ucrsm --apply >> /opt/ucrsm/logs/sync-backups.log 2>&1
```

Set up `ssh-copy-id backupuser@backup-server` once so the copy runs without
a password. Keep at least a few weeks of history off-site; the on-disk
retention of 14 days is the fast-restore window, not the archive.

## 4. Restore drill (rehearse this — it is the part that matters)

Do this once after setting up backups, after every PostgreSQL major upgrade,
and whenever the server changes — **or just let the automation do it**:

```bash
PGADMINUSER=postgres PGADMINPASSWORD=... npm run restore-drill
```

`scripts/restore-drill.cjs` finds the newest dump, restores it into a
throwaway `ucrsm_drill_<timestamp>` database (needs the admin connection for
CREATE/DROP DATABASE), compares all 41 table row counts against production,
drops the drill database and exits 0 only on PASS — cron-alertable:

```
0 3 * * 6  cd /opt/ucrsm && npm run restore-drill >> restore-drill.log 2>&1 || mail -s "UCRSM restore drill FAILED" admin@example.edu
```

The manual equivalent, if you want to do it by hand:

```bash
LATEST=$(ls -t database-backups/postgres/*.dump | head -1)

# 1. fresh scratch database (run the two statements as separate commands)
psql -h localhost -U postgres -d postgres -c "DROP DATABASE IF EXISTS ucrsm_restore_drill"
psql -h localhost -U postgres -d postgres -c "CREATE DATABASE ucrsm_restore_drill"

# 2. restore AS THE ADMIN ROLE, with the dump's own role bindings stripped
PGPASSWORD=... pg_restore -h localhost -U postgres -d ucrsm_restore_drill \
    --no-owner --no-privileges "$LATEST"

# 3. compare
psql -h localhost -U postgres -d ucrsm_restore_drill -c \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"   # 41
psql -h localhost -U postgres -d ucrsm_restore_drill -c "SELECT count(*) FROM students"
psql -h localhost -U postgres -d ucrsm       -c "SELECT count(*) FROM students"   # must match

# 4. clean up
psql -h localhost -U postgres -d postgres -c "DROP DATABASE ucrsm_restore_drill"
```

Two details that were verified against a live cluster and will bite if ignored:

- **Restore as the admin role (`postgres`), not the app role.** `--no-owner
  --no-privileges` strips role bindings from the dump, but the *executing* role
  still needs CREATE rights in the scratch database's `public` schema. The app
  role deliberately does not have that, so the restore fails with
  `permission denied for schema public` when run as `ucrsm_app`.
- **Run the `DROP DATABASE` and `CREATE DATABASE` as separate `psql -c`
  commands.** A single `-c "DROP ...; CREATE ...;"` fails because PostgreSQL
  does not allow `CREATE DATABASE` inside a transaction block.

Validation performed on 12 December 2026: newest dump restored with **0 errors,
41/41 tables, row counts identical** to the source database.

## 5. Which restore path for which failure

| Failure | Use | Notes |
| --- | --- | --- |
| Server lost / disk died / database corrupted | `pg_restore` drill above, into a fresh `ucrsm` | Full schema + data from the newest dump. Re-run the app role setup (`node scripts/create-app-role.cjs`) afterwards so `.env` credentials match again. |
| Bad data imported / accidental mass edit | Restore yesterday's dump into `ucrsm_yesterday` (same drill steps), then pull the correct rows across with SQL | Keeps today's good data; only the damaged rows are replaced. |
| Student records must be re-imported into an empty install | **`POST /api/restore/preview` then `/apply`** (Registrar/Admin → Restore page) | This is NOT disaster recovery: it imports a JSON student-data export into an existing schema, capped at 5,000 students, skipping duplicates. Use it for the built-in backup/restore feature on the Registrar dashboard, not for server loss. |

## 6. Checklist for the week after cutover

1. `npm run backup-db` runs nightly and logs `BACKUP OK`.
2. One restore drill completed with matching table/row counts (record the date here: ______).
3. Off-site copy verified reachable and at least one day old.
4. `RETENTION`/off-site policy agreed with the system owner.
