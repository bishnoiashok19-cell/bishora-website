# Phase 6 — Clinic AI Agent Progress

Status: IN PROGRESS — clinic onboarding, authenticated staff operations API and first role-aware workspace UI are implemented in source; integration verification and major workflow modules remain.

## Canonical Phase 6 checklist (preserved from the owner's roadmap image)

1. Clinic onboarding
2. Clinic Admin Dashboard
3. Doctor Dashboard
4. Receptionist Dashboard
5. Patient appointment booking
6. Doctor availability और schedules
7. Services और fees management
8. Appointment cancellation/rescheduling
9. Patient records और access permissions
10. Appointment notifications
11. Clinic knowledge base
12. AI appointment assistant

## Initial code audit (branch: feat/bishora-agent-app)

The audit is based on the current branch source files. “Existing foundation” does not mean the checklist item is complete or production-ready.

| # | Checklist item | Current implementation | Status |
|---|---|---|---|
| 1 | Clinic onboarding | Firebase-verified clinic tenant/profile/first-admin onboarding; clinic starts with online booking disabled. | Implemented in source; verification pending |
| 2 | Clinic Admin Dashboard | First role-aware Clinic Workspace at `/clinic-workspace`; profile, doctor/service/schedule views and admin actions. | Partial; not polished/verified |
| 3 | Doctor Dashboard | Same workspace provides doctor-scoped schedule and appointment views; doctor identity must be linked by admin invitation. | Partial; no separate dashboard polish |
| 4 | Receptionist Dashboard | Same workspace provides appointment list and cancellation actions; access requires invitation. | Partial; no separate dashboard polish |
| 5 | Patient appointment booking | Public lookup/create API and slot guard already exist; booking is now rejected when clinic disables online booking. | Partial; still depends on pre-generated slots |
| 6 | Doctor availability और schedules | Authenticated recurring rules, dated leave/blocked exceptions and timezone-aware future slot generation (max 32 days) are in source. | Implemented in source; verification pending |
| 7 | Services और fees management | Admin can create/update services and fees; staff can view. | Implemented in source; verification pending |
| 8 | Appointment cancellation/rescheduling | Authorized cancellation and completion/no-show status changes; safe atomic rescheduling is still not complete. | Partial |
| 9 | Patient records और access permissions | Tenant/doctor-scoped lookup, private R2 upload/list/download for PDF/JPEG/PNG with signature/size checks and audit. Malware scan, retention/deletion and security review remain. | Partial |
| 10 | Appointment notifications | Explicit SMS consent flag plus booking/cancellation events queued to outbox; no sender/worker/provider. | Partial |
| 11 | Clinic knowledge base | Existing customer workspace upload foundation is separate; no clinic KB pipeline or retrieval. | Not implemented |
| 12 | AI appointment assistant | Agent Runtime exists but no clinic-specific model/tools/conversation/handoff integration. | Not implemented |

## Implementation constraints

- Work only on `feat/bishora-agent-app`.
- Never edit, commit to, merge into or deploy from `main`.
- Do not alter the live Bishora website or production services.
- Do not run tests, typechecks, builds or migrations until the owner's previously requested consolidated verification stage, unless the owner explicitly changes that instruction.
- Use fictional data only during development. Do not request or use real patient data.
- No real WhatsApp, email, SMS, payment or paid-provider actions without explicit approval.
- Keep patient data tenant-scoped and enforce authorization on the server.
- The assistant must not diagnose, prescribe or replace clinical judgement; urgent/uncertain cases must be handed to qualified clinic staff or appropriate urgent care.
- Do not mark any item complete until its implementation and required verification are actually done.

## Recommended implementation sequence

1. Clinic domain data model and clinic onboarding (tenant profile, clinic settings, timezone, service and staff setup).
2. Server-side clinic identity, role and permission enforcement for clinic admin, doctor and receptionist.
3. Clinic Admin Dashboard, Doctor Dashboard and Receptionist Dashboard.
4. Availability rules, doctor schedules and exceptions; generate and validate slots.
5. Service and fee management.
6. Authenticated appointment create, list, cancel and atomic reschedule workflows.
7. Patient records with least-privilege access and audit trail.
8. Appointment notification outbox and delivery adapters, initially disabled until provider approval.
9. Clinic Knowledge Base processing and tenant-filtered retrieval.
10. Agent Runtime integration, allow-listed clinic tools, confirmation gates, conversation history and human handoff.
11. Consolidated verification and security review after all phases, then separate release approval.

## Phase 6 implementation update — first foundation

Added `apps/clinic-api/migrations/0003_clinic_operations.sql` with:

- Clinic profile settings and booking enablement flag.
- Clinic staff identity subject and role model (`clinic_admin`, `doctor`, `receptionist`) with tenant-scoped membership.
- Recurring doctor schedule rules and dated schedule exceptions.
- Appointment status and reschedule history.
- Private patient-record object references (not clinical note bodies).
- Appointment notification outbox (inert until a separately approved delivery worker exists).
- Clinic audit events.

Added a tenant-scoped unique appointment index required by the new composite foreign keys. Updated the Clinic API README to describe the migration and clearly state that these tables are not yet protected by authenticated management APIs.

**Not complete:** migration has not been applied or tested; no authenticated routes, clinic onboarding UI, role dashboards, schedule generator, appointment cancel/reschedule API, notifications provider, knowledge retrieval or AI assistant integration has been implemented yet.

## Phase 6 implementation update — authenticated clinic workspace

Committed source changes on `feat/bishora-agent-app`:

- `apps/clinic-api/src/clinic-management.ts`: Firebase ID-token signature/issuer/audience/expiry/verified-email validation; clinic onboarding; clinic session; tenant-scoped active staff identity; role checks; clinic profile; doctor directory; services/fees; recurring schedule rules; appointment listing and status actions; restricted patient lookup; staff invitations and verified one-time-token acceptance; audit events.
- `apps/clinic-api/src/index.ts`: mounts clinic management routes, allows PATCH and the tenant header, and blocks public appointment creation when online booking is disabled.
- `apps/clinic-api/migrations/0003_clinic_operations.sql`: clinic operational tables and audit/history foundations.
- `apps/clinic-api/migrations/0004_clinic_staff_invitations.sql`: expiring hashed staff invitation records.
- `apps/clinic-api/migrations/0005_appointment_notification_outbox.sql`: explicit SMS consent and pending booking/cancellation notification events.
- Private patient-record upload/list/download API and Clinic Workspace controls are now in source; `PATIENT_RECORDS` R2 bucket binding is configured as a placeholder.
- `apps/clinic-api/src/clinic-management.ts`: timezone-aware slot generation, date exceptions and verified staff invitations.
- `src/pages/ClinicWorkspace.tsx`: first clinic operations UI with onboarding, clinic admin controls, doctor/receptionist role-aware views, services/fees, schedules, appointments, patient lookup and staff invitations.
- `src/App.tsx`: adds `/clinic-workspace`.
- `apps/clinic-api/README.md`: API, environment configuration, limitations and safety notes.

## Remaining Phase 6 work

1. Add timezone-aware slot generation UI for schedule exceptions and verify overlap/duplicate prevention.
2. Add the reschedule slot picker and verify the guarded appointment transaction and notification lifecycle.
3. Add malware scanning, retention/deletion, access expiry and security review for private patient records.
4. Build clinic Knowledge Base upload, malware scanning, extraction, chunking, indexing and tenant-filtered retrieval.
5. Connect Agent Runtime to clinic-approved tools, appointment availability/booking, conversation persistence, explicit action confirmation and human handoff.
6. Add actual notification worker and provider adapters only after explicit approval (official WhatsApp Business Platform for WhatsApp).
7. Complete doctor/receptionist dashboard polish, staff access management and onboarding validation.
8. Add security/privacy review, rate limiting, abuse controls and consent/retention policies.
9. Perform the single consolidated tests/typecheck/build/migration/security verification only after the remaining implementation is complete, per owner instruction.
10. No production release or deployment without separate approval.

## Current verification state

No Phase 6 tests, typechecks, builds, local/remote migrations, live integrations or deployments have been run. Migrations 0003, 0004 and 0005 are committed as source only and remain unapplied/unverified. Frontend/API compatibility is not verified.


## Implementation update — scheduling UI, patient-record deletion and clinic knowledge foundation

Source changes added on `feat/bishora-agent-app`:

- Schedule Exceptions panel in Clinic Workspace: clinic admins/doctors can record leave, blocked periods and extra-hours notes; exceptions are listed in the workspace. Slot generation already skips leave/blocked exceptions. Extra-hours entries are currently informational only.
- Appointment reschedule slot picker: staff can load future public slots for the same doctor/service and submit a guarded reschedule action. Appointment list now includes doctor/service IDs needed by the picker. This UI/API path is not verified.
- Patient record deletion: clinic-admin/doctor API authorization, tenant/doctor-scoped lookup, private R2 object deletion, D1 reference deletion and audit event. The UI exposes deletion to clinic admins only. Retention scheduling and malware scanning remain outstanding.
- Clinic Knowledge Base initial text path: tenant-scoped D1 document/chunk tables, admin-only plain-text/Markdown ingestion (20–50,000 characters), chunking, list, lexical search and soft-delete of documents with chunk removal. A Clinic Knowledge tab supports approved clinic information entry. Patient records and sensitive personal data must not be entered here.
- New migration: `0006_clinic_knowledge_base.sql` (source only; not applied).
- Fixed clinic patient-record route matching and enabled DELETE in API CORS methods.

## Remaining limits after this update

- Patient-record malware scanning, quarantine/release workflow, automated retention expiry and deletion scheduler are not implemented. File signature checks are not malware scanning.
- Clinic Knowledge Base currently supports plain text/Markdown only and lexical substring search. PDF/DOCX extraction, malware scanning, embeddings, semantic retrieval and runtime retrieval injection remain outstanding.
- AI Appointment Assistant, model-provider connection, persistent conversation flow, explicit booking confirmation and human handoff are not yet integrated.
- Notification outbox exists, but a scheduled sender/worker and approved SMS/WhatsApp/email provider adapter are not connected.
- No tests, typechecks, builds, migrations, deployments or live integrations have been run. All changes remain unverified source.


## Additional implementation foundations

- Added `apps/clinic-api/src/clinic-agent-policy.ts`: provider-neutral clinic assistant system-prompt builder. It constrains responses to supplied clinic-approved context, prohibits diagnosis/prescribing/medical triage, requires explicit action confirmation before booking changes, and directs urgent cases to emergency services/human staff. It is not yet wired to an LLM or appointment tools.
- Added `apps/clinic-api/src/notification-delivery.ts`: provider-neutral notification adapter contract with channel enablement defaulting to disabled and idempotency-key forwarding. No concrete provider adapter, scheduled worker, or delivery is configured.
- These modules are source foundations only; they do not complete AI assistant or notification delivery integration.
