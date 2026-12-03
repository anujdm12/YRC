# YRC SYS: pre-migration audit and Netlify preparation

**Audit scope:** repository working tree on `migration/netlify-pilot`, checked 2026-12-03. The working tree already contained uncommitted changes when this branch was created. Those changes were preserved and are included in this source review; they have not been staged or committed. This report is a proposal only. No deployment, production connection, database query, schema change, or test run was performed.

## A. Existing architecture

- **Verified from source:** one Flask application in `app.py`, server-rendered Jinja templates in `templates/`, and CSS/JavaScript/image assets in `static/`. Business rules, access control, request handling, and persistence are concentrated in `app.py`; `database.py` is a small SQLite/PostgreSQL compatibility layer. There is no separate frontend/API service.
- **Verified from source:** `requirements.txt` includes Flask, Gunicorn, psycopg 3, and Pillow. `app.py` calls `init_db()` on import, so both WSGI import and Flask CLI startup connect to the configured database and run schema/data initialization.
- **Verified from source:** the working tree has three test modules (`test_volunteer_portal.py`, `test_semester_eligibility.py`, and the uncommitted `test_qr_attendance.py`). Tests were inspected but not run.
- **Verified from repository configuration:** `yrc.db` is ignored by `.gitignore`; there is no tracked database file in this Git checkout. CSV and local database files in its parent workspace are outside this Git repository and were not read.
- **Verified from source:** Google Drive API calls are used to list certificate PDF names; SMTP is optional for volunteer registration decisions. The QR page loads a pinned `html5-qrcode` browser script from a CDN. These are the identified external integrations. Whether any are enabled in production is unknown.
- **Verified from source:** the site has an existing YRC theme, logo, and multiple CSS bundles. Keep these as visual references during migration; no new branding or palette is proposed.

## B. Database and Render findings

### Database

- **Verified from source:** `DATABASE_URL` takes precedence and selects PostgreSQL when non-empty. `postgres://` is normalized to `postgresql://`; psycopg is used. Otherwise, SQLite is opened at `DATABASE_PATH`, defaulting to relative `yrc.db`, with foreign keys enabled. Each Flask request opens a connection through `g` and closes it at teardown.
- **Verified from repository documentation, not deployment config:** README describes SQLite for local use and documents PostgreSQL/Neon through `DATABASE_URL`. It says PostgreSQL schema setup happens automatically and SQLite-to-PostgreSQL copying is a separate step.
- **Not verified / requires Render access:** the actual production engine, current `DATABASE_URL` presence, whether SQLite is selected, whether its path is on a persistent disk, disk mount path/size, database provider/plan, backup schedule, retention, and restore history. No secret values were read or displayed.
- **Verified from source:** schema initialization is idempotent in intent (`CREATE TABLE IF NOT EXISTS`, column checks, additive `ALTER TABLE`), but `init_db()` also performs data updates and backfills on startup. Examples include normalizing legacy pending applications, adding session tokens, populating departments/cohort links, and assigning event departments. Startup is therefore not a read-only operation and must not run against production from Netlify.
- **Verified from source:** uploaded convenor/leadership images are normalized in memory and stored in database `photo_data` (PostgreSQL `BYTEA`, SQLite blob), rather than written as files to a local upload directory. No other local upload storage was identified.
- **Verified from source:** `migrate_sqlite_to_postgres.py` is not a safe current production migration procedure. It imports `SCHEMA` from `app.py` (which runs `init_db()` during import), checks/copies only a legacy subset of tables, includes a `credits` table not declared in the current `SCHEMA`, and omits many current tables (for example departments, cohorts, student accounts, semester data, volunteer applications, and QR session data). Do not run it against production or use it for a cutover without a separately reviewed, complete migration and restore plan.

### Render

