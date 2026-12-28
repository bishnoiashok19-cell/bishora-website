# BISHORA Clinic API

Cloudflare Workers + D1 API for the BISHORA Clinic AI Agent. This is a development foundation, not a production-ready medical system.

## Implemented API surface

### Public patient booking (no staff login)
- `GET /health`
- `GET /api/public/clinics/:slug`
- `GET /api/public/clinics/:slug/doctors`
- `GET /api/public/clinics/:slug/services`
- `GET /api/public/clinics/:slug/slots?doctorId=...&serviceId=...`
- `POST /api/public/clinics/:slug/appointments`

Public appointment creation is rejected while the clinic's `booking_enabled` setting is false. Existing demo tenants without a clinic profile retain the legacy default for compatibility.

### Authenticated clinic workspace
All authenticated routes require a Firebase ID token in `Authorization: Bearer <token>`. The server verifies the RS256 signature against Google's Secure Token JWKs, checks issuer, audience, expiry and verified email, then derives clinic staff identity from the verified Firebase UID. Tenant selection uses `X-Bishora-Tenant` or `tenantId`; every query is tenant-scoped.

- `POST /api/clinic/onboarding` — create clinic tenant, profile and first clinic admin from the verified identity. Online booking starts disabled.
- `GET /api/clinic/session` — list clinics and staff roles for the verified identity.
- `GET /api/clinic/profile`, `PATCH /api/clinic/profile` — view/update clinic details and booking enablement (admin only for writes).
- `GET /api/clinic/doctors`, `POST /api/clinic/doctors`, `PATCH /api/clinic/doctors` — doctor directory (admin writes).
- `GET /api/clinic/services`, `POST /api/clinic/services`, `PATCH /api/clinic/services` — services and fee management (admin writes; fee values are minor units, e.g. ₹500 = 50000).
- `GET /api/clinic/schedules`, `POST /api/clinic/schedules`, `PATCH /api/clinic/schedules` — recurring local-time schedule rules (clinic admin or linked doctor).
- `POST /api/clinic/schedules/generate` — clinic admin generates up to 32 days of future slots from active rules, skipping past slots and leave/blocked exceptions.
- `GET /api/clinic/schedules/exceptions`, `POST /api/clinic/schedules/exceptions` — view/create dated doctor exceptions.
- `GET /api/clinic/appointments`, `PATCH /api/clinic/appointments` — scoped appointment list and cancel/complete/no-show/reschedule actions. Rescheduling creates a replacement appointment in a D1 batch and rejects duplicate reschedules of the same original appointment; verification remains pending.
- `GET /api/clinic/patients?patientId=...` — restricted patient lookup; doctors can only view patients with an appointment assigned to their linked doctor profile.
- `POST /api/clinic/patients/records?patientId=...` — private R2 upload for PDF/JPEG/PNG (10 MB max), with signature checks and tenant/doctor scope.
- `GET /api/clinic/patients/records?patientId=...` — list private patient record metadata.
- `GET /api/clinic/patients/records/:recordId` — authorized private download with no-store headers.
- `POST /api/clinic/staff/invitations` — admin issues a seven-day invitation for doctor/receptionist; doctor invite must be linked to an existing doctor profile.
- `POST /api/clinic/staff/invitations/accept` — invitee accepts using verified matching Firebase email and one-time token.

The invitation token is returned to the admin for secure manual delivery because no email provider is configured. The clinic dashboard is available at `/clinic-workspace`; it contains role-aware clinic operations views for clinic admin, doctor and receptionist. Doctor/receptionist access requires an admin invitation.

## Environment and local setup

Required:
- `FIREBASE_PROJECT_ID` — Firebase project ID used to verify ID tokens. Configure as a non-secret Wrangler var in the target environment; do not leave the placeholder value.
- `VITE_FIREBASE_API_KEY` — frontend Firebase Authentication Web API key.
- `VITE_CLINIC_API_URL` — frontend URL of this Clinic API Worker.
- R2 binding `PATIENT_RECORDS` — private bucket for patient records; set a real bucket name in `wrangler.toml`.
- D1 `DB` binding and a real database ID in `wrangler.toml`.

`wrangler.toml` contains placeholders. Do not deploy until the correct Firebase project, D1 database, CORS origins, secrets and security settings are reviewed and approved.

The user previously requested that all tests, typechecks, builds and migrations be deferred until one consolidated verification stage. Do not run them before that approval. No remote migrations or production deploys are part of the current work.

## Database migrations

