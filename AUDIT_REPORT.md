# YRC SYS audit report

**Review date:** 2 December 2026  
**Scope:** tracked repository at `yrc-publish/` (Git remote `anujdm12/YRC`), source and templates, deployment guidance, schema and migration code, and available automated tests. The sibling files at the workspace root are a separate, divergent copy and are not the tracked Git checkout.

## Outcome

This is a source audit, not a verified production sign-off. The local environment has no installed Python runtime (`py -0p` reports none), so the Flask app and its unittest suite could not run. The public Render URL could not be loaded with the available browser tools. No production login, database or environment settings were available. No production records were changed and no migration was run. QR attendance has since been implemented in this repository as an additive feature, but it has not been runtime tested and must be validated in staging before an official event.

Two low-risk HTTP security headers were added, and the tracked app's email notification imports were restored. These changes need runtime regression testing before deployment.

## Feature inventory

| Area | Inventory | Status |
|---|---|---|
| Authentication and roles | Admin login/logout, password management CLI, session-token revocation, Super Admin and Department Admin scopes, student sign-in/logout/change-password, login attempt throttling | WARNING â€” source paths present; no runtime or unauthorized-access tests could run. |
| Volunteer portal | Public registration, application tracking, student profile, event/attendance history, semester progress, department leadership display | NOT TESTED |
| Registration review | Registration window, department-scoped application review, approve/reject/delete, CSV export, optional SMTP notices and history | FIXED â€” restored `smtplib` and `EmailMessage` imports in `app.py`; NOT TESTED â€” email delivery. |
| Student records | List/filter/create/edit/status/deactivate, CSV import, department/cohort links, credentials and profile/history | WARNING â€” registration number has a unique schema constraint; no live-data uniqueness audit was run. |
| Departments and leaders | Department registry/detail, memberships, student leaders, appointed department leaders/secretaries, photos | NOT TESTED |
| Cohorts/batches | Cohort registry, registration-prefix mappings, pending review, assignment/unassignment, exports and participation summaries | NOT TESTED |
| Events | Create/edit/status, semester and eligibility settings, participant recommendation/manual selection/import, participant removal | NOT TESTED |
| Attendance and credits | Mark individual/all selected participants, attendance CSV, reviewed sheet import, duplicate prevention, credit review/entry | WARNING â€” attendance has a unique `(event_id, student_id)` constraint; data-level association checks were not run. |
| Eligibility and reports | Semester 1â€“4 rules/status, certificate review, eligibility exports, attendance/credit/student reports and report builder/history | NOT TESTED |
| Admin operations | Admin account management, audit logs, dashboard, settings, fair selection | NOT TESTED |
| QR event attendance | Shared event session, multi-device scanning, existing attendance writes, live polling, coordinator heartbeat and camera controls | NOT TESTED — code added, but runtime/browser verification is unavailable. |

### Main pages and route groups found

The Flask app includes `/login`, `/`, `/admins`, `/audit-logs`, `/settings`, `/departments`, `/students`, `/cohorts`, `/convenors`, `/events`, `/selection`, `/attendance`, `/reports`, `/semesters`, `/eligibility`, `/registrations`, and the `/volunteer` registration, tracking, sign-in and portal pages. Related route families cover student, department, cohort, event, participant, attendance, semester, report, registration, CSV export, photo delivery and credential operations. Templates are under `templates/`; assets are under `static/`.

Six templates (`academic_calendar.html`, `report_history.html`, `report_maker.html`, `report_print.html`, `semester_consolidated.html`, `volunteer_portal.html`) had no matching route or `render_template()` reference in the tracked app during this search. They are **WARNING / approval needed before removal**: absence of source references does not establish that they are not used by another branch or planned workflow. The report maker/history templates also refer to endpoint names that are not defined in this app, so those pages cannot be served by the current tracked Flask source as-is.

## Findings and changes

### FIXED

- **Email notices could not be sent from the tracked deploy copy:** `registration_email()` references `smtplib.SMTP` and `EmailMessage`, but those names were not imported. Restored both imports in `app.py`.
- **Missing browser hardening headers:** added `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: strict-origin-when-cross-origin` in an `after_request` hook in `app.py`.
- **QR attendance integration:** added a session-backed scanner to event workspaces. Scans automatically enroll active students in the event roster and write to existing attendance rows in one transaction. Session locking and uniqueness prevent duplicate check-ins across devices. Session/device/scan tables are additive and do not rewrite old records. Added a case-insensitive registration-number lookup index.

### PASS (static source inspection only)

- SQL statements inspected use parameter placeholders for request values; dynamic `IN` lists are constructed from placeholder counts, not user-supplied SQL fragments.
- Password handling uses Werkzeug password hash/check functions in inspected admin and volunteer authentication flows.
- Write requests are covered by a session CSRF token check; logout routes use POST.
- Database schema declares unique student registration numbers, unique event/student participant pairs and unique attendance event/student pairs.
- Deactivation/cancellation workflows preserve linked history in the reviewed code. I did not run any destructive endpoint or inspect production records.
- Dependencies listed are Flask, Gunicorn, psycopg and Pillow; each has an apparent runtime use in the source. Dependency installation or vulnerability scanning was unavailable.

### WARNING â€” needs owner/configuration review

