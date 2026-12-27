# Phase 7 — Communication Channels Progress

Status: IN PROGRESS — website widget, anonymous chat API, staff inbox/replies, handoff lifecycle, shared Agent Runtime-backed guarded AI FAQ adapter, retention scheduler, corrected HMAC webhook verification helper and outbound queue/template foundations are implemented in source. No live email sender or WhatsApp provider is connected. No checklist item is complete end-to-end.

## Canonical Phase 7 checklist

Preserve the owner's six task names and order:

1. Website chat widget
2. WhatsApp Business integration
3. Email notifications
4. Human support handoff
5. Conversation channel management
6. Message templates and delivery logs

## Work started

### Provider-neutral channel contracts

Added `apps/agent-runtime/src/channels.ts` with:

- Channel identifiers: `web_widget`, `whatsapp`, `email`.
- Conversation lifecycle and message direction/status types.
- Tenant-bound conversation and message contracts.
- Channel consent contract distinguishing transactional and marketing permission.
- Handoff reasons and staff assignment lifecycle.
- Tenant-scoped message template contract.
- Provider adapter interface and normalized send result.
- Fail-closed consent helper: missing or revoked consent blocks sending.
- Verified webhook envelope contract; provider events must be signature-verified before use.

This is a type/policy foundation only. The following implementation has since been added for the website widget; provider channels remain disconnected.

### Website chat widget source implementation added

- `apps/clinic-api/migrations/0007_public_chat_widget.sql`: tenant-scoped chat sessions/messages and rate-limit counters.
- `apps/clinic-api/migrations/0008_chat_handoff_workflow.sql`: explicit handoff status, claim owner and timestamps.
- `apps/clinic-api/migrations/0009_channel_templates_delivery_logs.sql`: tenant-scoped templates and redacted delivery ledger schema.
- `apps/clinic-api/src/public-chat.ts`: public clinic session issuance, high-entropy bearer token (only token hash persisted), strict origin allowlist, 24-hour expiry, message-size validation, session/message rate limits and visitor transcript polling.
- `apps/clinic-api/src/clinic-management.ts`: clinic-admin/receptionist-only tenant-scoped inbox, transcript and staff replies; audited handoff request/claim/resolve endpoints; clinic-admin template create/list/activate controls; tenant-scoped delivery-log read endpoint.
- `src/pages/ClinicWorkspace.tsx`: clinic staff Chat Inbox tab for admins/receptionists with Claim, Resolve and Request Handoff controls; visitor widget polls and displays staff replies.
- `apps/clinic-api/src/index.ts`: mounts public chat handler before clinic API routing.
- `src/components/ClinicChatWidget.tsx`: responsive, keyboard-accessible widget with explicit disclosure that AI replies and staff handoff are not enabled.
- `src/pages/ClinicAgent.tsx`: mounts widget only when `VITE_CLINIC_API_URL` and `VITE_CLINIC_CHAT_SLUG` are configured.

Visitor messages and staff replies are persisted and the visitor widget polls for staff replies. There is still no AI response, outbound email/WhatsApp notification, explicit handoff queue/assignment lifecycle, automated retention/deletion or real-time push. Staff replies are manual and clinic staff must be signed in. Do not enable for real patient/clinical use until privacy/retention controls and consolidated verification are complete.

## Task-by-task status

| # | Roadmap task | Current status | Remaining |
|---|---|---|---|
| 1 | Website chat widget | Partial source implementation | Shared Agent Runtime `runAgent` integration, API key configuration, stronger abuse controls, privacy/retention verification and consolidated tests |
| 2 | WhatsApp Business integration | Provider adapter + signed callback foundation | Meta onboarding, real provider payload normalization, approved templates, credentials, consent capture UI and live verification |
| 3 | Email notifications | Resend adapter + normalized signed callback foundation | Sender/domain verification, native Svix webhook adapter, credentials, consent capture UI and live verification |
| 4 | Human support handoff | Partial source implementation | Staff notifications, assignment filters/reassignment, full lifecycle UX and verification |
| 5 | Conversation channel management | Partial source implementation | Cross-channel identity/linking, filters, channel adapters and verification |
| 6 | Message templates and delivery logs | Outbox worker, delivery callbacks and retry/dead-letter source implemented | Secure enqueue API, template approval/versioning UX, provider event normalization, credentials and end-to-end verification |

