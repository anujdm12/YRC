# YRC SYS database integrity verifier: design and test plan

This is a design specification, not an implemented tool. No database or backup was opened for this Phase 2 task. Any future verifier run requires a separate explicit approval and must use one explicitly supplied backup plus one isolated test database only.

## 1. Operating contract and safety guards

Suggested interface:

```text
yrc-db-verify --engine sqlite \
  --backup-file <restricted-backup-copy.sqlite> \
  --restored-file <isolated-restore.sqlite> \
  --report <aggregate-report.json>

yrc-db-verify --engine postgres \
  --backup-file <restricted-backup.dump> \
  --restored-dsn-env YRC_ISOLATED_RESTORE_DSN \
  --report <aggregate-report.json>
```

The CLI must reject missing/implicit inputs, default paths, live-app configuration, the app's normal `DATABASE_URL`/`DATABASE_PATH`, and any command that imports `app.py`, `init_db()`, or `migrate_sqlite_to_postgres.py`. It must never accept a generic production DSN. For PostgreSQL, accept an isolated restore DSN only from a protected environment/secret file and require a DB name with an explicit test/restore prefix, an operator-supplied `YRC_ISOLATED_RESTORE=1` guard, and a preflight proving the connection is not the production resource. Prefer a local network/isolation check and a least-privilege read-only DB role. If target isolation cannot be established, refuse to run.

Open both source backup and restored target read-only (SQLite `mode=ro`; PostgreSQL read-only transaction and transaction-level timeouts). The verifier performs only `SELECT`/catalog reads and integrity PRAGMAs. It must not create tables, run schema initialization, repair data, advance sequences, or write a restore. PostgreSQL restoration from the dump into the isolated target is a distinct, operator-controlled step before verification.

## 2. Privacy-safe output

Allowed output: engine, source/target labels supplied by the operator, table names, aggregate row counts, table/column/constraint/index names, mismatch counts, total orphan counts per relationship, and pass/fail status. Do not print or serialize row values, student/admin identities, registration numbers, contact data, DOBs, application text, image bytes, passwords, `password_hash`, session tokens, verification tokens, connection strings, or SQL parameter values.

Compare PK values internally as sets/streams. Do not print PK values or plain hashes of low-entropy identifiers. The report may show `backup PK count`, `restore PK count`, and `PK set equal: yes/no`; if an internal digest is needed, use a random process-only HMAC key, emit no digest, and discard the key after comparison. Avoid debug logging of SQL rows and exception contents that may include a DSN.

## 3. Comparison algorithm

1. Discover application tables from SQLite `sqlite_master` or PostgreSQL `information_schema` in the current schema; exclude engine/system tables. Compare exact table-name sets and report unexpected/missing names.
2. For every table on both sides, compare column names, declared type, nullability, default, and generated/identity behavior. Flag schema drift; never assume intersecting columns are sufficient.
3. Compare primary-key definitions, composite key order, and row counts. Stream each table's primary-key tuple from both sides in deterministic order and compare exact inventories in memory/temporary protected local storage. Do not print the key values.
4. Compare declared foreign keys, referenced columns, delete/update action, unique constraints/indexes, check constraints, and all application-defined indexes (including partial/expression indexes). Flag differences. For PostgreSQL, query catalog views; for SQLite use table/index/FK PRAGMAs.
5. Check database-native integrity: SQLite `PRAGMA integrity_check` and `PRAGMA foreign_key_check`; PostgreSQL check catalog validity and run generated orphan/duplicate queries in read-only transactions. A PostgreSQL `pg_dump` restore normally enforces constraints during restore; still check source/target counts and key relationships.
6. Run explicit logical relationship checks listed in section 5, including relationships for columns that lack declared FKs. Return aggregate orphan counts only.
7. Report each table's row count and PK set equality. Require exact equality for backup vs restored target unless a separately approved transformation manifest explicitly explains an intentional difference. This migration plan presently allows no such transformations.
8. Check sequences/identity generators: each sequence must be at least the max preserved key, without printing the max value; return pass/fail and counts only.
9. Exit nonzero on table/schema/count/PK/relationship/index/constraint/sequence mismatch, integrity failure, permission error, or unverified isolation. Never auto-correct a mismatch.

## 4. Current schema inventory

The table definitions below come from `SCHEMA` in `app.py`. `init_db()` additionally adds some columns/indexes and performs backfills. This is the source-declared schema, not proof of deployed schema. `id` is an integer primary key (converted to `BIGSERIAL` in the adapter for PostgreSQL) unless otherwise shown. Unless an action is stated, SQL FK delete behavior defaults to restrictive/no-action behavior for the engine.