- `0001_initial.sql`: tenants, doctors, services, slots, patients and appointments.
- `0002_harden_booking_guards.sql`: tenant-scoped slot uniqueness and active-slot booking guard.
- `0003_clinic_operations.sql`: clinic profile/staff, recurring schedule rules, schedule exceptions, appointment status/reschedule history, private patient-record references, notification outbox and audit events.
- `0004_clinic_staff_invitations.sql`: expiring, one-time hashed staff invitations.
- `0005_appointment_notification_outbox.sql`: explicit SMS consent flag and pending booking/cancellation notification events.

Migrations are committed as source only and have not been applied in this work.

## Important limitations still open

- Schedule rules are stored and displayed, but there is no timezone-safe slot-generation worker yet. Existing booking still relies on pre-created slots.
- Appointment cancellation and a guarded reschedule API action are present in source, but the UI does not yet provide a reschedule slot picker and the workflow is unverified. Do not use with real patient bookings until consolidated verification.
- Consent-based booking/cancellation SMS events are written to the outbox, but no delivery worker or approved SMS/official WhatsApp provider is connected. Nothing is sent.
- Private patient-record upload/download and metadata listing are implemented in source with tenant/doctor authorization, file signature checks and a 10 MB cap. Malware scanning, encryption policy review, retention/deletion, access expiry and security verification remain outstanding.
- No malware scanning, text extraction, chunking, embeddings, vector retrieval or clinic Knowledge Base UI is connected.
- No AI appointment assistant model adapter, tools, conversation persistence, consent/confirmation flow or human handoff integration is connected.
- No production rate limiting, abuse protection, privacy/retention/deletion workflows, encryption-at-rest design review or independent security review has been completed.
- The current clinic dashboard is a first operations UI, not a complete polished product or verified production system.

## Clinical safety

The assistant must not diagnose, prescribe or replace clinical judgement. Urgent or uncertain requests must be directed to qualified clinic staff or appropriate urgent care. Use fictional data only during development; do not put real patient information in logs, demo data or test fixtures.


### Clinic Knowledge Base (initial source implementation)

- `POST /api/clinic/knowledge` — clinic-admin-only plain-text/Markdown document ingestion; 20–50,000 characters, chunked into tenant-scoped D1 rows.
- `GET /api/clinic/knowledge` — list active tenant documents.
- `GET /api/clinic/knowledge/search?q=...` — tenant-scoped lexical substring search (not embeddings/semantic retrieval).
- `DELETE /api/clinic/knowledge/:documentId` — clinic-admin-only soft delete plus chunk removal.
- Migration `0006_clinic_knowledge_base.sql` must be applied in a non-production environment only after the owner authorizes the consolidated migration stage.
- Do not place patient records, identifiable patient data or other sensitive personal information in the clinic knowledge base. PDF/DOCX extraction, malware scanning and AI runtime retrieval are not implemented.

### Patient record deletion and schedule/reschedule UI

- `DELETE /api/clinic/patients/records/:recordId` — tenant/doctor-scoped deletion for clinic admins/doctors, with audit event; the workspace currently exposes the button to clinic admins only.
- Clinic Workspace now includes schedule exception entry/list and a same-doctor/service reschedule slot picker. These flows remain unverified until consolidated testing.
- Patient-record file signature validation is not malware scanning. Do not upload real patient records before a malware scanning/quarantine workflow and security review are configured.


### AI assistant and notification integration foundations

- `src/clinic-agent-policy.ts` exports a provider-neutral system-prompt builder with clinic-only grounding, no-diagnosis/no-prescription/no-triage constraints and explicit confirmation requirements. It is not connected to a model provider or appointment tools yet.
- `src/notification-delivery.ts` defines a provider-neutral adapter contract. Channels are disabled unless explicitly enabled by the caller; no concrete provider or scheduled worker is configured.


### Public website chat widget (source implementation; not yet production-ready)

- `POST /api/public/chat/:slug/session` — issue a 24-hour anonymous clinic chat session. The server stores only a SHA-256 hash of the high-entropy bearer token and enforces a basic IP-hash session-creation rate limit.
- `POST /api/public/chat/sessions/:sessionId/messages` — accept a visitor message (1–2,000 characters), verify the bearer token and exact originating website origin, enforce a per-session rate limit, and persist it in the clinic tenant.
- Migration `0007_public_chat_widget.sql` adds tenant-scoped sessions/messages and rate-limit counters.
- Frontend: `src/components/ClinicChatWidget.tsx`, mounted on `/agents/clinic` only when `VITE_CLINIC_API_URL` and `VITE_CLINIC_CHAT_SLUG` are configured.
- Allowed browser origins are currently `https://bishora.com`, `https://www.bishora.com` and `http://localhost:5173`. Review before adding another origin.
- The widget discloses its limited AI scope and retention policy. When a server-side OpenAI key is configured, a guarded FAQ adapter may answer only from active clinic doctors/services. Missing key/provider errors and medical/emergency topics fall back to human staff. This adapter is not yet the shared Agent Runtime `runAgent` path. Visitor messages and staff replies are persisted; the visitor transcript polls for replies. No live email/WhatsApp delivery or real-time push is connected.

