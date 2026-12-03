# YRC SYS production readiness verification

**Status:** source and working-tree review only. No Render dashboard access, production database connection, migration, test execution, deployment, or live setting change was performed. This is not a production safety sign-off. It describes the working tree as inspected on 2026-12-03 on `migration/netlify-pilot`.

## 1. Working-tree provenance

The Git repository is `yrc-publish/` (remote `anujdm12/YRC`). The branch is `migration/netlify-pilot`; all changes below remain unstaged and uncommitted. At the start of this Phase 2 review, the following pre-existing work was already present:

| Status | File | Prior work indicated by source/diff |
|---|---|---|
| Modified | `README.md` | Documents the working-tree QR attendance feature and staging/device notes. |
| Modified | `app.py` | Adds HTTP security headers and the QR attendance schema/routes/session and scan behavior. This also contains other prior changes already in the checkout; review the complete diff before deciding what to commit. |
| Modified | `database.py` | Adds `attendance_sessions` to PostgreSQL generated-ID handling and adjusts PostgreSQL timestamp default conversion. |
| Modified | `templates/event_detail.html` | Adds an entry point to QR attendance. |
| Modified | `tests/test_volunteer_portal.py` | Adds a check for the three HTTP security headers. |
| Untracked | `static/qr-attendance.js` | QR scanner/device browser code. |
| Untracked | `templates/attendance_qr.html` | QR attendance UI. |
| Untracked | `tests/test_qr_attendance.py` | QR session/scan test (one multi-device/idempotency test was identified by name). |
| Untracked | `AUDIT_REPORT.md` | Prior repository audit document; it predates this migration-preparation work. |

**Created for the prior migration audit:** `NETLIFY_MIGRATION_PREPARATION.md` (untracked). **Created for this Phase 2 request:** this report plus `RENDER_MANUAL_CHECKLIST.md`, `BACKUP_AND_RESTORE_PLAN.md`, and `DATABASE_INTEGRITY_TEST_PLAN.md`. The new reports do not stage, alter, or replace prior files. Do not use `git add -A` without selecting files deliberately.

The current QR feature, security-header edits, and older uncommitted changes are not independently attributable to a commit from the current Git status. Their author and production status cannot be proven from this checkout. The existing `AUDIT_REPORT.md` says it was prepared earlier and discusses the initial security-header changes; it is treated as prior work, not this migration audit.

## 2. Findings that block production readiness approval

1. **Live data configuration is unknown.** Source supports SQLite through `DATABASE_PATH` (default `yrc.db`) or PostgreSQL through `DATABASE_URL`. This does not prove which one Render uses. Persistent disk, backups, and restores are unverified.
2. **Startup has database side effects.** `app.py` invokes `init_db()` at import. It creates/updates schema and also performs data updates/backfills and bootstrapping. Do not import the production app from a verifier, Netlify function, or migration utility.
3. **The current migration script is unsafe and incomplete.** See section 5 and `BACKUP_AND_RESTORE_PLAN.md`. It was not executed.
4. **Schema declarations do not enforce every logical relationship.** Some history/actor/import references are plain integer columns without foreign keys. Existing rows must be preserved, and any decision to add constraints requires a separately approved migration after orphan analysis.
5. **Existing QR changes are uncommitted and not deployment-verified.** Treat them as separate feature work; do not assume they are part of the deployed production baseline.
6. **Production security configuration is not verified.** Stable `SECRET_KEY`, `COOKIE_SECURE`, login protections behind proxying, Render TLS/header behavior, and backup access controls require a manual read-only dashboard review.

## 3. Database behavior verified from source

`database.py` selects PostgreSQL when `DATABASE_URL` is a non-empty value and uses psycopg; otherwise it opens SQLite at `DATABASE_PATH` or relative `yrc.db` and enables SQLite foreign keys. Request connections are stored on Flask `g` and closed at teardown. `app.py` runs `init_db()` immediately on import. SQLite default connections do not use the SQLite online backup API here, and no automatic backup/restore mechanism is declared in this repository.

The full declared application table inventory, keys, references, uniqueness rules, and indexes is in `DATABASE_INTEGRITY_TEST_PLAN.md`. It is based on source `SCHEMA` plus indexes and additive column/index updates performed by `init_db()`. The exact production schema can differ because older deployments may have older columns or untracked operational changes. Confirm production schema metadata in read-only mode before any production change.

## 4. Data that must be preserved

Preserve all tables, rows, primary-key values, uniqueness and check rules, foreign keys, indexes, sequences/identity state, blobs, application IDs, status fields, and timestamps. In particular, verify:

- Admins, role/department assignments, session-revocation tokens, and audit history.
- Students and student accounts, password hashes, account session tokens, status, registration numbers, department/cohort assignments, and verification state.
- Departments, transfers, exclusions, cohorts, prefix mappings, and cohort-department membership.
- Events, department assignments, participants, selection history, attendance, attendance credits and metadata.
- QR attendance sessions, device registrations, scan history, and their links to events, admins, participants, and students.
- Volunteer applications, registration settings/attempts, decisions/history, and links to the eventual student record.
- Semester rules, certificates, eligibility history, convenor/leadership records, and image blobs.
- Participation import batches and row/review history; do not drop incomplete or cancelled review state without an explicit product/data-retention decision.

