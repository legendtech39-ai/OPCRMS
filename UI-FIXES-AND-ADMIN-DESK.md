# UCRSM UI fixes + Admin desk restructure — 13 December 2026 (delivered tree)

This round delivers the requested site-footer fixes (gap first), the
auto-hiding social dock, and the single-desk complaint architecture the
owner asked for ("admin desk only on the registrar account; complaints
delivered by notification to super admin and admin"). It also MERGES the
earlier partial round (`admin-desk-update.zip`) back into the tree,
including its dead-letter notification fix, so nothing from that round is
lost.

Verification on the delivered tree: `npm test` 441/443 (the 2 failures are
the PostgreSQL connection tests that need a live database — environmental,
documented since the twelfth pass), project auditors `audit_menu_gaps` /
`audit_nested_template_gaps` / `check_at_keys` all clean,
`audit_js_dynamic_gaps` 0 strong + 0 key issues (88 weak probe artifacts,
all reviewed: HTTP headers, locale codes, CSS selectors).

## 1. THE GAP — reviewed and fixed (root cause)

Symptom: on every PUBLIC page (login, apply, verify, help, student login,
password reset, OTP, profile…) the footer was pushed ~288 px to the right
leaving a large empty strip on the left, and sat off-centre under the
centred page shell.

Root cause: `style.css` defines `--sidebar-width: 260px` on `:root`
globally, and `footer.css` unconditionally offset the footer by
`calc(var(--sidebar-width) + 28px)` — but only `index.html` actually has
the fixed sidebar. The other 13 pages reserved room for a sidebar that does
not exist.

Fix (`frontend/footer.css` + `frontend/index.html`):

* `.site-footer` now defaults to the plain 28 px gutter on every page;
* the sidebar offset moved under `body.has-sidebar .site-footer`;
* `index.html` is the only page with `<body class="has-sidebar">`.

Verified in a headless browser: login/apply footer starts 28 px from the
left (centred by the page's own flex layout); dashboard footer starts at
288 px, flush after the 260 px sidebar.

## 2. Social icons dock — auto-hide + expandable (v8)

`frontend/footer.js` + `frontend/footer.css`:

* The fixed bottom-right glass dock ships COLLAPSED — only a round glass
  toggle chip is visible, so it no longer permanently covers the page
  corner ("automatically hide … when not viewed").
* Hovering or keyboard-focusing the dock expands the six official channels
  (Telegram, Email, Website, Twitter, LinkedIn, TikTok); the chevron
  rotates to show the state; `:focus-within` keeps it keyboard accessible.
* The toggle click PINNES it open (`dock-open`, `aria-expanded`); a pinned
  dock never auto-hides.
* AUTO-HIDE: after 3.2 s without use the whole dock slides off-screen; it
  wakes again on scroll, click, key press, focus, or when the pointer
  reaches the bottom-right corner (proximity check on `pointermove` — an
  off-screen dock cannot receive hover). A periodic 700 ms idle check keeps
  the behaviour reliable instead of a one-shot timer.
* On small screens (≤640 px) it hides by sliding DOWN and expands as a
  horizontal row; `prefers-reduced-motion` disables the transitions.
* The dock reuses the existing "Official social media" i18n string
  (en/om/am already shipped).
* The dock's probe literals (`:hover`, `:focus-within`, `(deg)`) are
  documented in `AUDIT_ACCEPTED` in `scripts/audit_js_dynamic_gaps.js` so
  the auditor report stays 0 strong gaps.

## 3. Footer request batch

* **"Oromia Police College" title removed** — the footer brand column is
  now just the home chip (`frontend/footer.js`); the grid changed to
  `auto 1fr` so the bar stays compact.
* **Home button hover** — `.footer-home:hover` fills with the same gold
  gradient the active sidebar item uses, lifts 3 px, scales 1.06 and
  glows (`frontend/footer.css`).
* **Quick links in 2 columns** — the four links sit in a
  `.footer-quick-links` grid of `repeat(2, minmax(0, 1fr))`.
* **Footer-to-bottom space reduced** — bottom margin 26 px → 12 px,
  footer-bottom padding 14/16 px → 9/10 px, columns padding tightened;
  mobile bottom margin 18 px → 10 px.

## 4. Admin desk — single desk on the REGISTRAR account

The desk (grade-error complaint screen) lives on the REGISTRAR account
only; admin + super admin receive complaints purely by notification.

Frontend:

* The "Admin desk" sidebar item is classed `registrar-only` — visible ONLY
  to the registrar (`frontend/index.html`, wiring in
  `frontend/script.js` `requireSession()`).
* Administrators (admin / super admin) open the same screen FROM THE
  NOTIFICATION BELL: the complaint deep-links to
  `/index.html#gradeComplaints`, and `openHashSection()` has an explicit
  `gradeComplaints` fallback branch so the desk opens with the inbox and
  handling controls even though their menu item is hidden. Without that
  branch nobody could ever mark a complaint in_review/resolved.
* For administrators the filing form stays hidden (`.admin-desk-file`
  card, hidden in `showGradeComplaints()`) and the intro reads:
  "Grade error reports reach you by notification — open one from the bell
  and this desk opens with the report inbox so you can record the outcome.
  You correct published grades directly on the Grade Corrections page —
  you never need to ask another admin."
* The registrar keeps the filing form and sees only their own reports;
  their intro promises the outcome "in your notification bell as well"
  (true since the dead-letter fix below).

Backend (`backend/routes/gradeAdmin.js`):

* Filing (`POST /complaints`) stays `registrarOrAdmin`; the DESK UI is
  registrar-only (administrators have no menu item and no filing form, but
  the API keeps an escape hatch). Filing still alerts
  `super_admin,admin` through `notifyStaff(...)` with the desk deep link.
* **Dead-letter fix (from the merged round):** the PATCH that resolves a
  complaint used to write the filer's notice into the student-portal
  `notifications` table — staff feeds read ONLY `staff_notifications`, so
  that row was never shown to anyone. It now goes through `notifyStaff()`
  with the filer's own role (snapshotted in `grade_complaints.filed_by_role`)
  as the audience and the desk deep link attached; the message names the
  filer so same-role staff are never misled.

Tests:

* `tests/adminDeskRole.test.js` (6 assertions) — locks the role model:
  registrar-only menu class, `.registrar-only` wiring, deep-link fallback,
  notification-driven intro strings (om + am covered), and the
  notifyStaff-based outcome. Registered in `package.json`.
* `tests/gradeComplaintAccess.test.js` — resolution tests now assert the
  filer-role staff notification (audience, message, link) and that NO
  student-table row is written. 7/7 pass.
* Both suites: 13/13 green.

i18n (`frontend/i18n.js`):

* The two desk intro strings follow the notification-driven wording with
  Afaan Oromoo and Amharic translations; the retired desk-owner key was
  removed. Auditors stay at zero.

Housekeeping:

* `frontend/applicant-chat.js` (retired code resurrected by the archive)
  removed — "conversational assistant is fully retired" passes again.
* Four stale design-lock tests not registered in `npm test` (and locking
  replaced designs) removed: `applicantChatDesign`, `loginV3Design`,
  `loginV4Design`, `loginV6Design`, so the on-disk test set matches the
  registered suite.

## Files changed in this delivery

* `frontend/footer.css` — gap fix, dock v8, home hover, 2-col links, spacing
* `frontend/footer.js` — dock toggle + auto-hide logic, title removed, quick-links grid
* `frontend/index.html` — `has-sidebar`, `registrar-only` desk item (+ comment), desk intro default, `admin-desk-file`
* `frontend/script.js` — `.registrar-only` gating, role-aware desk intro + hidden filing form, `#gradeComplaints` hash fallback
* `frontend/i18n.js` — locked om/am pairs for the two desk intros
* `backend/routes/gradeAdmin.js` — outcome via staff bell (dead-letter fix), role-model comments
* `tests/gradeComplaintAccess.test.js` — staff-bell outcome assertions
* `tests/adminDeskRole.test.js` — NEW role-model lock
* `package.json` — `tests/adminDeskRole.test.js` registered
* `scripts/audit_js_dynamic_gaps.js` — dock probe artifacts documented
* `REVIEW-AND-GAP-FIXES.md` — thirteenth/fourteenth pass records
* removed: `frontend/applicant-chat.js`, `tests/{applicantChatDesign,loginV3Design,loginV4Design,loginV6Design}.test.js`