- **Verified from repository configuration:** no `render.yaml`, `Procfile`, Dockerfile, Netlify config, or migration directory is present in this checkout. README contains operational notes for a possible Render + Neon setup, but it is not proof of the live service settings.
- **Not verified / requires Render access:** service type, start command, branch/commit currently deployed, environment variable names (values must remain private), persistent disk settings, health checks, deploy hooks, auto-deploy policy, deploy history, logs, database attachment, backups, and domain/custom-domain setup.
- **Render manual check:** inspect the service and database dashboards in read-only mode. Confirm engine/provider, whether the runtime has `DATABASE_URL` configured (do not copy or share its value), or otherwise inspect `DATABASE_PATH` and the disk mount. Confirm a recent successful backup and document the restore method. Record environment variable *names and purpose only*, plus start command and deployed commit. Do not edit service settings during this audit.

## C. Security audit

| Area | Finding and status |
|---|---|
| Secret key | **Verified from source:** `SECRET_KEY` is used when set; otherwise a new random key is generated at each process start. In production this can log users out on restart and break sessions across workers. Confirm a stable, private production value exists; do not rotate it during migration. |
| Password storage | **Verified from source:** admin, volunteer, and student passwords use Werkzeug `generate_password_hash` / `check_password_hash`. The minimum configured length is eight characters in relevant password-setting flows. The README describes a shared `KJU` bulk-issued student credential; this is a security weakness and should be replaced by unique temporary credentials or a forced reset flow before broad portal rollout. Do not issue/reset credentials as part of this audit. |
| Sessions | **Verified from source:** Flask's default signed client-side session is used. `HttpOnly=True`, `SameSite=Lax`; `Secure` is enabled only when `COOKIE_SECURE=1`, which defaults off. Admin/student session tokens in the database support revocation, and login/password changes clear or replace session state. Live cookie settings and secret stability are **not verified**. |
| CSRF | **Verified from source:** a global `before_request` guard checks a session token on POST; templates include hidden tokens. Volunteer tracking is explicitly exempted and is read-only in the inspected route. The existing guard reads form fields only, so a JSON API needs a reviewed token-header path or another same-origin CSRF design. |
| Login limiting | **Verified from source:** admin and volunteer sign-in count failed attempts by username/register number over 15 minutes and reject after eight; public registration allows five attempts per client address per hour. Attempts are stored in the application database. Limits are not IP+account based and stale records are not visibly pruned here; review abuse resistance and table growth. Proxy trust must be configured carefully before using client IP for limits. |
| Session revocation | **Verified from source:** database session tokens are checked for administrators and volunteers. Admin activation state and volunteer active status are also checked. Existing templates are not a replacement for authorization checks in future API endpoints. |
| Authorization / isolation | **Verified from source:** admin roles include `super_admin` and `department_admin`; decorators and route allowlists apply department scope, with shared CA/CS behavior. Volunteer pages check the authenticated student account. New API endpoints must reuse these backend checks and add object-level access tests; UI filtering alone is insufficient. |
| Volunteer privacy | **Verified from source:** portal queries are scoped to the signed-in volunteer, and leadership photos are served after role/session and department checks. Admin exports and reports expose roster/contact information and must remain role restricted. Production privacy policy and retention settings are **not verified**. |
| API / CORS | **Verified from source:** there is no versioned JSON API or CORS configuration in the inspected source. Current routes primarily return HTML/forms/CSV, with a few QR JSON endpoints. Prefer a same-origin Netlify proxy and no permissive CORS. |
| Uploads | **Verified from source:** image content is limited to 5 MB, decoded and checked as JPEG/PNG/WebP, pixel-limited, normalized, and saved to the DB. Continue serving it through an authorized backend endpoint; do not expose raw DB blobs or upload data to frontend bundles. |
| SQL injection | **Verified from source review:** user data in normal SQL predicates is passed as parameters. Some SQL strings interpolate placeholder counts or internal table/column names; those are derived from code-controlled values. No direct untrusted SQL fragment was identified in this review. Keep dynamic identifiers allowlisted and parameters bound in new API code. |
| HTTP hardening | **Verified from source:** `nosniff`, frame denial, and strict-origin referrer headers are added. No Content-Security-Policy or explicit HSTS is visible in Flask source; confirm whether Render/CDN supplies them and consider a tested CSP, especially given the QR CDN dependency. |

## D. Feature, route, and data inventory