| Table | Primary key | Foreign-key relationships | Unique / check rules |
|---|---|---|---|
| `admins` | `id` | — | `username` unique; username/password hash not null |
| `admin_roles` | `admin_id` | `admin_id → admins.id` cascade | One role row per admin by PK |
| `departments` | `id` | `leader_admin_id → admins.id` set null | `name`, `code` unique |
| `admin_department_assignments` | `id` | `admin_id → admins.id` cascade; `department_id → departments.id` cascade | `(admin_id, department_id)` unique |
| `cohorts` | `id` | — | `name` unique |
| `cohort_departments` | `(cohort_id, department_id)` | `cohort_id → cohorts.id` cascade; `department_id → departments.id` cascade | Composite PK |
| `cohort_prefix_mappings` | `prefix` | `cohort_id → cohorts.id` | Prefix PK |
| `students` | `id` | `department_id → departments.id`; `cohort_id → cohorts.id` (added if missing by `init_db`) | `register_no` unique; non-null `name`, `department`, `year` |
| `department_transfers` | `id` | `student_id → students.id`; nullable `from_department_id`, required `to_department_id → departments.id`; nullable `approved_by`, `performed_by → admins.id` | — |
| `student_accounts` | `id` | `student_id → students.id` cascade | `student_id` unique (one account per volunteer) |
| `events` | `id` | — | `semester`, `counts_for_eligibility` columns may be added by `init_db`; no unique event name/date rule |
| `event_departments` | `(event_id, department_id)` | `event_id → events.id` cascade; `department_id → departments.id`; nullable `assigned_by → admins.id` | Composite PK |
| `event_participants` | `id` | `event_id → events.id` cascade; `student_id → students.id`; `selected_by` is not declared as FK | `(event_id, student_id)` unique |
| `selection_history` | `id` | `event_id`, `student_id`, `decided_by` are plain integer references in meaning only; no FKs declared | — |
| `attendance` | `id` | Composite `(event_id, student_id) → event_participants(event_id, student_id)` cascade; `marked_by` is plain integer | `(event_id, student_id)` unique |
| `attendance_sessions` | `id` | `event_id → events.id` cascade; nullable `started_by`, `ended_by → admins.id` | `(id,event_id)` unique; status check: `active` or `closed`; one active session per event via partial unique index |
| `attendance_session_devices` | `(session_id, device_key)` | `session_id → attendance_sessions.id` cascade; `admin_id → admins.id` | Composite PK |
| `qr_attendance_scans` | `(session_id, student_id)` | `(session_id,event_id) → attendance_sessions(id,event_id)` cascade; `(event_id,student_id) → event_participants(event_id,student_id)` cascade; nullable `scanned_by → admins.id` | Composite PK |
| `login_attempts` | `id` | — | — |
| `admin_audit_logs` | `id` | `admin_id` is nullable but has no declared FK | — |
| `participation_import_batches` | `id` (text) | `admin_id` has no declared FK | — |
| `participation_import_rows` | `id` | `batch_id → participation_import_batches.id` cascade; nullable `student_id` has no declared FK | `(batch_id, source_row, event_name)` unique |
| `semesters` | `id` | — | — |
| `semester_rules` | `id` | `semester_id → semesters.id` cascade | `(semester_id, rule_type)` unique |
| `semester_certificates` | `id` | `semester_id → semesters.id`; `student_id → students.id`; nullable `verified_by` has no declared FK | `(semester_id, student_id, certificate_type)` unique |
| `semester_eligibility_history` | `id` | `semester_id → semesters.id`; `student_id → students.id` | `(semester_id, student_id)` unique |
| `student_convenors` | `id` | nullable `department_id → departments.id` | Image bytes in `photo_data`; no unique rule |
| `department_leadership_appointments` | `id` | `department_id → departments.id`; nullable `appointed_by → admins.id` | `leadership_role` check (`department_leader`, `department_secretary`); status check (`active`, `retired`) |
| `department_student_leaders` | `id` | `department_id → departments.id`; `student_id → students.id`; nullable `appointed_by → admins.id` | `(department_id, student_id)` unique |
| `department_membership_exclusions` | `(student_id, department_id)` | `student_id → students.id`; `department_id → departments.id` | Composite PK |
| `volunteer_applications` | `id` | `department_id → departments.id`; `semester_id → semesters.id`; nullable `student_id → students.id` | Partial unique indexes for case-insensitive register/email among non-rejected applications; partial unique mobile among non-rejected applications |
| `volunteer_application_history` | `id` | `application_id → volunteer_applications.id` cascade; nullable `actor_admin_id → admins.id` | — |
| `volunteer_registration_settings` | `id` | — | `CHECK(id=1)` singleton rule |
| `volunteer_registration_attempts` | `id` | — | — |

**Index inventory:** source `SCHEMA` declares `idx_students_register_normalized` on `LOWER(TRIM(register_no))`; `idx_attendance_sessions_one_active` unique/partial on `attendance_sessions(event_id)` where status is active; `idx_qr_scans_recent` on `(session_id, scanned_at)`; `idx_attendance_devices_seen` on `(session_id,last_seen)`; partial unique indexes `idx_volunteer_applications_register` on `LOWER(register_no)` and `idx_volunteer_applications_email` on `LOWER(email)` where status is not rejected; `idx_volunteer_registration_attempts_time` on `(client_key, attempted_at)`. `init_db()` adds `idx_students_department_id` and `idx_students_cohort_id`. Older production indexes must be read from metadata; do not assume this list is exhaustive for a live database.

