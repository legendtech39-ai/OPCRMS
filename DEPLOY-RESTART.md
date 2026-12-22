# How to restart the UCRSM backend (fixes "Department Head" creation)

## Why this matters

The browser loads page files fresh from disk, but the Node process keeps the
OLD route code in memory until it is stopped and started again. If the server
was not restarted after replacing the files, creating a Department Head fails
with "Choose a valid account role." — even though the code on disk is correct.

The account page (User Management) shows which backend is actually running:

| Badge text | Meaning | Fix |
| --- | --- | --- |
| `Backend v12.2 — up to date` | The new code is live. Department Head creation works. | none |
| `This backend is an older build (no version reported) — restart the Node server…` | A pre-12.2 process is still answering (it returns its auth-required 401 JSON on /api/health). | Restart steps below. |
| `Backend did not answer — start the Node server…` | Nothing is listening on the API port. | Start the server. |

## 1. Stop the OLD process

**Windows (Task Manager / Services):**

```bat
:: find what listens on the API port (default 5000, or your .env PORT)
netstat -ano | findstr :5000
taskkill /PID <number> /F
```

If it runs as a Windows service or via **pm2**:

```bat
pm2 list
pm2 stop <name>    :: or: pm2 delete <name>
```

**Linux (systemd / pm2 / plain):**

```bash
sudo systemctl stop ucrsm          # if installed as a unit
pm2 stop ucrsm                     # if under pm2
# otherwise find it:
ss -ltnp | grep :5000
kill <PID>
```

## 2. Start the NEW process FROM THE UPDATED FOLDER

This is the step most often missed: the server must be started in the folder
that now contains the new `backend/server.js`. If a service manager points at
the old directory, update the service config first.

```bash
npm install          # only if node_modules is missing or package.json changed
npm start            # = node backend/server.js
```

Confirm the boot line includes the new version banner:

```
UCRMS Backend Server Running
Server: http://localhost:5000
```

## 3. Verify

1. Open the app, sign in, go to **User Management** → the badge must read
   `Backend v12.2 — up to date`.
2. Or from a terminal:

```bash
curl http://localhost:5000/api/health
# {"success":true,"service":"UCRSM","version":"12.2"}
```

3. Create the account: role **Department Head** + the department dropdown
   appears → **Create user** → the head signs in and reviews the department's
   grades (Teacher → Department Head → Registrar).

## Notes

- `/api/health` is public and reports the running backend version.
  `/healthz` is the public database liveness probe (unchanged).
- If the badge still shows an older build after a restart, the process is
  being started from a different folder than the one you updated — check the
  service/pm2 working directory, or search the machine for a second copy of
  `server.js`.