Routes below are verified in the current working tree. Forms and templates are the current UI; there is no existing standalone API contract. New JSON endpoints are proposed in section G. Database dependencies name the primary tables, not every joined lookup.

| Feature | Existing implementation and routes | Main data dependencies | New API and frontend work | Verification needs |
|---|---|---|---|---|
| Volunteer login | `/volunteer` | `student_accounts`, `students`, `login_attempts` | Session login/logout API; volunteer sign-in screen | Correct account, inactive account, lockout, session revocation, CSRF |
| Volunteer self-registration | `/volunteer/register`, `/volunteer/track` | `volunteer_applications`, registration settings/attempts/history, `departments`, `semesters`, `cohorts` | Application form and status lookup; do not expose password hashes or unnecessary DOB/contact data | Validation, duplicates, closed window, throttling, approval and privacy |
| Profile management | `/volunteer/home`, POST `/volunteer/update-profile`, `/volunteer/change-password` | `students`, `student_accounts` | Read/update own profile and password endpoints | Cannot read/update another student; password change revokes old sessions |
| Event listing | `/volunteer/home`, admin `/events`, `/events/<id>` | `events`, `event_departments`, `event_participants`, `students` | Volunteer event list; admin event details | Role/scope, cancelled/closed events, department visibility |
| Event registration | Selection/management routes: `/events/<id>/participants/select-multiple`, `/select`, `/recommend`, `/participants/import`, `/participants/<sid>/remove` | `event_participants`, `selection_history`, `events`, `students`, `departments` | Admin participant selection APIs; no volunteer self-registration route was found | Capacity, duplicate, department scope, audit/history |
| Attendance | `/attendance`, `/events/<id>/attendance/<sid>`, `/attendance/export/<id>.csv`, `/attendance/import` and import review/confirm/cancel routes | `attendance`, `event_participants`, `participation_import_batches/rows`, `students`, `events` | Attendance read/mark/export APIs; import preview/confirm workflow | Idempotence, permissions, preview vs commit, historical data, CSV formula safety |
| QR attendance | **Working-tree change:** `/events/<id>/attendance/qr` and `/start`, `/stop`, `/status`, `/presence`, `/scan`; `attendance_qr.html`, `qr-attendance.js` | `attendance_sessions`, `attendance_session_devices`, `qr_attendance_scans`, attendance and participants | Keep scanner page in React pilot only after JSON contract; camera/check-in calls stay same-origin | Multiple devices, duplicate scan, unauthorized QR values, active session close, mobile camera/HTTPS |
| Semester eligibility | `/eligibility`, `/semesters`, `/semesters/<id>`, `/semesters/<id>/report.csv` | `semesters`, `semester_rules`, `semester_certificates`, `semester_eligibility_history`, attendance, events, students | Eligibility read/admin-rule and certificate review APIs | Rule calculations, historical semesters, department restrictions, audit |
| Certificates | Semester certificates submitted/reviewed on semester detail and student profile; `/students/<id>`; external Drive PDF-name lookup in admin flow | `semester_certificates`, `students`, semester history; Drive is external | Certificate submission/review APIs; document/provider details should stay backend side | Verification state, ownership, Drive key protection, records/attachments |
| Department administration | `/departments`, `/departments/<id>` and student/leader/update/status subroutes; `/convenors` and leadership routes | `departments`, assignments, transfers, leadership appointments, students | Super Admin and department-scoped views/mutations | Cross-department IDOR, status changes, audit trail, photo authorization |
| Super Admin administration | `/`, `/admins` and create/update/remove routes, `/audit-logs`, `/settings` | `admins`, `admin_roles`, `admin_department_assignments`, `admin_audit_logs` | Role-managed dashboards and admin actions | Role escalation, last-admin cases, revocation, audit completeness |
| Cohort and batch management | `/cohorts`, `/cohorts/<id>`, create/status/settings/mapping/assign/remove and CSV exports | `cohorts`, `cohort_departments`, `cohort_prefix_mappings`, `students`, applications | Scoped cohort pages, mapping/assignment actions, exports | Preserve legacy labels/history; validate mapping and scope |
| Reports | `/reports`, `/reports/attended-students.csv`, `/reports/students.csv`, `/reports/priority-students.csv`, report maker/history/print routes | students, events, attendance, semesters, eligibility, audit/import history | Filtered report endpoints and downloads; protect personal data | Filter parity, department scope, CSV encoding/formula injection |
| Convenor management | `/convenors`, `/convenors/department` and appointment save/retire; `/volunteer/convenor-photos/<filename>` | `student_convenors`, `department_leadership_appointments`, `departments`, image blobs | Admin management and scoped volunteer leadership contacts | Dates/status, department isolation, unauthorized photo retrieval |
| Audit logs | `/audit-logs` | `admin_audit_logs`, admins | Read-only, Super Admin audit endpoint | Ensure mutations are logged and no secret/password contents are recorded |

