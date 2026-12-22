# Glassy Login — change notes (full corrected build)

This build contains the complete corrected UCRSM project with the **Glassy Login v3**
work applied and the **Glassy v4 "sky & silver, centred card" revision** on top
(2026-12 photo references). The login page follows the wireframe in
*Oromia Police College.pdf* element for element.

## Glassy v4 revision (photo references: centred glass card, Avant Garde Gothic, Glassy OTP V15)

| File | Change |
| --- | --- |
| `frontend/login-page.css` | Every login-family page now renders as **ONE compact card centred on both axes** (640px sign-in card, 640px helpers). Canvas is a **transparent sky-and-silver night**: sky-blue and silver aurora orbs, silver horizon and sheen over the silver-slate `#14263f → #0b1728` sky. Inputs are **pill-shaped translucent glass** and the primary button is the reference **sky gradient** (`#37d2ff → #58b6ff → #2f7fe8`). The typeface stack leads with **Avant Garde Gothic** (URW Gothic / Century Gothic / Questrial fallbacks). Violet removed in favour of silver. `[hidden]` always wins over the glass panels' `display:flex`. |
| `frontend/otp-verification.html` | **New Glassy OTP verification page** matching the "Glassy OTP V15" reference: centred glass card, six segmented one-time-code boxes (auto-advance, paste, Enter), sky Verify pill, and the verified state — green glowing badge, "You're verified", two glass status cards with green checks (Email confirmed / Device trusted), white Continue pill and Replay demo, plus the floating demo toolbar (Demo code 246824 / Try wrong / Autofill). Verification is a self-contained demo (the accepted code is printed in the toolbar); `otpVerify()` is the single hook to swap in a real server OTP endpoint later. |
| `frontend/help.html` | Quick-link chip **OTP verification** → `otp-verification.html`. |
| `frontend/reset-password.html` | Applicant password-reset moved into the centred glass family (same card, pill inputs side by side, brand block). All behaviour ids and the `reset-password.js` flow unchanged; the invalid-token hidden form now actually hides. |
| `frontend/super-admin-recovery.html` | Joins the glassy family: aurora scene + glass skin + pill inputs + sky button. Endpoint and ids unchanged. |
| `frontend/student-login.css` | Student split-screen now renders as a **centred rounded card** (green/gold identity untouched); same Avant Garde typeface stack. |
| `frontend/i18n.js` | 17 new OTP keys in **English, Afaan Oromoo and Amharic**. |
| `tests/loginV7Design.test.js`, `tests/studentLoginDesign.test.js` | Lock-ins updated to the sky/silver centred design + OTP page coverage (structure, ids, demo wiring, verified state, i18n). |

All suites pass: login/student design 31/31, i18n coverage audit zero strong gaps,
83/83 across the affected suites.

## Glassy v5 revision (login forms centred, dead-centre of the viewport)

| File | Change |
| --- | --- |
| `frontend/login-page.css` | The card family is now compact enough to sit **dead-centre on standard laptop heights** (1280×800 / 1366×768): smaller logo medallion (76px), tighter clamped paddings/gaps on the card, form panel, portal boxes and help boxes, smaller brand type. The shell also carries **`margin: auto`** — the flex safe-centre pattern, so on very short viewports the card scrolls from the top instead of being clipped. Wireframe structure, ids, i18n keys and the sky/silver palette are unchanged. |
| `frontend/student-login.html` | The student sign-in **joins the centred glass family**: same `login-scene` + `login-shell` glass card, same sky/silver canvas, fonts and pill inputs as the staff page, distinguished by CONTENT — Student Portal brand, student-number credential, three feature chips, student help note and Staff sign-in box. All behaviour ids (`studentLoginForm`, `studentNumber`, `studentPassword`, `passwordToggle`, `studentLoginMessage`, `studentLoginButton(+Text)`, `studentLoginLanguage`) preserved. |
| `frontend/student-login.css` | Now a small **accent layer** on the shared skin (feature chips row, apply line, slightly tighter 560px card). The old green/gold split screen is retired. |
| `frontend/otp-verification.html` | The six digit boxes and the demo toolbar carry `data-i18n-aria-label` keys, so assistive text translates too. |
| `frontend/i18n.js` | New keys in **English, Afaan Oromoo and Amharic**: `otpDigit1…6`, `otpDemoToolbarLabel`, `stlFeaturesLabel`, plus the loose phrase for the OTP page title. |
| `tests/loginV7Design.test.js` | New lock-in: the centred card survives short viewports (safe-centre `margin:auto`, compact medallion/form paddings); student-login.html added to the family stylesheet loop. |
| `tests/studentLoginDesign.test.js` | Rewritten for the joined family: shared skin order, one centred glass card structure, no rival split design, ids, cross-links, i18n coverage, stl- self-consistency. |

