# Phase 7 — Communication Channels Progress

Status: IN PROGRESS — website chat widget source and anonymous clinic chat API foundation added. No live AI response, staff inbox, email sender or WhatsApp provider is connected. No checklist item is complete end-to-end.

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
- `apps/clinic-api/src/public-chat.ts`: public clinic session issuance, high-entropy bearer token (only token hash persisted), strict origin allowlist, 24-hour expiry, message-size validation and rate limiting (session creation and per-session message windows).
- `apps/clinic-api/src/index.ts`: mounts public chat handler before clinic API routing.
- `src/components/ClinicChatWidget.tsx`: responsive, keyboard-accessible widget with explicit disclosure that AI replies and staff handoff are not enabled.
- `src/pages/ClinicAgent.tsx`: mounts widget only when `VITE_CLINIC_API_URL` and `VITE_CLINIC_CHAT_SLUG` are configured.

This stores visitor messages only. There is no staff inbox/reply endpoint yet, no AI response, and no notification. Do not configure this as a live customer-support channel until the staff inbox and retention/deletion controls are implemented and verified.

## Task-by-task status

| # | Roadmap task | Current status | Remaining |
|---|---|---|---|
| 1 | Website chat widget | Partial source implementation | Staff inbox/replies, session transcript retrieval, abuse controls beyond basic rate limits, privacy/retention/deletion, runtime integration and verification |
| 2 | WhatsApp Business integration | Not implemented | Official Meta WhatsApp Business Platform onboarding, business verification, approved templates, webhook signature verification, opt-in/opt-out, provider adapter and credentials |
| 3 | Email notifications | Not implemented | Provider-neutral email adapter, verified sender/domain, templates, consent/preferences, retries and delivery webhooks |
| 4 | Human support handoff | Contract foundation only | Persistent handoff queue, staff assignment/claim/resolve APIs, workspace UI, permissions, audit and conversation pause/resume rules |
| 5 | Conversation channel management | Contract foundation only | Tenant-scoped persistence, unified inbox, channel identity mapping, filters, staff ownership and cross-channel conversation linking policy |
| 6 | Message templates and delivery logs | Contract foundation only | Template CRUD/approval/versioning, outbox, idempotency, delivery status ingestion, retry/dead-letter and redacted logs |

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

## Configuration needed for local/non-production use

- `VITE_CLINIC_API_URL` — Clinic API Worker base URL.
- `VITE_CLINIC_CHAT_SLUG` — active clinic slug; widget remains hidden if absent.
- Apply migration `0007_public_chat_widget.sql` only to a disposable/local database during the later consolidated migration window. It has not been applied.
- The API origin allowlist currently permits `https://bishora.com`, `https://www.bishora.com` and `http://localhost:5173`; any additional origin requires an explicit reviewed code/config change.

## Verification and operational restrictions

- No tests, typechecks, builds, migrations or deployments have been run for Phase 7. Migration 0007 is source only.
- Do not run tests/build/typecheck/migrations until Phase 7 implementation is complete and the owner authorizes the consolidated verification stage, consistent with the existing instruction.
- No real outbound messages, live provider calls, paid resources, production secrets, remote migrations or production deployment.
- Work only on `feat/bishora-agent-app`; never edit/commit/merge/deploy from `main`.
- Phase 6 remains IN PROGRESS and unverified. Phase 7 channel integrations must not imply that the Clinic AI Appointment Assistant is complete.
