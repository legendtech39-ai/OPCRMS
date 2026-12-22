# Security hardening guide

This checklist covers the security work that must happen around the MySQL → PostgreSQL
cutover. Items marked **[server]** require access to the production server; the others
are already done in the code.

## 1. Rotate every secret that was stored in `.env` **[server]**

The deployed `.env` (and the copy inside the delivered project archive) contains live
credentials. Anyone who has ever had access to that archive or the server filesystem must
be assumed to have read them. Treat all of them as compromised and rotate:

| Secret in `.env` | How to rotate | After rotating |
| --- | --- | --- |
| `GMAIL_APP_PASSWORD` | Google Account → Security → App passwords: delete the old one, generate a new one for the registrar mailbox. | Update `.env`, restart the backend, send one test password-reset email. |
| `ACCOUNT_RECOVERY_CODE` | Generate a long random string (e.g. `openssl rand -base64 32`). | Update `.env`, restart, hand the new code to the system owner only (never email it). |
| `REGISTRAR_PASSWORD` | Pick a new long unique password. | Update `.env`, restart, sign in once to confirm. |
| `DB_PASSWORD` / `PGPASSWORD` | `ALTER ROLE postgres PASSWORD '...'` (or better: move to the `ucrsm_app` role below and change that password). | Update `.env`, restart, run the smoke checks. |
| Session signing material | Sessions are random tokens in the `sessions` table, so deleting expired sessions invalidates nothing else; no shared secret to rotate. | Optionally `DELETE FROM sessions;` to force all staff re-logins. |

Also review the evidence of misuse:

- Check the Gmail mailbox's "Recent security activity" for unexpected sign-ins or
  authentication attempts.
- Check the application `audit` table for logins or exports you do not recognise
  (`SELECT * FROM audit ORDER BY audit_id DESC LIMIT 100;`).
- Confirm `.env` is NOT committed anywhere (`.gitignore` covers it) and restrict it on the
  server: `chmod 600 /path/to/.env` with the backend running under a non-root user.

## 2. Stop the app connecting as the PostgreSQL superuser **[server]**

Two tooling paths exist; pick per the state of the application:

**Model A — supported today (the app is self-migrating).** On every boot the backend
re-runs schema initializers that execute DDL (`CREATE TABLE IF NOT EXISTS`,
`ALTER TABLE ... ADD COLUMN`, triggers, functions). Those statements need **ownership**,
not just grants, so `scripts/create-app-role.cjs` creates the `ucrsm_app` role, grants it
full rights and transfers ownership of the schema objects to it. The role still cannot
create databases, manage roles or read other databases — far below superuser, and the
correct choice while the app self-migrates:

```bash
# run once with an admin connection (idempotent; safe to re-run)
PGADMINUSER=postgres PGADMINPASSWORD=... node scripts/create-app-role.cjs
```

It generates a strong password, writes it into `.env` (DB_USER/DB_PASSWORD/PGUSER/
PGPASSWORD), verifies the app role can actually read the schema, and prints the restart
reminder. The sandbox/production `.env` files produced by this script are why the tables
are owned by `ucrsm_app`.

**Model B — target hardening (once the app stops self-migrating).** When boot-time DDL
has been removed from the backend (initializers gated behind a migration command), switch
to the strict DML-only role in `scripts/create-app-role.sql`: no CREATE, no ownership,
row-level DML on the 41 tables plus sequence usage, future tables covered by default
privileges. From that point migrations must run as the admin role. The verification
queries in the SQL header show how to audit the grants.

**Under Model A the ownership is intentional**, not an accident to fix: the owner can
always alter its own objects, so the DML-only guarantees of Model B do not apply. If you
later move to Model B, first hand the objects back to the admin role:
`REASSIGN OWNED BY ucrsm_app TO postgres;` (run as superuser), then apply the SQL script.

After switching `.env` to the role credentials, verify:

- `GET /api/health` and a staff login work.
- Migration/verify scripts keep using the admin role (they need DDL beyond what the app
  role may have); only the backend uses `ucrsm_app`.

## 3. Serve the app over HTTPS behind a reverse proxy **[server]**

The backend speaks plain HTTP; TLS terminates at the proxy. Example nginx site:

```nginx
server {
    listen 443 ssl;
    server_name ucrms.example.edu;

    ssl_certificate     /etc/letsencrypt/live/ucrms.example.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ucrms.example.edu/privkey.pem;

    client_max_body_size 10m;   # backend caps JSON at 5mb; leave headroom

    location / {
        proxy_pass         http://127.0.0.1:5000;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}

server {
    listen 80;
    server_name ucrms.example.edu;
    return 301 https://$host$request_uri;   # force TLS
}
```

Required `.env` changes when this is in place:

- `TRUST_PROXY=1` — only now, and only when the proxy really sets the two
  `X-Forwarded-*` headers above. Without it, `req.secure` lies and cookie/HSTS logic
  degrades; with it set but without a proxy, clients could spoof the forwarded headers,
  so it stays `0` until the proxy exists.
- `APP_BASE_URL=https://ucrms.example.edu` — used in password-reset links.
- `NODE_ENV=production` — enables the `secure` cookie flag and HSTS
  (the app already emits `Strict-Transport-Security` on HTTPS requests).
- Keep port 5000 firewalled so only the proxy (or localhost) can reach it:
  e.g. `ufw deny 5000/tcp` when nginx runs on the same host.

## 4. Response headers and Content-Security-Policy (already in code)

`backend/server.js` now sends, on every response:

- `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security` once served over HTTPS with `NODE_ENV=production`.

Why `'unsafe-inline'` stays in the script/style sources: the frontend pages use inline
`<script>` blocks and `onclick=` attributes (7 of the 17 pages), so a strict policy would
break them. The policy still blocks `<object>`/`<embed>`, framing, external `base-uri`
and cross-origin form posts — the highest-value restrictions with zero behaviour change
(verified: no page references an external origin). If a page ever needs a CDN asset,
the CSP and `tests/securityHeaders.test.js` must both be updated in the same change.

Escape hatch: set `CSP_ENABLED=0` in `.env` to disable the policy without a code change
(e.g. while debugging a reporting issue), and remove it again afterwards. The long-term
upgrade path is moving inline scripts into `.js` files so `'unsafe-inline'` can be dropped.

## 5. Session cookie posture (already in code)

- Staff sessions: `ucrms_session` cookie — `httpOnly`, `sameSite=strict`, `secure`
  in production, finite `maxAge`, token stored server-side in the `sessions` table.
- Same-origin protection on `/api` via `requireSameOrigin` in `backend/requestSecurity.js`.
- Password resets are rate-limited and audited; the recovery code flow requires
  `ACCOUNT_RECOVERY_CODE` plus admin role checks.

## 6. What still deserves attention later

- Rotate the registrar Gmail mailbox password itself (not only the app password) if that
  account's password was reused anywhere else.
- Consider `fail2ban` or proxy-level rate limiting on `/api/auth` endpoints.
- Set up automated backups per `BACKUPS.md` and rehearse the restore (mission 3).
