# Clinic AI Agent — MVP Specification

## Roles and permissions

| Role | Allowed access |
|---|---|
| Platform admin | Tenant lifecycle, platform health, plan and support metadata |
| Clinic owner/admin | Clinic profile, staff, services, schedules, appointments, settings and reports |
| Doctor | Own schedule and assigned appointments; permitted patient details |
| Receptionist | Patient enquiries and appointment operations |
| Patient | Own booking flow and own booking confirmation only |

All authorization is enforced server-side. Tenant identity is derived from the authenticated session, never accepted as authority from request payloads.

## Core entities

- Tenant: clinic account, timezone, locale, status and plan.
- User: identity and platform-level account.
- Membership: tenant + user + role.
- Doctor: clinic-specific professional profile and active status.
- Service: name, duration, fee and booking visibility.
- AvailabilityRule: doctor, weekday, local start/end time, slot duration and effective dates.
- AvailabilityException: leave, holiday or one-off schedule override.
- Patient: tenant-scoped contact details and minimal profile.
- Appointment: tenant, patient, doctor, service, start/end, status and source.
- Conversation: tenant, channel, participant reference and state.
- Message: conversation, direction, content metadata and delivery status.
- Reminder: appointment, scheduled time, channel, state and idempotency key.
- AuditEvent: actor, tenant, action, entity reference and timestamp.
- IntegrationConnection: tenant, provider, encrypted secret reference and status.

## Appointment invariants

1. Store timestamps in UTC; retain the clinic IANA timezone for display and schedule calculations.
2. A booking must fit the doctor's availability and service duration.
3. Reject overlapping active appointments for the same doctor.
4. Enforce conflict prevention in the database transaction, not only in the UI.
5. Rescheduling is atomic: reserve the new slot before releasing the old one.
6. Cancelled appointments do not block availability.
7. Booking creation and reminder scheduling must be idempotent.
8. The agent must summarize the selected doctor, service, date and time and receive patient confirmation before committing.

## Agent tool contract

Initial allow-listed tools:
- `clinic.get_public_info`
- `clinic.list_services`
- `clinic.list_doctors`
- `clinic.get_available_slots`
- `clinic.create_booking_request`
- `clinic.confirm_booking`
- `clinic.reschedule_booking`
- `clinic.cancel_booking`
- `clinic.request_human_handoff`

Every tool validates tenant scope, caller role, input schema and business rules. The model may propose tool calls; the server authorizes and executes them.

## Demo requirements

- Use fictional clinic, doctors, patients and appointments.
- Label the experience as a demo.
- Do not ask for real medical history or identity documents.
- Do not send WhatsApp, email or calendar invitations.
- Reset demo state regularly and rate-limit requests.
- Show a human handoff path for questions outside the demo scope.

## Acceptance tests

- Two tenants cannot read or mutate each other's records.
- Two simultaneous requests cannot book the same doctor's overlapping slot.
- Invalid or out-of-hours slots are rejected.
- Reschedule failure leaves the original booking intact.
- Duplicate webhook or retry does not create duplicate booking/reminder.
- Patient-facing assistant does not diagnose or prescribe.
- Uncertain or sensitive cases are escalated.
- Every consequential change creates an audit event.