**Integrity gaps to compare rather than silently “fix”:** missing FKs for `selection_history` IDs; `event_participants.selected_by`; `attendance.marked_by`; `admin_audit_logs.admin_id`; `participation_import_batches.admin_id`; `participation_import_rows.student_id`; `semester_certificates.verified_by`; and any other IDs noted above. The verifier should report these as logical relationships and orphan counts, not add constraints. Some tables (for example event selection history) may intentionally preserve history after parent deletion.

## 5. Required relationship checks

For every declared FK, compare its definition and run the engine's integrity checks. In addition, check these logical links even though source lacks a declared FK:

- `admin_roles.admin_id → admins.id`; assignments' admin/department pair; department leader and actor IDs.
- Student account `student_id → students.id`; student department/cohort references; transfer from/to departments and actors.
- Event departments, participants' event/student/selector, selection history event/student/decider, and attendance event/student/marker.
- QR session event/admin, device session/admin, QR scan session/event/student/admin, and scan-to-participant match.
- Import row batch/student and import batch administrator.
- Certificate/eligibility semester/student and verifier; volunteer application department/semester/student and history actor.
- Leadership/convenor department/student/admin references; membership exclusions and cohort department links.

Report only aggregate orphan counts by named relationship. Never display the orphan row or referenced IDs. A nonzero source orphan count is a finding requiring review; preserve source data and compare source vs restored counts exactly. Do not delete or repair an orphan.

## 6. Coverage and acceptance matrix

| Data area | Required tables / assertions |
|---|---|
| Student accounts | `students`, `student_accounts`; row counts, PK sets, one account per student, valid student links, registration-number uniqueness. Do not expose names, registration numbers, email, phone, hashes, or tokens. |
| Events and attendance | `events`, `event_departments`, `event_participants`, `selection_history`, `attendance`; exact counts/PKs, event/student links, composite uniqueness, attendance only for participants. |
| QR | `attendance_sessions`, `attendance_session_devices`, `qr_attendance_scans`; counts/PKs, valid event/session/admin/participant links, active-session uniqueness and allowed status check. |
| Registration | `volunteer_applications`, `volunteer_application_history`, `volunteer_registration_settings`, `volunteer_registration_attempts`; counts/PKs, department/semester/student/history links, partial uniqueness, singleton setting rule. |
| Certificates/eligibility | `semesters`, `semester_rules`, `semester_certificates`, `semester_eligibility_history`; counts/PKs, student/semester refs, uniqueness, rule constraints. |
| Departments/cohorts | `departments`, `department_transfers`, `admin_department_assignments`, `cohorts`, `cohort_departments`, `cohort_prefix_mappings`, `department_membership_exclusions`; counts/PKs, all declared and logical links, unique names/codes/mappings. |
| Admin records | `admins`, `admin_roles`, `admin_department_assignments`, `admin_audit_logs`, `login_attempts`; exact counts/PKs, roles and assignments, history retained. Never print username, password hash, session token, old/new audit values. |
| Leadership and imports | `student_convenors`, `department_leadership_appointments`, `department_student_leaders`, import batches/rows; counts/PKs, links, image blob length totals only if approved (no bytes), all review rows retained. |

Pass requires exact application table set, schema/constraint/index equivalence, exact row counts and PK sets in every table, no new integrity violations, sequence state safe for future inserts, and a clean engine integrity check. Differences fail closed. The report must not make records available for manual inspection.

## 7. Test cases before any future execution

- Refuse no backup, ambiguous path, default `yrc.db`, path outside approved backup location, live Render/production DSN, wrong DB name, missing isolation marker, or source/target resolving to same database/file.
- Refuse writeable SQLite mode; prove both handles are read-only and `init_db()` was not imported/called.
- Detect missing/extra table, column, index, FK, unique constraint, or check constraint.
- Detect changed row count, missing/extra PK in simple and composite keys, and mismatched sequence state without revealing identifiers.
- Detect each FK/logical orphan class and return only aggregate counts.
- Detect QR session uniqueness/status errors; student account duplication/orphan; duplicate non-rejected registration identifiers; certificate/semester/student orphan; event/attendance mismatch; missing department/cohort refs.
- Confirm blob rows exist and aggregate byte counts match, without exporting image bytes.
- Inject synthetic names/contact text and sentinel password hashes/tokens into a disposable fixture; assert no sentinel or row values appear in stdout/stderr/JSON/logs.
- Force read permission failures, timeouts, malformed dumps, unsupported schema version, and exceptions containing DSNs; assert fail closed and redact exception details.
- Verify repeat runs are read-only and produce the same pass/fail aggregate report for unchanged inputs.
- Restore disposable SQLite and PostgreSQL fixtures with full schema and all relationships; include zero-row tables, composite keys, partial indexes, deleted-parent history, and image blobs.

Do not run these tests against production. Use disposable databases populated only with synthetic records. A source backup verification against real volunteer data requires separate approval, restricted machine access, and privacy-reviewed output handling.