- Authenticated staff inbox: `GET /api/clinic/chat/conversations`, `GET /api/clinic/chat/conversations/:sessionId/messages`, and `POST /api/clinic/chat/conversations/:sessionId/messages`. Only clinic admins and receptionists can list/read/reply; queries are tenant-scoped and staff replies are audited.
- The visitor widget polls its own transcript using the session bearer token so staff replies can appear in the visitor window. This is polling, not real-time push.
- Staff reply persistence is implemented. The widget is not a clinical triage or emergency channel.

- Migration 0007 is source only and has not been applied. No tests, typechecks, builds or deployments have been run.


### Human handoff and messaging template source APIs (not yet live delivery)

- Migration `0008_chat_handoff_workflow.sql` adds tenant-scoped handoff lifecycle state: `not_requested`, `requested`, `claimed`, `resolved`.
- Staff endpoints: `POST /api/clinic/chat/conversations/:sessionId/handoff`, `/claim`, and `/resolve`. Only clinic admins/receptionists can manage these; claim is conditional/atomic and resolve is limited to the assigned staff member or clinic admin. Actions are audited.
- Migration `0009_channel_templates_delivery_logs.sql` adds tenant-scoped templates and a redacted delivery ledger.
- Template endpoints: `GET|POST /api/clinic/message-templates`, `PATCH /api/clinic/message-templates/:id` (active toggle). Admin-only. Templates start unapproved; there is no outbound send endpoint.
- Delivery log endpoint: `GET /api/clinic/message-delivery-logs` for admins/receptionists. It returns `liveDeliveryConfigured:false` until a real provider/outbox worker is approved and implemented.
- Migrations 0008 and 0009 are source only; not applied. No test/build/typecheck/deployment was run.

### AI FAQ adapter, retention scheduler and channel security foundations

- `src/ai-chat.ts` is an optional server-side OpenAI FAQ adapter. It uses only the tenant's active doctors and services/fees as grounded context; it exposes no appointment mutation tools and must not diagnose, prescribe or triage. Medical/emergency/symptom/medicine keyword matches route to human staff. Missing `OPENAI_API_KEY`, provider failure or invalid output also falls back to staff.
- This adapter is not yet integrated through the shared Agent Runtime `runAgent` orchestration. No OpenAI key has been configured or committed.
- Set `OPENAI_API_KEY` only as a Cloudflare Worker secret after explicit owner approval (for example, via Wrangler secret management). `OPENAI_MODEL` is a non-secret Worker variable defaulted to `gpt-4o-mini`.
- Migration `0010_retention_and_outbox.sql` adds tenant chat retention days (default 30; allowed 1–365) and an idempotent tenant-scoped outbound queue. The hourly scheduled handler removes sessions/transcripts after the configured retention period and old rate-limit counters. This requires migration and Worker deployment before it runs.
- `src/channel-webhooks.ts` contains timestamp-windowed HMAC-SHA256 verification helpers. It is not yet mounted on provider webhook routes and no provider event is accepted by it yet.
- `apps/agent-runtime/src/channels.ts` provides fail-closed channel consent matching, bounded retry timing and safe provider error codes.
- No email/WhatsApp provider adapter is configured; no outbound message dispatcher exists. Queue schema is dormant and no messages are sent.
- Migrations 0007–0010 are source only and have not been applied. Do not enable for real clinical traffic before privacy/security review and consolidated verification.

### Phase 7 outbound delivery and provider webhook foundations (source only)

- `src/outbox-worker.ts` is invoked by the existing hourly Worker cron. It claims at most 10 due outbox rows per run, requires tenant/channel/purpose-specific consent, checks tenant-owned active templates (and WhatsApp template approval), sends Email through Resend and WhatsApp through the official Meta Cloud API only when the corresponding Worker secrets/configuration exist, and records provider IDs.
- Failed deliveries receive bounded retry scheduling and safe error codes; exhausted attempts or invalid payload/template/consent become dead-letter/cancelled. Provider credentials are never stored in source.
- Configure only after explicit owner approval: `RESEND_API_KEY`, `RESEND_FROM`, `META_WHATSAPP_TOKEN`, `META_PHONE_NUMBER_ID`, `META_GRAPH_VERSION` (optional; defaults to v23.0). No credentials have been configured.
- `POST /api/webhooks/whatsapp` validates Meta's `X-Hub-Signature-256` HMAC header using `META_WEBHOOK_APP_SECRET`; `POST /api/webhooks/email` validates a normalized HMAC envelope using `x-bishora-signature` and `EMAIL_WEBHOOK_SECRET`. Both require a normalized event object with `eventId`, `providerMessageId`, and `status`; events are replay-protected and update the tenant-neutral provider ID match in outbox/delivery ledger.
- Provider-specific event normalization still needs to be configured at the provider edge. In particular, Resend's native Svix webhook signature format is not the same as this normalized HMAC contract; do not point Resend directly at this endpoint without a verified Svix adapter.
- Migration `0011_channel_consent_webhook_events.sql` adds explicit hashed-recipient consent and webhook replay storage. It is source only and has not been applied.
- Outbox dispatch is dormant until migration 0011 and earlier Phase 7 migrations are applied, provider secrets are approved/configured, consent rows and approved templates exist, and the Worker is deployed. The hourly cron is not proof of live delivery.
- No tests, typechecks, builds, migrations or deployments have been run. No live messages have been sent.