## Architecture and safety requirements

- All channel records must be tenant-scoped. Resolve tenant membership on the server; never trust a tenant ID supplied by an anonymous widget or external provider.
- Website widget sessions must use short-lived, high-entropy server-issued tokens, strict origin allowlists, rate limits, abuse protection and bounded message sizes.
- Anonymous web visitors must not gain access to clinic staff APIs, patient records, appointment lists or other customer data.
- WhatsApp integration must use the official WhatsApp Business Platform only. No WhatsApp Web automation, browser session scraping or unofficial gateways.
- Email/WhatsApp/SMS provider calls, paid services, credentials and real outbound messages are blocked until Ashok explicitly approves the provider and configuration.
- Transactional and marketing consent must be stored separately. Missing, revoked or purpose-mismatched consent fails closed.
- Provider webhooks must be signature-verified, replay-protected and idempotent before processing.
- Delivery logs must redact secrets, authentication tokens and unnecessary patient/contact data.
- AI must not claim a booking, cancellation, message delivery or staff handoff succeeded until the authoritative service confirms it.
- Clinic safety policy remains in force: no diagnosis, prescribing or emergency triage; urgent/safety-boundary cases must route to appropriate human/emergency guidance.
- Do not mark a task complete because interfaces/types exist. Require end-to-end implementation and evidence.

## Implementation sequence

1. Website chat widget and secure anonymous session/message API using mock response mode until Agent Runtime is safely integrated.
2. Persistent human handoff queue and staff-side handling UI.
3. Unified conversation/channel management and tenant-scoped history.
4. Message template management, outbox, delivery logs and idempotency.
5. Email provider adapter in mock mode first; live sender only after owner approval.
6. Official WhatsApp Business Platform adapter/webhooks in mock mode first; live setup only after Meta account, approved templates, opt-in and owner approval.
7. Consolidated tests, security review and staging pilot after implementation is ready.

## Additional Phase 7 source implementation

### Human handoff
- Migration `0008_chat_handoff_workflow.sql` adds `not_requested/requested/claimed/resolved` state, assigned staff, reason and lifecycle timestamps.
- Staff API supports handoff request, atomic claim (only one staff member can claim), and resolve (claim owner or clinic admin only). Actions are tenant-scoped and audited.
- Clinic inbox displays handoff state and exposes Claim/Resolve/Request Handoff controls.

### Templates and delivery ledger
- Migration `0009_channel_templates_delivery_logs.sql` adds tenant-scoped email/WhatsApp/web templates and a redacted delivery ledger.
- Clinic admin API supports template list/create/activate/deactivate. Receptionist/admin can view delivery ledger.
- Template creation defaults to unapproved; no send API exists. The ledger remains empty until an approved provider/outbox worker is connected. This prevents accidental live outbound messages.

## Configuration needed for local/non-production use

- `VITE_CLINIC_API_URL` — Clinic API Worker base URL.
- `VITE_CLINIC_CHAT_SLUG` — active clinic slug; widget remains hidden if absent.
- Apply migrations `0007_public_chat_widget.sql`, `0008_chat_handoff_workflow.sql` and `0009_channel_templates_delivery_logs.sql` only to a disposable/local database during the later consolidated migration window. None has been applied.
- The API origin allowlist currently permits `https://bishora.com`, `https://www.bishora.com` and `http://localhost:5173`; any additional origin requires an explicit reviewed code/config change.

## Verification and operational restrictions