Design + i18n suites: 47/47 passing; the page-by-page i18n gap audit reports zero
gaps across every public page.

## What changed (glassy v3, earlier work)

| File | Change |
| --- | --- |
| `frontend/login.html` | Rebuilt as the Glassy v3 sign-in page, matching the PDF wireframe: circular college logo → Oromia Police College → Registrar Management System → Wel Come Back, "Account Access Portal" kicker with the language selector on its right, **UserName and Password side by side** (Show toggle inside the password field), **Sign in** button, the two portal boxes (**Student Registration Portal** → `online-registration.html`, **Student Portal** → `student-login.html`), and — per the PDF's "(link only)" annotation — the help row rendered as **links only**: "Need help signing in?" → `help.html`, "Reset password" → `forgot-password.html`. No recovery forms live on the login page any more. Idle-logout notice auto-hides five minutes after logout. |
| `frontend/login-page.css` | Glassmorphism skin: frosted translucent panels over a deep sapphire aurora (orbs, grid, horizon, light sweep, vignette), fluid layout with no fixed sheet and no script scaling, full `prefers-reduced-motion` support. Shared by the sign-in, help and reset pages. |
| `frontend/help.html` | New dedicated **sign-in help page** (opened by the help link): three recovery steps, quick links to reset request, Super Admin recovery console and both portals, registrar-office contact line. |
| `frontend/forgot-password.html` | New dedicated **password-reset request page** (opened by the reset link): enter username, server emails a single-use reset link valid 30 minutes (`POST /api/auth/password-reset-request`). |
| `frontend/i18n.js` | New i18n keys for every login / help / reset page string in **English, Afaan Oromoo and Amharic**. |
| `tests/loginV7Design.test.js` | Design lock-in tests for the staff sign-in page (PDF structure, links-only help row, glass identity, endpoints, idle notice, reduced motion, fluidity). |
| `tests/studentLoginDesign.test.js` | Design lock-in tests for the student sign-in page (separate palette, dedicated stylesheet, cross-links). |

Both design suites pass (23/23), as do the i18n suite (12/12) and the rest of
`npm test` coverage listed in `package.json`.

## Page flow

```
login.html ─┬─ "Need help signing in?" → help.html ── back to sign in
            ├─ "Reset password"        → forgot-password.html ─ back to sign in
            ├─ Student Registration Portal → online-registration.html
            └─ Student Portal              → student-login.html
```

## Running

```bash
npm install
cp .env.example .env   # fill in DB + SMTP values (.env is NOT included in this zip)
npm start              # node backend/server.js
```

## Zip layout

Everything needed to run is included: `backend/`, `frontend/`, `tests/`,
`scripts/`, `database-backups/`, docs, `package.json` + lockfile and
`.env.example`. Excluded on purpose: `node_modules/` (restore with
`npm install`), `.git/`, `.env` and its history (secrets), `backups/`,
`safe-backup-*/`, `tmp/`, editor config and `*.bak` / `*.backup-*` /
`*.before-*` clutter.
