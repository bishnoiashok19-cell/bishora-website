# Phase 7 — Communication Channels Progress

Status: IN PROGRESS — website widget, anonymous chat API, staff inbox/replies, handoff lifecycle and template/delivery-ledger foundations are implemented in source. No AI response, live email sender or WhatsApp provider is connected. No checklist item is complete end-to-end.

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
| 1 | Website chat widget | Partial source implementation | AI/runtime integration, stronger abuse controls, privacy/retention/deletion, configuration and verification |
| 2 | WhatsApp Business integration | Not implemented | Official Meta WhatsApp Business Platform onboarding, business verification, approved templates, webhook signature verification, opt-in/opt-out, provider adapter and credentials |
| 3 | Email notifications | Not implemented | Provider-neutral email adapter, verified sender/domain, templates, consent/preferences, retries and delivery webhooks |
| 4 | Human support handoff | Partial source implementation | Staff notifications, assignment filters/reassignment, full lifecycle UX and verification |
| 5 | Conversation channel management | Partial source implementation | Cross-channel identity/linking, filters, channel adapters and verification |
| 6 | Message templates and delivery logs | Partial source implementation | Template approval/versioning UI, outbound outbox worker, provider callbacks, idempotency/retries/dead-letter and verification |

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
