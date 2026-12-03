# Render dashboard: read-only production readiness checklist

Use this checklist in the Render dashboard without changing settings. Do not paste secret values into chat, documents, screenshots, terminal output, or tickets. Record setting names, masked/boolean status, and safe metadata only. If an item is unclear, mark it **unknown** and ask the service owner rather than changing it.

## 1. Identify the deployed service

- [ ] Confirm the Render team/workspace and exact service name.
- [ ] Record service type (Web Service, Private Service, Background Worker, etc.) and service ID only if safe for internal notes.
- [ ] Confirm Git repository and deployed branch.
- [ ] Record currently deployed commit SHA and deployment timestamp/status.
- [ ] Record build command, start command, runtime/build image, and health-check path.
- [ ] Check whether auto-deploy is enabled and which branches/events trigger it. Do not toggle it.
- [ ] Review recent deploy history and note any failed deploys or rollbacks.
- [ ] Record public service hostname and custom domains; do not change DNS or domains.
- [ ] Check whether the running revision matches the intended production source. The local QR changes are uncommitted; do not assume they are deployed.

## 2. Determine the live database without revealing credentials

- [ ] In the service environment screen, record whether the variable **name** `DATABASE_URL` exists and its scope (service/group/context). Do not reveal, copy, or screenshot its value.
- [ ] If `DATABASE_URL` is absent, check whether `DATABASE_PATH` is set. Record only the variable name and whether its path is configured to be inside a persistent disk mount. Do not expose the full path if it reveals infrastructure details.
- [ ] Check if the service has any linked/attached database resource. Record provider, engine, resource name, region, and plan/tier where visible; do not open or copy credentials.
- [ ] If the dashboard does not prove which engine is in use, mark **production engine not determined**. Do not test a credential by connecting from a local shell.
- [ ] Confirm `SECRET_KEY` exists as a configured variable (yes/no only), and `COOKIE_SECURE` is `1` for HTTPS production (yes/no only). Do not read or rotate the secret value.
- [ ] Record whether either `INITIAL_ADMIN_USERNAME` or `INITIAL_ADMIN_PASSWORD` remains configured. Do not reveal values. If present, do not remove them during this read-only review; flag for an approved operations change.
- [ ] Record names (not values) of optional SMTP and Google Drive-related variables. Confirm whether the related integration is intended to be active.

## 3. SQLite persistent disk checks (only if SQLite is confirmed)

- [ ] Confirm an attached persistent disk exists and is mounted to the service.
- [ ] Record disk mount path, size, current utilization, region, and any disk backup/snapshot feature shown.
- [ ] Confirm `DATABASE_PATH` points inside that mount, or confirm the app's default `yrc.db` resolves inside it. If not clear, mark **persistence unverified**; do not inspect records.
- [ ] Check deploy/restart history for signs of data loss or disk replacement; do not restart the service.
- [ ] Find the last successful disk snapshot/backup and its timestamp, retention, and restore options. Do not create/delete a snapshot during the review.

## 4. PostgreSQL checks (only if PostgreSQL is confirmed)

- [ ] Record provider/Render database resource, database name if permitted, region, plan, status, and attached service(s).
- [ ] Check backup/PITR availability, latest successful backup timestamp, retention window, and documented restore workflow.
- [ ] Check whether provider snapshots are managed by Render or the linked external provider; identify the owner/operator who can perform a restore.
- [ ] Review connection-pooler/SSL configuration by labels/status only. Do not copy the DSN or expose usernames/passwords/host credentials.
- [ ] Confirm a restore can target a separate database/project. Do not run a restore or query production.

## 5. Security and runtime observations

- [ ] Confirm HTTPS is active for the production hostname and note any proxy/CDN in front of Render.
- [ ] Record whether the service has response-header rules for HSTS, CSP, frame protection, and cache control. Do not weaken or change headers.
- [ ] Check whether logs may contain request bodies, credentials, contact information, QR values, or database URLs. Do not download/share logs; note a risk if logging rules are unclear.
- [ ] Confirm staff roles who can view environment variables, disks, backups, and logs. Do not invite users or alter access.
- [ ] Check whether backup artifacts are encrypted, access-restricted, and have a retention/deletion policy.

## 6. Report back safely

Return only these facts:

```text
Render service type/name:
Deployed branch and commit:
Start command (no secrets):
Database engine: SQLite / PostgreSQL / unknown
SQLite disk attached and DATABASE_PATH on disk: yes / no / unknown
Database/provider resource and region:
Latest backup timestamp and retention:
Separate restore target available: yes / no / unknown
HTTPS and custom hostname in use: yes / no / unknown
SECRET_KEY configured: yes / no (value not included)
COOKIE_SECURE enabled: yes / no / unknown
Open questions / dashboard items not visible:
```

Never send `.env` files, full environment-variable screenshots, connection strings, passwords, student rows, database dumps, or backup files. This checklist is read-only; any change found necessary should be raised for separate approval.