- No tests, typechecks, builds, migrations or deployments have been run for Phase 7. Migration 0007 is source only.
- Do not run tests/build/typecheck/migrations until Phase 7 implementation is complete and the owner authorizes the consolidated verification stage, consistent with the existing instruction.
- No real outbound messages, live provider calls, paid resources, production secrets, remote migrations or production deployment.
- Work only on `feat/bishora-agent-app`; never edit/commit/merge/deploy from `main`.
- Phase 6 remains IN PROGRESS and unverified. Phase 7 channel integrations must not imply that the Clinic AI Appointment Assistant is complete.

## Further implementation added (source only; not verified)

### Guarded clinic FAQ assistant
- `apps/clinic-api/src/ai-chat.ts` calls the OpenAI Chat Completions API only when the server-side `OPENAI_API_KEY` secret is configured.
- The prompt is grounded only in the tenant's active clinic name, doctors and services/fees. No booking, cancellation, availability or other write tools are exposed.
- Medical/emergency/symptom/medicine terms fail closed to human staff; no diagnosis, prescription or triage. Provider failure or missing key also falls back to staff.
- This is a clinic-specific model adapter, not yet the shared Agent Runtime `runAgent` path. No key has been configured and no live model call has been made.

### Retention and privacy
- Migration `0010_retention_and_outbox.sql` adds tenant-configurable chat retention (default 30 days, bounded 1–365 days) and outbound queue schema.
- Hourly Worker scheduled handler deletes chat sessions/transcripts past the tenant retention period (message rows cascade) and old rate-limit counters.
- Widget copy now discloses AI scope, retention window and asks visitors not to share sensitive medical details.
- Scheduled cleanup will not run until migrations are applied and the Worker is deployed with the cron trigger.

### Notification and webhook foundations
- `apps/agent-runtime/src/channels.ts` now includes fail-closed channel consent matching and bounded retry/error-code helpers.
- `apps/clinic-api/src/channel-webhooks.ts` provides timestamp-windowed HMAC-SHA256 verification and hashed provider event IDs. It is a reusable helper only; no provider webhook route or credentials are configured.
- Migration `0010_retention_and_outbox.sql` adds an idempotent tenant-scoped outbound queue. No dispatcher sends queued messages; this prevents accidental outbound delivery before owner-approved provider setup.
- `OPENAI_MODEL` is a non-secret Worker variable. `OPENAI_API_KEY` must be configured only as a Worker secret after owner approval; never commit it.

### Additional configuration and remaining work
- Apply migrations 0007–0010 only during the later approved consolidated migration window. None has been applied.
- Add the OpenAI key with the Cloudflare secret manager only after explicit approval; no key is present in this repository.
- Implement shared Agent Runtime `runAgent` orchestration, durable outbound dispatcher, webhook event storage/replay protection, provider-specific email/WhatsApp adapters, consent capture/withdrawal UI, and unified cross-channel inbox.
- No tests, typechecks, builds, migrations or deployments have been run.

## Latest implementation update

### Shared Agent Runtime integration
- Replaced the direct OpenAI HTTP call in `apps/clinic-api/src/ai-chat.ts` with the shared `@bishora/agent-runtime` source implementation: `AgentRegistry`, `ToolRegistry`, `createAgentRuntimeConfig`, `OpenAIChatAdapter` and `runAgent`.
- The public clinic FAQ agent has only the `public_visitor` role and an empty tool allowlist; tool execution, knowledge retrieval, external actions and runtime handoff tools remain disabled.
- The model receives only clinic name/timezone, active doctor names/specialties, active service names/duration/fees and bounded chat history.
- Medical/emergency/symptom/medicine keyword guard remains fail-closed before model invocation. Missing key, model error, invalid output or runtime failure returns the staff handoff fallback.
- This is a real shared `runAgent` call, but it is a deliberately narrow FAQ-only configuration. It is not appointment booking, diagnosis, clinical triage or a complete multi-channel agent.

