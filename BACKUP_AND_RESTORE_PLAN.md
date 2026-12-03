# YRC SYS backup, restore, and rollback plan

**Applies to a future approved change only.** This document does not create a backup, connect to Render, or restore a database. The live database engine and provider must first be confirmed using `RENDER_MANUAL_CHECKLIST.md`.

## 1. Safety rules

- Keep Render and its current production database as the source of truth throughout any frontend pilot.
- Do not place a production database URL or credentials in Netlify, Vite variables, source control, browser code, test logs, or report output.
- Create backups with the provider's consistent backup/snapshot mechanism. Never copy a live SQLite main file by itself while writes may be active.
- Do not restore over the production database to test a backup. Restore only to a newly created isolated non-production database/disk with a distinct name and access policy.
- No migration is ready until backup, restore, integrity comparison, and rollback have been rehearsed using a production-like copy.
- Preserve sensitive records under the institution's retention/access rules; encrypt backup artifacts at rest and in transit. Limit access to the named operators who need it.

## 2. Common backup manifest

For each approved backup, record only safe operational metadata: backup ID, source service/resource, engine, capture start/end time and timezone, source commit, application schema version/commit, snapshot/dump method and tool version, artifact format/size, checksum, encryption/key-custodian reference, retention expiry, operator, and isolated restore result. Do not put credentials, names, registration numbers, contact details, password hashes, session tokens, or database rows into the manifest.

After creation, calculate a cryptographic checksum of the artifact and verify the checksum after copying it to restricted storage. Store encryption keys separately from the backup. Retain at least the existing provider retention window and the approved pre-change recovery point; establish any longer retention with the data owner. Test restores on a schedule and after significant schema changes.

## 3. If production uses SQLite on a Render persistent disk

1. Confirm from Render that the SQLite file's actual resolved path is on the service's persistent disk. A relative `yrc.db` path is not proof of persistence.
2. Prefer a Render/provider volume snapshot if it captures a consistent filesystem state. Otherwise arrange a maintenance window and stop/quiesce application writes using an approved Render operation, then use SQLite's online backup API against the mounted source. Do not use ordinary `Copy-Item` of only `yrc.db` while the app is writing.
3. If a filesystem-level copy is used, capture the database and its associated `-wal`/`-shm` or rollback journal state consistently; do not manually remove sidecar files. Use SQLite's supported backup/checkpoint procedures under operator control.
4. Keep the original file and disk untouched. Encrypt the copy before transferring it to restricted backup storage, checksum it, and record the manifest.
5. Restore a copy to a separate isolated disk or directory with no app processes attached. Open the copy read-only for inspection. Run SQLite integrity and foreign-key checks on that restored copy. Do not point the existing production service at it.
6. Reconcile table names, row counts, primary-key inventories, indexes/constraints, sequence state (where applicable), and relationship checks with `DATABASE_INTEGRITY_TEST_PLAN.md`.

SQLite-specific risks: a non-persistent Render filesystem can lose the DB on service replacement; a hot file copy can omit committed or uncheckpointed WAL changes; SQLite's single-file engine has different concurrency/locking behavior from PostgreSQL. Resolve all three before migration planning.

## 4. If production uses PostgreSQL through `DATABASE_URL`

1. Identify the actual provider/resource and approved operator. Do not reveal the DSN. Confirm provider-native snapshot/PITR options and retention.
2. Before an approved future migration, create a provider snapshot/PITR recovery point. Also create a logical dump using a provider-supported `pg_dump` matching the server version, preferably custom format with schema and data. Include large objects if used. Save global roles/grants separately only if the provider supports it and the data owner approves; never include passwords/secrets in a shared manifest.
3. Use SSL and a least-privilege backup identity. Keep dump output and command histories from exposing `DATABASE_URL`; use a protected secret store or password-file mechanism supported by the provider rather than putting credentials directly in command text.
4. Encrypt the dump and checksum it. Save provider snapshot ID, dump version, server version, extensions, encoding/collation, schema ownership/grants requirements, and timestamp in the manifest.
5. Restore into a new isolated PostgreSQL database/project using a compatible server major version and required extensions. Do not restore into production. Recreate only required roles/grants with non-production credentials.
6. Run integrity comparisons in read-only mode against the restored target and the backup's source manifest. Validate sequences/identity generators are above the maximum preserved primary keys. Confirm blobs and all table counts.