**Other verified route groups:** `/students` roster create/import and filters; `/students/<id>` profile, edit/status/delete/remove and credentials; `/events` create/manage, semester/eligibility/delete; `/selection`; semester CSV; registration manager routes; favicon and 404. These must be included when choosing pilot pages. “Delete” routes need careful semantic verification because some retain history while others remove records.

**Data table inventory (from `SCHEMA` in `app.py`):** `admins`, `admin_roles`, `departments`, `admin_department_assignments`, `cohorts`, `cohort_departments`, `cohort_prefix_mappings`, `students`, `department_transfers`, `student_accounts`, `events`, `event_departments`, `event_participants`, `selection_history`, `attendance`, `attendance_sessions`, `attendance_session_devices`, `qr_attendance_scans`, `login_attempts`, `admin_audit_logs`, `participation_import_batches`, `participation_import_rows`, `semesters`, `semester_rules`, `semester_certificates`, `semester_eligibility_history`, `student_convenors`, `department_leadership_appointments`, `department_student_leaders`, `department_membership_exclusions`, `volunteer_applications`, `volunteer_application_history`, `volunteer_registration_settings`, and `volunteer_registration_attempts`. `init_db()` also performs compatibility checks/updates for older columns. Confirm actual live schema with a read-only schema inspection before designing any migration; do not query or export row contents for this audit.

## E. Netlify compatibility

- **Assessment:** React + Vite + TypeScript is suitable for a new static frontend, with Flask retained as the only business-logic and database owner. Netlify should serve the built frontend and proxy API requests to the existing Render service. The current Jinja application is not a React app and cannot be moved by changing hosting alone.
- Use a small pilot page (for example, read-only volunteer home/event list) first. Keep existing Flask pages available on Render during rollout. Port one feature at a time and compare results against existing routes.
- No serverless function should import `app.py`, call `init_db()`, or receive production database credentials. Netlify functions are not needed for this same-origin proxy architecture.
- Netlify static hosting is compatible with asset delivery and SPA fallback. Same-origin API proxy behavior, cookies, CSRF, cache bypass on authenticated paths, and upstream availability need staging verification.

## F. Recommended architecture and folders

```text
frontend/
  index.html
  package.json
  vite.config.ts
  src/
    app/                 # router, session bootstrap, shared layout
    api/                 # typed fetch client, CSRF handling, error mapping
    features/
      volunteer/ events/ attendance/ eligibility/
      departments/ cohorts/ reports/ admins/ registrations/
    components/
    styles/              # preserve established YRC tokens and identity
    types/
backend (existing Flask app, incremental extraction only):
  app.py                 # retain current routes during transition
  api/
    __init__.py          # versioned Blueprint registration
    auth.py volunteers.py events.py attendance.py
    eligibility.py departments.py cohorts.py reports.py admins.py
  database.py            # existing adapter, keep one DB connection policy
  services/              # extract business logic only as needed by HTML + API
  templates/ static/     # legacy UI remains available during rollout
```

Avoid duplicating business rules in React. Extract shared service functions only where an API and current HTML route need the same operation. Preserve existing tables and IDs; API work does not require a schema change by itself.

## G. API and proxy proposal