## Secure enqueue, consent workspace and native provider webhooks (source only)

- Added staff-authenticated `POST /api/clinic/message-outbox`. It derives tenant and staff identity from verified Firebase membership, validates recipient/channel/purpose/idempotency key, requires an active tenant-owned template, checks the matching transactional/support or marketing consent, and atomically inserts an outbox row plus delivery-log row. Duplicate idempotency keys fail closed.
- Added staff-only `GET/POST /api/clinic/channel-consents` and `POST /api/clinic/channel-consents/:recipientHash/revoke`. Email/WhatsApp consent purposes are separate. Saving consent requires a reference to opt-in evidence; only a hash of the recipient is stored in the consent table. Revocation prevents future dispatch because the worker re-checks consent immediately before sending.
- Added Clinic Workspace **Channels & consent** UI for authorized clinic admins/receptionists: record/revoke consent, view hashed consent entries, select eligible templates and enqueue messages. UI does not send messages directly.
- Added migration `0012_channel_consent_evidence.sql` for a minimal opt-in evidence reference. Migrations 0007–0012 are source only and have not been applied.
- Replaced the earlier normalized-only webhook contract with provider-native callback handling:
  - Meta WhatsApp: GET webhook challenge verification using `META_WEBHOOK_VERIFY_TOKEN`; POST validates `X-Hub-Signature-256` against `META_WEBHOOK_APP_SECRET`, parses native `whatsapp_business_account` status events, and records sent/delivered/read/failed status updates.
  - Resend: POST verifies native Svix headers (`svix-id`, `svix-timestamp`, `svix-signature`) using `EMAIL_WEBHOOK_SECRET`, enforces a 5-minute timestamp window, and normalizes supported email lifecycle events.
- Both webhook paths hash event IDs, persist them to the replay ledger and update outbox/delivery logs idempotently. Unknown/unsupported event types are ignored safely.
- Required Worker secrets/config (not set): `META_WEBHOOK_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `EMAIL_WEBHOOK_SECRET`, `RESEND_API_KEY`, `RESEND_FROM`, `META_WHATSAPP_TOKEN`, `META_PHONE_NUMBER_ID`. Never commit secrets. Meta Graph version remains a non-secret optional variable.
- Provider setup is not complete: configure Meta webhook subscriptions and callback URL, verify Resend sender/domain and webhook endpoint, create/approve WhatsApp templates, and test with provider test accounts only after explicit approval.
- Consent API staff-record source assumes the staff member has independently verified the customer's opt-in and recorded its evidence reference; it is not a substitute for a customer-facing consent form or legal review.
- No tests, typechecks, builds, migrations, deployments, provider calls or outbound messages were run. End-to-end behavior remains unverified; do not use real patient data or enable production delivery until consolidated verification and privacy review.


### Phase 9 — security foundations (source added; verification pending)

- A shared D1-backed fixed-window rate limiter is applied to clinic API routes and public clinic booking endpoints. Initial limits are 10 booking writes/minute/IP, 5 clinic onboarding attempts/minute/IP, and 90 requests/minute/IP for other clinic/public-clinic API routes. Public chat retains its own session/IP limits; signed provider webhooks retain provider signature verification and event idempotency.
- Rate-limit keys are SHA-256 hashes of the Cloudflare-provided client IP plus a coarse route bucket; raw IP addresses are not written to this table. The counter increment is atomic. The API fails closed with HTTP 503 if the rate-limit migration is missing or the limiter cannot run.
- Migration `0013_clinic_api_rate_limits.sql` creates the shared counter table. The scheduled worker prunes expired counter windows.
- API responses now add baseline browser security headers: `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and HSTS on HTTPS requests, in addition to `X-Content-Type-Options`.
- This is a source implementation only. Migration, typecheck, automated tests, abuse/load tests, configuration review and deployment have intentionally not been run. Rate limits are IP-based and need production tuning behind Cloudflare before launch.
