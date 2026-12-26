# BISHORA Clinic API

A small, provider-light API foundation for the Clinic Agent. This service is separate from the existing static marketing website.

## Current scope

- Health check endpoint.
- Public clinic profile lookup by clinic slug.
- Public doctor and service listing.
- Slot availability lookup.
- Appointment booking with database-enforced slot reservation.
- Fictional demo seed data only.

This is an API foundation, not a connected AI agent yet. It does not send WhatsApp messages, emails, reminders or medical advice.

## Runtime

Cloudflare Workers + D1 (SQLite). The Worker uses the native Workers runtime and D1 binding. No paid AI provider is required for this phase.

## Local setup

1. Install Node.js 20.19+ and npm.
2. From this directory run `npm install`.
3. Run `npx wrangler d1 create bishora-clinic-db` and copy the returned database_id into `wrangler.toml`.
4. Run `npx wrangler d1 migrations apply bishora-clinic-db --local`.
5. Run `npm run dev`.

For a remote database, apply migrations with `--remote` only after reviewing the target account/database.

## Routes

- `GET /health`
- `GET /api/public/clinics/:slug`
- `GET /api/public/clinics/:slug/doctors`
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

## Booking safety

A database trigger rejects booking a slot that is not open, belongs to another tenant, or does not match the selected doctor/service. Another trigger marks the slot booked after a successful appointment insert. D1 transactions serialize writes; the trigger is the final conflict guard.

The API stores phone numbers as contact data and returns only the minimum appointment response. Production deployment must add authentication for clinic staff, rate limiting, consent and privacy notices, retention controls, audit logs, and verified messaging integrations.

## Demo data

Apply migrations locally, then run `npm run seed:local`. The seed is a fictional clinic with fictional staff and slots. Never put real patient information in demo fixtures.
