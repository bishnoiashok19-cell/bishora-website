# BISHORA Clinic API

A small, provider-light API foundation for the Clinic Agent. This service is separate from the existing static marketing website.

## Current scope

- Health check endpoint.
- Public clinic profile lookup by clinic slug.
- Public active doctor and service listings.
- Open, future slot availability lookup.
- Appointment booking with database-enforced slot reservation and idempotency.
- Fictional demo seed data only.
- Automated integration tests and local D1 migration/seed verification.

This is an API foundation, not a connected AI agent yet. It does not send WhatsApp messages, emails, reminders or medical advice.

## Runtime

Cloudflare Workers + D1 (SQLite). The Worker uses the native Workers runtime and D1 binding. No paid AI provider or API key is required for this phase.

Local tooling requires Node.js 22.19 or newer and npm.

## Local setup

1. From this directory run `npm install`.
2. Run `npm run typecheck`.
3. Run `npm test`.
4. For local Worker development, run `npx wrangler d1 create bishora-clinic-db` and copy the returned `database_id` into `wrangler.toml`, then run `npm run migrate:local` and `npm run seed:local`.
5. Run `npm run dev`.

`wrangler.toml` currently contains a placeholder `database_id`. Tests do not need a Cloudflare account, remote database or API key.

For a remote database, apply migrations with `--remote` only after reviewing the target account/database. Do not run remote migrations or deploy as part of local testing.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Worker locally with Wrangler. |
| `npm run typecheck` | Run strict TypeScript checks with `tsc --noEmit`. |
| `npm test` | Run the Vitest integration suite once. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run check` | Run TypeScript checks followed by the test suite. |
| `npm run migrate:local` | Apply SQL migrations to the local D1 database. |
| `npm run seed:local` | Insert the fictional demo seed into the local D1 database. |
| `npm run migrate:remote` | Apply migrations to the configured remote D1 database. Requires an explicit reviewed target; not used by tests. |

The test suite uses Vitest plus Miniflare's local D1 implementation. It applies both SQL migrations and the demo seed in memory, then exercises the Worker with real SQLite/D1 constraints. It does not contact Cloudflare or the network.

## Routes

- `GET /health`
- `GET /api/public/clinics/:slug`
- `GET /api/public/clinics/:slug/doctors`
- `GET /api/public/clinics/:slug/services`
- `GET /api/public/clinics/:slug/slots?doctorId=...&serviceId=...`
- `POST /api/public/clinics/:slug/appointments`

Booking body:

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

## Validation and errors

- JSON error responses use `{ "error": { "code": "...", "message": "..." } }` and include `cache-control: no-store`.
- Malformed JSON is rejected with `400 INVALID_JSON`; non-object JSON and missing/invalid booking fields are rejected with `400 VALIDATION_ERROR` or `400 INVALID_IDENTIFIERS`.
- Phone numbers allow digits, spaces, `()`, `-` and an optional leading `+`, with 7-15 digits. Invalid numbers return `400 INVALID_PHONE`.
- Missing or malformed `doctorId`/`serviceId` query values return `400 INVALID_QUERY`.
- Unknown routes return `404 NOT_FOUND`; unknown or suspended clinics return `404 CLINIC_NOT_FOUND`.
- Unsupported methods return `405 METHOD_NOT_ALLOWED`.
- Unavailable, blocked, expired or already-booked slots return `409 SLOT_UNAVAILABLE`.
- Unexpected database failures return a generic `500 INTERNAL_ERROR`, and booking write failures return `500 BOOKING_FAILED`, without exposing database details.
- Repeating the same `idempotencyKey` for a clinic returns the existing appointment with `repeated: true` instead of creating another booking.

CORS allows only `https://bishora.com`, `https://www.bishora.com` and `http://localhost:5173`. The `access-control-allow-origin` header is omitted for other origins.

## Booking safety

- `migrations/0001_initial.sql` defines tenant-scoped tables, foreign keys, unique constraints and triggers.
- `migrations/0002_harden_booking_guards.sql` adds the missing unique key needed by the appointments-to-slots foreign key and a partial unique index that allows at most one non-cancelled appointment per tenant/slot.
- The booking trigger rejects slots that are not open, expired, belong to another tenant, do not match the selected doctor/service, or use inactive doctor/service records.
- The API inserts the patient and appointment in one D1 batch and relies on D1's serialized write behavior plus the database trigger as the final conflict guard. Tests run eight simultaneous booking requests against one slot and verify that only one succeeds.
- A trigger marks a slot booked after a successful appointment insert, and a cancellation trigger releases the slot. The unique active-slot index still prevents two non-cancelled appointments for the same slot.
- Idempotency is scoped per tenant with a unique `(tenant_id, idempotency_key)` constraint; concurrent duplicate requests return the same appointment.

## Local D1 verification

After applying migrations and the seed locally, inspect the local database with:

```powershell
npx wrangler d1 execute bishora-clinic-db --local --json --command "SELECT (SELECT COUNT(*) FROM tenants) AS tenants, (SELECT COUNT(*) FROM doctors) AS doctors, (SELECT COUNT(*) FROM services) AS services, (SELECT COUNT(*) FROM appointment_slots) AS slots;"
```

The expected seeded counts are 1 tenant, 1 doctor, 1 service and 3 open slots. The seed uses `INSERT OR IGNORE`, so rerunning it does not duplicate rows.

## Demo data

Apply migrations locally, then run `npm run seed:local`. The seed is a fictional clinic with fictional staff and slots. Never put real patient information in demo fixtures.

## Known limitations

This is a development foundation, not a production-ready or production-secure clinic platform.

- No authentication or authorization exists for clinic staff, doctors, patients or administrators. All current routes are public.
- No rate limiting, abuse protection, CAPTCHA, WAF rules or booking throttling is implemented.
- Patient names and phone numbers are stored as plain text in D1. There is no field-level encryption, consent capture, privacy notice workflow, retention policy, deletion endpoint or audit log.
- The API avoids returning patient name/phone in booking responses, but request logging and production observability controls are not implemented.
- CORS is an allowlist only; it is not an authentication or authorization control. Allowed origins are hardcoded.
- Slots must be created ahead of time in the database. There are no availability rules, schedule generation jobs, doctor leave exceptions, overlap recalculation or timezone conversion logic beyond storing the clinic timezone.
- There are no reschedule or cancellation HTTP endpoints; cancellation release behavior is enforced only at the database trigger level.
- Statuses such as `completed` and `no_show` exist in the schema but have no management workflow. The API always creates `web`-source appointments.
- No WhatsApp, SMS, email, calendar invitation, reminder or AI agent integration is implemented yet.
- The demo seed uses fixed 2027-01-04 appointment times. Those slots will eventually be in the past and stop appearing as available; use a fresh local reset or update the fictional seed when needed.
- Automated tests run against Miniflare's local D1 implementation, not a deployed Cloudflare D1 database. Production concurrency, backup, observability and security behavior have not been verified remotely.
- Local test fixtures and the demo seed are fictional only. No real patient data has been used.
