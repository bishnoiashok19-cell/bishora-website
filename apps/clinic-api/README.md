# BISHORA Clinic API

A provider-light API foundation for the Clinic Agent. This service is separate from the existing static marketing website.

## Current scope

- Health check endpoint.
- Public clinic profile, active doctor and service listings.
- Open, future slot lookup.
- Appointment booking with database-enforced slot reservation and idempotency.
- Phase 6 clinic operations schema foundation: clinic profile, clinic staff roles, recurring doctor schedule rules, schedule exceptions, appointment status/reschedule history, patient record references, notification outbox and clinic audit events.
- Fictional demo seed data only.

The Phase 6 schema is a data-model foundation only. It does not yet expose authenticated clinic-management APIs, dashboards, notification delivery or a connected AI appointment assistant. Do not treat the new tables as permission enforcement until server-side authentication and authorization routes are implemented.

## Runtime

Cloudflare Workers + D1 (SQLite). The Worker uses the native Workers runtime and D1 binding. No paid AI provider or API key is required for the current API foundation.

Local tooling requires Node.js 22.19 or newer and npm.

## Local setup

1. From this directory run `npm install`.
2. Run `npm run typecheck`.
3. Run `npm test`.
4. For local Worker development, run `npx wrangler d1 create bishora-clinic-db` and copy the returned `database_id` into `wrangler.toml`, then run `npm run migrate:local` and `npm run seed:local`.
5. Run `npm run dev`.

`wrangler.toml` currently contains a placeholder `database_id`. Tests do not need a Cloudflare account, remote database or API key.

For a remote database, apply migrations with `--remote` only after reviewing the target account/database. Do not run remote migrations or deploy as part of local testing.

## Routes

- `GET /health`
- `GET /api/public/clinics/:slug`
- `GET /api/public/clinics/:slug/doctors`
- `GET /api/public/clinics/:slug/services`
- `GET /api/public/clinics/:slug/slots?doctorId=...&serviceId=...`
- `POST /api/public/clinics/:slug/appointments`

## Database migrations

- `0001_initial.sql`: tenant, doctors, services, slots, patients and appointments.
- `0002_harden_booking_guards.sql`: tenant-scoped slot uniqueness and active-slot booking guard.
- `0003_clinic_operations.sql`: clinic profile/staff, recurring schedules, schedule exceptions, appointment status and reschedule history, patient-record object references, notification outbox and clinic audit events.

Migration 0003 adds schema only. The API does not yet expose management endpoints for these tables. The `clinic_staff.identity_subject` value must be populated only from a verified identity provider subject; never accept it as a trusted identity from a client request.

## Booking body

```json
{
  "slotId": "slot_demo_1",
  "serviceId": "service_demo_1",
  "doctorId": "doctor_demo_1",
  "patient": {
    "name": "Demo Patient",
    "phone": "+910000000000"
  },
  "idempotencyKey": "unique-client-generated-key"
}
```

Only fictional demo data should be used in examples, tests and local fixtures.

## Security and clinical safety

- Existing public routes are not authenticated. CORS is not an authentication control.
- New staff, patient-record, notification and audit tables do not by themselves provide access control. Protected routes must validate Firebase identity server-side and check active clinic membership and role on every request.
- Do not return patient details to public endpoints. Patient records should be stored as private object references; clinical file contents must not be placed in logs or public responses.
- Notification outbox records are inert until a separately approved delivery worker/provider is configured. No real messages are sent by this migration.
- The assistant must not diagnose, prescribe or replace clinical judgement. Uncertain or urgent requests must be handed to qualified clinic staff or appropriate urgent care.
- No real patient data, live integrations, remote migrations or production deployments are part of this work.

## Verification state

Phase 6 work is in progress. Per the owner's instruction, tests, typechecks, builds and migrations are deferred to one consolidated verification stage after implementation phases are complete.