Prefix new JSON endpoints with `/api/v1`. Return JSON errors consistently (`401` unauthenticated, `403` unauthorized, `404` out of scope/not found, `400/422` invalid input, `429` rate limited). API authentication should use the existing Flask session and database revocation token. Do not put tokens, database credentials, Drive keys, or SMTP credentials in frontend code.

| API group | Proposed endpoints (not implemented) | Access |
|---|---|---|
| Session | `GET /api/v1/session` (current identity/roles), `GET /api/v1/csrf`, `POST /api/v1/auth/admin`, `POST /api/v1/auth/volunteer`, `POST /api/v1/auth/logout` | Public login; session-protected identity/logout |
| Volunteer | `GET /api/v1/volunteer/me`, `PATCH /api/v1/volunteer/me`, `POST /api/v1/volunteer/password`, `GET /api/v1/volunteer/events`, `GET /api/v1/volunteer/eligibility` | Signed-in volunteer; own record only |
| Applications | `POST /api/v1/applications`, `GET /api/v1/applications/status`; admin list/review/settings endpoints | Public submission/status with privacy-safe lookup; authorized registration manager for review |
| Events/attendance | `GET/POST /api/v1/events`, `GET /api/v1/events/{id}`, participant and attendance actions, `POST /api/v1/events/{id}/qr-sessions`, QR scan/status/device actions | Existing role decorators plus event/department object checks |
| Eligibility/certificates | `GET /api/v1/semesters`, `GET /api/v1/semesters/{id}/eligibility`, certificate submit/review actions | Volunteer own submission/status; admin review; Super Admin rule changes |
| Departments/cohorts | Read and scoped admin create/update/assignment endpoints | Super Admin or assigned Department Admin; object-level scope enforced server-side |
| Reports/admin/audit | Filtered reports/downloads, admin lifecycle, audit log reads | Explicit role permissions; reports and audit restricted to allowed roles |

Every state-changing API request should require CSRF. Use `GET /api/v1/csrf` to obtain a token, retain it in memory, and send it as `X-CSRF-Token` on unsafe requests; update the Flask guard to constant-time validate that header for JSON while retaining form tokens for legacy pages. Never enable wildcard CORS or `Access-Control-Allow-Credentials: *`. With a same-origin proxy, browsers call relative `/api/v1/...` paths and CORS is unnecessary.

**Proposed Netlify rule (illustrative only; replace the placeholder with the confirmed Render origin and validate syntax before enabling):**

