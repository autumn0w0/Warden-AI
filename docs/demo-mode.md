# Presentation demo mode

## Overview

The login and registration pages are presentation screens only. Submitting either
form navigates to the dashboard; the entered name, email, and password are neither
sent to the server nor stored. The app does not authenticate users or create
accounts.

All visitors share the same workspace. API handlers use one server-created
`demo@wardenai.local` Prisma user for settings and new system records, while
existing systems, assessments, reports, and artifacts remain visible and
accessible in the workspace regardless of their former owner. The database schema
and historical authentication migrations are retained to avoid deleting existing
data, but no Auth.js provider, callback route, session guard, or OAuth credentials
are used by the application.

## Safety limitations

**This is demo-only, not an access-control boundary.** The application API is
unauthenticated and anyone who can reach the deployment can read or mutate shared
workspace data, including uploaded artifacts and assessment results. Do not expose
it to the public internet, use it for production, or submit personal, confidential,
or otherwise sensitive data. Use a private, trusted local network for presentations.
The app's security scanning consent flow requires explicit `authorized: true`
confirmation, while `authorizedBy` is derived server-side from the shared
`demo@wardenai.local` workspace identity (any client-supplied `authorizedBy` is
ignored). Because the workspace is shared and unauthenticated, this consent record
does not authenticate an individual person.

The shared workspace is not tenant-isolated. Do not rely on the descriptive
`owner` field for access control. Settings are shared as well.

## Local setup

1. Follow the repository's [Quick Start](../README.md#quick-start).
2. Copy `.env.example` to `.env` and `web/.env`; configure PostgreSQL and the ML
   service as needed. No OAuth provider or auth secret is required.
3. Visit `/login` or `/register` and submit the presentation form to open the
   dashboard. The forms accept browser-required name/email/password input but
   discard it on submit.

## Data compatibility

The existing Prisma `User`, `Account`, and `Session` models and migration history
are intentionally retained. The demo user is created or reused through Prisma
upsert. Existing application records are not deleted or reassigned by this change.
Database migrations should be applied using the normal project migration process;
do not reset a database containing data. If `prisma migrate deploy` reports
`P3005` for a non-empty database without migration history, stop and establish a
verified baseline before applying changes. Do not mark migrations as applied
without confirming the database schema already matches them. The demo mode does
not automatically synchronize or repair a database schema.