For PostgreSQL provider recovery, PITR/snapshot restoration may create a replacement database endpoint. Do not switch `DATABASE_URL` until the new endpoint has passed isolated validation and an approved cutover plan exists.

## 5. Isolated restore acceptance gates

Do not call the backup recoverable until all are true:

- Artifact checksum and decryption succeed, and the provider reports a completed snapshot/dump.
- Restore completes to a separate non-production target without connecting to production.
- Database integrity and FK checks pass (or all source-existing orphan cases are identified and documented with exact aggregate counts).
- Every application table has the expected table name and row count; PK inventories match exactly, compared inside the verifier without printing IDs.
- All required indexes/unique/check/FK constraints and sequence state are present.
- Counts and relationships cover the critical areas: admins/roles; students/accounts; events/participants/attendance; QR sessions/devices/scans; departments/transfers; cohorts/mappings; registrations/history; semesters/rules/certificates/eligibility; convenor/leadership blobs; import batches/rows; audit logs.
- A designated operator verifies login and representative workflows using test accounts only in the isolated environment. Do not use real volunteer credentials for a restore test.
- Restore duration, required access, steps, operator, and blockers are recorded so the recovery time is known.

The verifier must not print record values, contact data, password hashes, session tokens, or connection strings. The plan and test details are in `DATABASE_INTEGRITY_TEST_PLAN.md`.

## 6. Future migration and recovery sequence

### Before a production cutover (separate approval required)

1. Confirm and record current production engine, service commit, schema, and operational backup details.
2. Take a final provider snapshot and logical/SQLite backup at the approved change window. Keep a tested earlier recovery point too.
3. Complete an isolated restore drill and compare all inventory/checks before changing any setting.
4. Prefer a frontend-only proxy cutover with the same Flask and database. This requires no database migration and gives the smallest data risk. Keep old Render routes live.
5. If a later database migration is explicitly approved, freeze writes or define a consistent replication/catch-up plan. Take a final backup immediately before migration; use a reviewed migration tool with a complete schema manifest, transaction/checkpoint plan, and reconciliation. The current `migrate_sqlite_to_postgres.py` is not suitable.

### If a future cutover fails

1. Pause rollout and stop directing new users to the new frontend. Do not delete the deployment or database.
2. Revert the approved Netlify proxy/route to the prior Render application path or point traffic back to the existing Render hostname. Keep the previous Render release available.
3. If the existing database was not modified, keep using it; do not restore an older copy over it.
4. If an approved migration changed or partially copied data, stop writes to both systems and preserve logs/artifacts. The incident lead chooses either a verified forward-fix or restore to a new isolated clone first. A production restore/repoint requires explicit approval and a separate operator-led recovery window because it can discard new writes.
5. Reconcile any writes accepted after the backup point before selecting a restore; never assume they can be recovered from a stale snapshot.
6. Verify login, accounts, events, attendance, QR state, applications, certificates, reports, scopes, and audit logs on the chosen recovery target, then reopen traffic in stages.
7. Document time to recovery, data gap, cause, and follow-up controls. Retain the failed target and backup until the data owner approves disposal.

## 7. Rollback boundaries

- **Frontend-only proxy failure, same backend/database unchanged:** rollback routing to existing Render pages; database restore is not required.
- **Backend release failure with unchanged schema/data:** redeploy/restore the prior Render code revision through the approved Render procedure; retain the database as-is.
- **Schema/data migration failure:** preserve both source and target, halt writes, and use only the approved restore/catch-up plan. A simple DNS switch cannot undo database writes.
- **Credential/session changes:** restoring a database snapshot may reinstate older tokens or lose later account changes; this requires security-owner review. Avoid credential rotation as part of migration.

## 8. Manual work and approvals

The owner must confirm the Render database and persistent storage configuration, identify backup retention/restore options, and name the person permitted to run a restore. Later approval is required before creating a production snapshot if it has cost/operational impact, opening an isolated staging restore, changing service settings, moving domains/proxy traffic, running any migration, or deploying. No such action has been taken here.