```toml
[[redirects]]
  from = "/api/*"
  to = "https://<confirmed-render-service-host>/api/:splat"
  status = 200
  force = true

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

The API rule must precede the SPA fallback. Do not add this active rule until the backend origin and staging behavior are verified. Ensure authenticated API responses and HTML containing CSRF values are not publicly cached; use `Cache-Control: no-store` for session/CSRF/private data. The reverse proxy should pass `Set-Cookie` as a host-only cookie on the Netlify origin; do not set a broad `Domain`. Set `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/` after HTTPS staging validation. Do not let Netlify cache personalized responses.

## H. Environment variables

**Existing backend names verified in source/docs:** `DATABASE_URL` (PostgreSQL selection), `DATABASE_PATH` (SQLite path), `SECRET_KEY`, `COOKIE_SECURE`, `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`; Google Drive integration uses a key passed into its lookup helper, but the exact source of that value should be confirmed in the deployment settings without disclosing it. `DB_PATH` is an internal app variable derived from `DATABASE_PATH`, not a separate secret.

Keep database/SMTP/Drive/bootstrap values only in the Render service environment or its current managed provider. Remove bootstrap values after initial account creation if they are still configured. Netlify should need no secrets for static hosting; its proxy target is a public backend origin. If a non-secret build variable is used for local development, it must not contain a credential or direct database URL. Verify names/contexts in the dashboards without copying values into Git, logs, or this report.

## I. Missing tests and quality gates

**Identified by source inventory (not executed):** no API contract tests, no systematic route/object-level authorization matrix, no cross-department access regression suite, no Netlify proxy/cookie/CSRF integration checks, no browser tests for authentication and responsive frontend parity, no automated PostgreSQL compatibility suite, no verified backup-restore drill evidence, and no complete current-schema SQLite/PostgreSQL migration verification. Existing three tests cover selected volunteer, semester, and QR workflows only; exact coverage should be checked before implementation.

Add API tests with isolated disposable databases, role/scope tests for every endpoint, session/CSRF/rate-limit tests, feature parity tests, upload authorization tests, migration dry-run/row-count reconciliation, and proxy browser checks before enabling each pilot route. Never point test configuration at production.

## J. Risks and dependencies

1. Production DB engine, persistence, backup, and Render setup remain unverified.
2. `init_db()` runs on import and performs writes/backfills; importing the app from a new runtime can change data.
3. The existing SQLite-to-PostgreSQL script is incomplete and has import-time side effects; it must not be used as-is.
4. Existing HTML routes use redirects and form responses; a clean JSON contract and JSON-specific auth errors are needed.
5. Netlify proxy cookie, CSRF, cache, and upstream behavior need a protected staging site and HTTPS.
6. QR check-in depends on camera permissions, HTTPS, browser support, and a third-party CDN.
7. Public roster/profile/export fields are sensitive; logs and API payloads must minimize personal data.
8. The current branch contains pre-existing uncommitted edits. Review and commit ownership before creating a PR; no changes from that pre-existing work were staged by this audit.

## K. Backup and recovery procedure

Before any future production-affecting release, an authorized operator should identify the live database provider and take a provider-native snapshot or verified database backup. For SQLite, stop or quiesce writes as required by the provider and copy the database plus any required journal/WAL files from the confirmed persistent disk. Keep the backup encrypted with restricted access and record time, source, size, and checksum without including records in the report. Restore it into an isolated non-production database and verify schema plus table row counts and representative workflows. Keep the old Render app and database untouched during the frontend pilot. Rollback consists of disabling the Netlify proxy/pilot route and returning users to the existing Render pages; no database rollback should be needed because the pilot should not migrate schema or data. Approve a separate recovery plan before any later schema change.

## L. Implementation sequence

1. Manually confirm Render service, DB engine, disk/provider, environment-variable names, deploy command, active commit, domain, backup schedule, and restore process (read-only).
2. Review this branch and existing uncommitted edits; preserve them and agree on a clean baseline/commit boundary.
3. Create a non-production Render environment/database from a verified backup or synthetic fixture; never use production credentials in previews.
4. Define JSON response/error contracts and extract only the shared backend functions needed for the pilot. Keep existing routes operational.
5. Add CSRF header handling, JSON-aware authorization responses, rate-limit policy, and focused API tests; review for existing page regressions.
6. Build React/Vite/TypeScript shell using the current brand tokens. Start with read-only volunteer/session or event-list pilot.
7. Configure a protected Netlify staging site and `/api/*` proxy to the staging backend; verify cookies, CSRF, authorization scopes, cache headers, and failure behavior.
8. Port feature groups in dependency order: volunteer read-only portal, profile, event registration, attendance/QR, eligibility/certificates, department/cohort admin, reports, Super Admin. Retain feature parity and role tests at every step.
9. Run accessibility, supported-device, privacy, security, and backup-restore checks in staging. Compare outputs with the existing Flask UI using synthetic/staging data.
10. Obtain explicit approval before production proxy changes. Roll out a small pilot, monitor only privacy-safe operational metrics, retain Render as rollback path, and expand gradually. Do not alter DB schema or production hosting/domain as part of the frontend pilot.

## M. Requires manual access or approval

- **Manual read-only check required:** Render service and database configuration, live database type and persistence, environment names, current deployed revision, backups, and recovery operation. No connected Render access was available in this workspace.
- **Approval required later:** any production DB schema/data update, credential change, production environment edit, service/domain or DNS change, production Netlify proxy/cutover, or deploying code that changes user-visible production behavior. None of these actions were performed.
- **No implementation approval requested now:** this report is an isolated documentation proposal. The migration branch was created as requested, and pre-existing edits remain unstaged and uncommitted.