- **Shared volunteer password:** both single and bulk credential issuance set the same short literal `KJU`. The bulk action can reset accounts for inactive/removed roster entries too. Replacing this safely needs an agreed delivery and first-login reset flow so students can receive unique credentials without exposing a roster-wide password file. No credential reset was performed.
- **Cookie and secret deployment settings:** `SESSION_COOKIE_SECURE` depends on `COOKIE_SECURE=1`; `SECRET_KEY` falls back to a process-random value. The README documents the production settings, but the Render environment could not be inspected. Confirm a persistent secret and secure cookies in Render.
- **Student list scalability:** the `/students` view fetches matching rows without pagination. This can become slow and memory-heavy as the roster grows; pagination should be introduced with regression checks for filters, CSV exports and department scope.
- **External frontend assets:** shared templates load charting, 3D and web-font assets from external CDNs. The full Three.js bundle is included on most admin pages. This adds network/privacy dependencies and page weight; defer scripts to pages that use them after UI testing.
- **QR scanner library:** the QR page loads pinned `html5-qrcode` 2.3.8 from jsDelivr. Its upstream project describes itself as being in maintenance mode; CDN availability and mobile browser compatibility need staging validation. Flashlight and camera switching are best-effort device features.
- **CSP:** no Content Security Policy was found. Inline scripts/styles and CDN assets need a nonce/hash or cleanup plan before a restrictive policy can be safely enabled.
- **Backup/recovery:** project guidance itself says tested backup retention and restore procedures are outstanding. Confirm the Render database provider and recovery process before production migrations.
- **Workspace/deploy mismatch:** the workspace root is not a Git checkout and differs from `yrc-publish/`; root-level code includes changes absent from the tracked deploy repo. Keep one authoritative source to avoid testing one copy and deploying another.
- **Deployment configuration:** no `render.yaml` or `Procfile` is tracked in this repository. Render's start command, health checks, persistent database and environment variables therefore remain unverified.

### REMOVED

- None. No feature was demonstrably disconnected or redundant enough to remove safely from source review alone. Certificate records remain part of eligibility; no certificate showcase was added or removed.

### Approval needed before removal

- The six unreferenced templates listed above. Confirm whether they are retired drafts or intended features before deleting them.
- The shared `KJU` password workflow. Replacing it needs an agreed student credential delivery/first-login-reset design; avoid a broad password reset until that workflow is ready.

## Security and data integrity limits

- No SQL injection pattern was confirmed in inspected parameterized queries, but this was not a full taint analysis.
- Role scoping and department membership checks are implemented in the shared admin decorator and route handlers. They still need endpoint-by-endpoint tests for all role combinations, especially export, import and bulk operations.
- Upload size is capped at 5 MB globally; convenor images are decoded and normalized with Pillow. CSV import and spreadsheet formula-safety paths exist, but uploaded file handling was not exercised.
- Startup migrations are additive in the reviewed schema. I did not execute them against either local database or production; therefore idempotence, SQLite/PostgreSQL parity and preservation of actual historical rows are NOT TESTED.
- QR check-ins store coordinator identity and scan timestamps, and use the existing event/student attendance uniqueness. These behaviors are source-reviewed only; multi-device concurrency, SQLite/PostgreSQL parity and browser permission outcomes remain NOT TESTED.

## Files changed

- `app.py` â€” restored email imports; added three security response headers.
- `database.py` â€” included the session table in PostgreSQL generated-ID handling.
- `templates/event_detail.html`, `templates/attendance_qr.html`, `static/qr-attendance.js` â€” event link, scanner UI and client behavior.
- `README.md` â€” QR setup and HTTPS usage notes.
- `tests/test_volunteer_portal.py` â€” added a focused response-header test.
- `tests/test_qr_attendance.py` â€” added multi-device duplicate, live-count and closed-session tests.
- `AUDIT_REPORT.md` â€” this audit record.

## Regression results

| Check | Status |
|---|---|
| Source/repository inventory | PASS â€” static inspection |
| Automated unittest suite (`tests/`) | NOT TESTED â€” no Python interpreter installed; added a focused header assertion but could not execute it |
| Flask startup / route smoke test | NOT TESTED â€” no Python interpreter installed |
| Email notice and SMTP integration | NOT TESTED |
| QR attendance unit test | NOT TESTED â€” test added; Python runtime unavailable |
| QR camera on Android/iPhone/desktop | NOT TESTED â€” requires HTTPS browser and device permission |
| Role/permission matrix | NOT TESTED |
| Desktop/tablet/mobile layout | NOT TESTED â€” live URL and browser control unavailable |
| Production database integrity / backup | NOT TESTED â€” no production DB access; no migration attempted |
| Render startup/runtime/deployment | NOT TESTED â€” deployment environment unavailable |

**Deployment recommendation:** do not treat this source review as a production approval. First run the repository's tests and a staging smoke/permission test in an environment with Python and a disposable database, verify email configuration and Render environment settings, and exercise student credential reset before deployment.



## QR feature delivery

Changed both the workspace-root app and tracked `yrc-publish` copy: `app.py`, `database.py`, `templates/event_detail.html`, `templates/attendance_qr.html`, `static/qr-attendance.js`, `README.md` and `tests/test_qr_attendance.py`. QR scans now add active students to event participants automatically and mark them Present in one transaction. The additive startup schema creates event sessions, transient connected-device heartbeats and per-session scan history; existing attendance data is not rewritten. Event cancellation closes an active QR session. Device heartbeat rows are cleared when a session closes.

**Test status:** the new test covers two authorized clients, one successful scan, one duplicate, live counts/device presence, and rejection after closing. The test could not execute because Python is unavailable. The browser scanner has not been tested on physical Android/iPhone/desktop devices.