Password hashes and session tokens should be copied byte-for-byte as data when restoring/migrating the same account system. Never include their values in logs, reports, test output, or frontend assets. Active sessions can only survive if the signing key, cookie scope/host, and database revocation tokens remain compatible; see section 7.

## 5. Existing SQLite-to-PostgreSQL script review

`migrate_sqlite_to_postgres.py` was inspected, not run. It is unsafe for this production data because:

- Importing `SCHEMA` from `app.py` imports the application, which calls `init_db()` and can connect to and mutate whichever `DATABASE_URL` is present.
- It checks only selected target tables and copies a hard-coded, older subset. It omits current tables for departments/assignments, cohorts, student accounts, event-department scopes, QR sessions/devices/scans, semesters/certificates/eligibility, convenors/leadership, volunteer applications/settings/history, and other newer data.
- Its hard-coded table tuple includes `credits`, which is not a table in the current source `SCHEMA`; depending on destination state, its emptiness check can fail before copying.
- It selects source rows into memory, does not perform a complete schema/constraint/index comparison, and does not verify all relationships or post-copy row counts against the source.
- It silently copies only intersecting columns, so schema drift may drop fields without a hard failure. It has no explicit backup artifact verification, isolated destination guard, operator confirmation boundary, privacy-safe detailed report, or proven restore/rollback workflow.
- It can create the schema before its own copy safeguards execute due to import-time initialization. A rollback of its data transaction would not undo all possible schema/initialization side effects.

A replacement requires: a side-effect-free schema module; explicit source backup file and isolated destination parameters; a verified inventory of all tables/columns/types/constraints/indexes; dependency-ordered or deferred-constraint loading; exact per-table counts and PK-set comparisons; all FK/orphan and unique/check validation; large-object/blob preservation; sequence advancement checks; before/after manifests that contain aggregate counts only; full transactional failure rollback on the isolated target; idempotent refusal if target is non-empty; and an independently rehearsed restore. It must never accept the production DSN as an input. The design in `DATABASE_INTEGRITY_TEST_PLAN.md` is a verifier, not a migration utility.

## 6. Production backup strategy

Follow `BACKUP_AND_RESTORE_PLAN.md`. For SQLite, take a consistent provider snapshot or SQLite online backup of the database from its confirmed persistent path; do not copy a live `.db` file alone if WAL/journal state may be active. For PostgreSQL, use provider snapshots and a logical dump. Encrypt, access-control, retain, checksum, restore in isolation, and reconcile all table counts, PK inventories, constraints, and key relationships before approval. Keep the current Render service and source database intact until an explicit, separately reviewed production cutover is approved.

## 7. Can Netlify + Flask preserve accounts and features?

**Yes, conditionally.** A static React/Vite frontend can call the existing Flask backend through a same-origin proxy while Flask remains authoritative for authentication, authorization, business rules, and database access. This preserves password hashes and student accounts if the same database and account records remain in place. Do not copy the database to Netlify or reimplement password verification in the browser.

**Existing passwords:** password hashes can remain unchanged when the same verifier/algorithm and database are retained. Verify that all account types (admin and volunteer) are included in backups and restore comparisons.

**Existing sessions:** do not promise that sessions survive a host change. Flask's default session is a signed client-side cookie plus DB token checks. If the user-facing hostname changes from the Render host to a Netlify host, browsers will not send the old host-only cookie to the new host. Users will need to sign in again. Keeping the same custom hostname and compatible cookie settings/`SECRET_KEY` can preserve some cookies, but session continuity must be tested in staging; DB revocation tokens must also remain the same. Do not weaken cookie security or broaden cookie `Domain` simply to preserve sessions.

**Existing features:** the architecture can preserve them only if the new UI has a feature-by-feature parity checklist and every API endpoint invokes the same backend rules and role/department scoping. Current pages are mostly HTML form routes, not a full JSON API, so React cannot call all current behaviors directly. File exports, import preview/confirmation, camera QR scanning, certificate decisions, audit history, and Super Admin vs Department Admin views need explicit API contracts and tests. Keep the Flask UI available as a rollback path while feature groups migrate.

## 8. Required tests and approvals

The test plan is specified in `DATABASE_INTEGRITY_TEST_PLAN.md`. Missing evidence includes current-schema PostgreSQL compatibility, complete table/PK/relationship restoration verification, concurrent SQLite backup validation, all-role access-isolation tests, CSRF/session behavior behind a same-origin proxy, complete feature parity, import/export round trips, backup restore drills, and QR/device behavior on supported phones. Existing test files cover only selected workflows; tests were not run for this report.

**This phase needs manual input:** read-only confirmation of Render service/database configuration and backup/restore options, as listed in `RENDER_MANUAL_CHECKLIST.md`. No production writes are part of the manual review.

**Later approval needed:** any code changes beyond documentation, starting a verifier against a supplied backup and isolated database, a staging restore, production environment/security changes, production DB migration, DNS/domain/proxy cutover, or deployment. The user explicitly said not to start frontend migration; none was started.