### Webhook helper correction
- Corrected the 10-digit timestamp header validation regex in `apps/clinic-api/src/channel-webhooks.ts`.
- The helper remains unmounted: no provider-specific webhook route, replay-event table, provider credential or delivery-status update endpoint exists.

### Still not implemented / not configured
- Shared Agent Runtime conversation memory, usage metering, budget/pricing policy and knowledge retrieval are not wired into this public chat flow.
- OpenAI API key is not configured; no live model request was made.
- Outbound email/WhatsApp dispatcher and concrete provider adapters are not implemented; the outbox migration is schema only and sends nothing.
- Provider-specific webhook routes, signature mapping, event persistence and delivery-status callbacks remain.
- Consent capture/withdrawal, channel management UI and privacy/security review remain.
- Migration `0010` and all earlier Phase 7 migrations remain unapplied. Scheduled retention cleanup is dormant until approved migration and deployment.
- No test, typecheck, build, migration, or deployment has been run, per the owner's deferred-testing instruction.

## Latest outbound delivery implementation

### Outbox dispatcher
- Added `apps/clinic-api/src/outbox-worker.ts`, called by the existing hourly scheduled handler.
- Claims up to 10 due records per run with a conditional status transition, checks hashed-recipient tenant/channel consent, and blocks missing/revoked/purpose-mismatched consent.
- Checks tenant-owned template channel/purpose/active state; WhatsApp requires an approved template.
- Email adapter targets Resend API; WhatsApp adapter targets the official Meta Cloud API template-message endpoint. Both require Worker secrets and fail closed if configuration is missing.
- Provider IDs and safe error codes are written to the outbox and delivery ledger. Failures use bounded retry scheduling and eventually dead-letter; malformed payloads/templates are dead-lettered.
- No provider credentials were configured and no live message was sent.

### Provider webhook routes
- Added `POST /api/webhooks/whatsapp` and `POST /api/webhooks/email`.
- Both validate raw-body HMAC before JSON parsing, enforce a small body cap, hash event IDs for replay protection, and update outbox/delivery-log status by provider message ID.
- WhatsApp route accepts Meta `X-Hub-Signature-256` with `META_WEBHOOK_APP_SECRET`.
- Email route currently accepts a normalized HMAC envelope with `x-bishora-signature`; Resend native Svix verification/event normalization is not implemented. Do not configure Resend to call it directly until a verified Svix adapter is added.
- Provider-specific webhook payload normalization, callback subscription, event-to-message matching and live verification remain.

### Consent and webhook schema
- Added migration `0011_channel_consent_webhook_events.sql` for tenant-scoped hashed recipient consent and replay-protected provider event hashes.
- Migrations 0007–0011 remain unapplied. Scheduled retention and dispatch code will not run successfully until the complete migration sequence is applied to an approved non-production environment and the Worker is deployed.
- Current cron runs hourly; retry timestamps may be sooner, but the next attempt is processed on the next cron tick. A more frequent queue trigger/Durable Object is future operational tuning.

### Still required before Phase 7 can be considered complete
1. Secure staff-authenticated enqueue API with consent capture/withdrawal UX and audit records.
2. Native Resend Svix webhook signature verification and provider event normalization.
3. Meta webhook subscription/challenge verification and native payload normalization (current route is signed normalized callback only, not Meta's full webhook lifecycle).
4. Approved provider templates, sender/domain setup, Meta business verification and phone number registration.
5. Configure secrets only after explicit owner approval; no secrets committed.
6. Apply migrations 0007–0011 only in approved non-production environment.
7. Consolidated tests for tenant isolation, consent denial, idempotency, retries, dead-letter, webhook signature/replay, retention, provider failure and delivery statuses.
8. Production deployment and live message verification only after separate explicit approval.

No tests, typechecks, builds, migrations or deployments were run. No live provider requests or outbound messages were sent.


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
