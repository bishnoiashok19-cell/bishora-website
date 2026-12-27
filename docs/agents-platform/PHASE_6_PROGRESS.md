# Phase 6 — Clinic AI Agent Progress

Status: IN PROGRESS — initial clinic operations database schema committed; authenticated APIs, dashboards and workflow integrations remain.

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

| # | Checklist item | Initial finding | Status |
|---|---|---|---|
| 1 | Clinic onboarding | Generic customer onboarding exists in marketplace API. Clinic business type auto-assigns a pending Clinic AI Agent; no clinic-specific setup flow for clinic profile, doctors, services and schedules was found in the audited files. | Partial foundation |
| 2 | Clinic Admin Dashboard | Customer Workspace and separate Platform Admin UI exist, but no clinic-specific admin dashboard for managing clinic operations was found in the audited files. | Not implemented |
| 3 | Doctor Dashboard | No doctor-specific dashboard or authenticated doctor workflow was found in the audited files. | Not implemented |
| 4 | Receptionist Dashboard | No receptionist-specific dashboard or workflow was found in the audited files. | Not implemented |
| 5 | Patient appointment booking | Clinic API has public clinic, doctor, service, slot lookup and appointment-create routes; database triggers protect slot booking and idempotency. API currently has no clinic staff/patient authentication. | Partial foundation |
| 6 | Doctor availability और schedules | API reads pre-created appointment_slots only. Availability rules, schedule generation, leave and exception management are absent from the audited schema/API. | Not implemented |
| 7 | Services और fees management | API lists active services and fees, but no authenticated create/update/archive management routes or UI were found in the audited files. | Partial read-only foundation |
| 8 | Appointment cancellation/rescheduling | Cancellation release trigger exists in SQL, but no cancellation/rescheduling HTTP workflow or UI was found in the audited files. | Not implemented |
| 9 | Patient records और access permissions | Patient records are stored in D1, but the clinic API exposes no authenticated patient-record access layer. Existing Customer Workspace RBAC is not a substitute for clinic doctor/receptionist permissions. | Not implemented |
| 10 | Appointment notifications | No reminder scheduler or email/SMS/WhatsApp notification delivery is implemented in the audited clinic API. | Not implemented |
| 11 | Clinic knowledge base | Customer Workspace can upload tenant-private files and list metadata. Extraction, malware scanning, chunking, indexing and clinic-specific retrieval are not connected. | Partial storage foundation |
| 12 | AI appointment assistant | Clinic product page is a non-interactive preview. Agent Runtime foundation exists, but no clinic model/provider adapter, clinic tools, conversation persistence or end-to-end assistant integration was found in the audited files. | Not implemented |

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

## Current verification state

No Phase 6 tests, typechecks, builds, local/remote migrations, live integrations or deployments have been run. Migration 0003 is committed as source only and remains unapplied/unverified.
