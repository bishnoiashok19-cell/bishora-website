# BISHORA Marketplace API

Private, non-deployed Cloudflare Worker for the Agent Marketplace.

## Endpoints

- `GET /health` — health check.
- `POST /api/public/demo/sessions` — create a synthetic, time-limited demo session for an allowlisted agent.
- `POST /api/public/demo/messages` — run one of the allowlisted synthetic demo intents; session expires and message count is capped.
- `POST /api/public/agent-enquiries` — validate and persist a custom-agent enquiry with explicit consent.
- `GET /api/admin/agent-enquiries` — token-protected internal enquiry review (optional `?status=new&limit=25`).
- `PATCH /api/admin/agent-enquiries` — token-protected status update (`reviewing`, `quoted`, `closed`).

## Customer billing (Phase 8 — source implementation)

- `GET /api/customer/billing/plans` — active plan catalogue and effective entitlements.
- `GET /api/customer/billing/overview` — tenant-scoped subscription, invoice and payment history, plan changes, plus current UTC-month message usage (`usedMessages`, `reservedMessages`, `monthlyLimit`, `remainingMessages`).
- `POST /api/customer/billing/trial` — owner/admin-only single-use trial start.
- `POST /api/customer/billing/checkout` — intentionally returns `PAYMENT_GATEWAY_NOT_CONFIGURED` until a provider is approved and configured.
- `POST /api/customer/billing/change-plan` — records upgrade/downgrade requests; upgrade activation waits for verified payment.
- `POST /api/customer/billing/cancel` — schedules or reverses cancellation at period end.
- Trusted runtime-only `POST /api/internal/billing/usage/reserve` and `POST /api/internal/billing/usage/settle` endpoints atomically reserve, commit or release monthly message quota. They require `BILLING_INTERNAL_TOKEN` (minimum 32 characters) as a Worker secret and must only be called through a private service binding.

Billing routes require a verified Firebase ID token and active tenant membership. The customer dashboard now renders the monthly message usage object. Live values still require the private Runtime-to-Marketplace service binding and migration 0007. Migrations 0005–0007 are source only until the owner-authorized verification window. No real charges, recurring renewals or invoice issuance are enabled.

## Safety

- No live model is called by the demo endpoints. Responses use synthetic examples only.
- No patient data, real booking, external message or other side effect is handled.
- Demo tokens are returned once and only SHA-256 hashes are stored.
- IP addresses are never stored; a daily salted hash is used for coarse rate limiting.
- Enquiry endpoint is write-only from the public API. No public read/list endpoint exists.
- D1 should be access-restricted to the Worker. Staff review tooling and authenticated admin endpoints are a separate task.
- Enquiries contain personal data. Before production, confirm privacy notice, lawful basis/consent wording, retention/deletion process, access controls, backup policy and incident response.
- Set the real D1 database ID in `wrangler.toml`; do not deploy until security review and explicit approval.

## Internal enquiry review

Set a random admin token of at least 32 characters as a Worker secret; never place it in website/browser configuration:

```sh
npx wrangler secret put ADMIN_API_TOKEN
```

Call admin routes with `Authorization: Bearer <token>` from a trusted server or operator tool only. Do not expose the token to a browser app.

## Local development

```sh
npm install
npm run db:migrate:local
npm run dev
```

Use synthetic data only.


## Phase 11 — Local Business service booking workflow (source implementation)

Tenant-authenticated workspace routes:
- `GET|POST /api/customer/local-business/booking-slots` — list/create tenant-owned service availability slots.
- `PATCH /api/customer/local-business/booking-slots/:id` — open, block or complete a slot (manager only).
- `GET /api/customer/local-business/staff` — list active staff/managers with upcoming slot and current workload counts (manager only).
- `PATCH /api/customer/local-business/booking-slots/:id/assignment` — assign an open slot to an active staff/manager, or pass `{ "staffId": null }` to unassign it. Overlapping assignments are rejected and changes are audited (manager only).
- `GET|POST /api/customer/local-business/bookings` — list booking requests and submit an idempotent request.
- `PATCH /api/customer/local-business/bookings/:id` — manager-only confirm, reject or cancel; pass `{ "slotId": "<replacement-slot-id>" }` to approve a reschedule. Reschedules are audited, queue a customer/staff notification and update the mapped calendar event for already-confirmed bookings.

Public customer AI chat:
- `POST /api/public/local-business/chat/sessions` — creates a short-lived opaque session only for an active tenant with an assigned, enabled Local Business Agent and staff handoff enabled.
- `POST /api/public/local-business/chat/messages` — runs the server-side model and provides read-only service catalogue and future slot lookup tools, plus a booking-request tool. A booking tool call creates a pending request; it does not confirm the booking.
- Website route: `/book/:tenantId`.

Migrations `0023_phase11_local_business_booking_workflow.sql`, `0024_phase11_local_business_notifications_calendar.sql` and `0025_phase11_local_business_reschedule_notifications.sql` create tenant-scoped booking slots, booking requests, encrypted public chat session/transcript storage, durable staff notification outbox records and Google/Outlook calendar sync jobs. Customer name/contact and booking details are bounded; booking requests use tenant-scoped idempotency; staff confirmation is required; audit events are recorded. Public transcripts are encrypted at rest using the existing `PROVIDER_TOKEN_ENCRYPTION_KEY` Worker secret. Public chat also requires the existing `AI_PROVIDER`, `AI_MODEL`, and corresponding `OPENAI_API_KEY` or `GEMINI_API_KEY` secrets. The tenant must have published service catalog records and configured future booking slots.

Booking request, approval, rejection, cancellation and staff-approved reschedule events are queued for the business contact email and connected WhatsApp account. Confirmed/cancelled bookings enqueue Google Calendar and Outlook sync jobs using the existing tenant provider connections. The scheduled provider worker processes these outboxes with bounded retries and idempotent event mappings. Live delivery still requires owner-controlled Resend, WhatsApp and Google/Microsoft OAuth configuration; no external provider is considered connected merely because the code exists.

Implementation boundary: this is source code only. The public booking chat and workspace booking UI are not live until migrations 0023–0024 are applied in an approved environment, the Local Business Agent is assigned/activated/enabled, AI and encryption secrets are configured, provider connections are authorised, and end-to-end checks pass. Public booking requests remain pending until staff approval. Do not apply migrations or deploy without owner approval.

## Customer Workspace (Phase 4)

The customer workspace routes are mounted from `src/customer-workspace.ts` and require a Firebase Authentication ID token in the Bearer header. The Worker verifies the RS256 signature against Google's Secure Token JWK set and validates issuer, audience, expiry and verified email where onboarding/invitations require it.

- `GET /api/customer/auth/session` — verify sign-in and list active tenant memberships.
- `POST /api/customer/onboarding` — create a tenant and owner membership from a verified Firebase account. Clinic AI Agent is assigned only to Clinic/Healthcare business types.
- `GET|PATCH /api/customer/profile` — read/update business profile.
- `GET /api/customer/agents` — list purchased/assigned agents.
- `GET|PATCH /api/customer/agents/:slug/config` — read/save allowlisted configuration for an assigned agent.
- `GET|POST /api/customer/knowledge` — list/upload tenant-private documents. Upload accepts PDF, TXT, MD and DOCX up to 10 MB. Files are stored in R2 under a tenant-scoped object key.
- `GET /api/customer/conversations` — list tenant-scoped conversation summaries.
- `GET /api/customer/usage` — aggregate token/request/cost ledger rows. Values are estimates, not invoices.
- `GET /api/customer/team` — list tenant members.
- `POST /api/customer/team/invitations` — create a 7-day, single-use invitation token.
- `POST /api/customer/team/accept` — accept an invitation using the verified invited email and token.
- `PATCH /api/customer/team/:membershipId` — change a non-owner member role.

### Required setup before customer sign-in can work

1. Create/enable Firebase Authentication (Email/Password) in the Firebase project.
2. Set `FIREBASE_PROJECT_ID` in the Worker vars to the actual Firebase project ID.
3. Set the real D1 database ID in `wrangler.toml` and apply migrations `0001_marketplace.sql` and `0002_customer_workspace.sql`.
4. Create the R2 bucket `bishora-customer-knowledge` and bind it as `KNOWLEDGE_BUCKET`.
5. Set website build variables `VITE_MARKETPLACE_API_URL` and `VITE_FIREBASE_API_KEY`. Firebase Web API keys are public identifiers, not server secrets; restrict the key to the intended domains and APIs.
6. Configure the website's allowed origin in Worker CORS settings.

### Current functional boundaries

- Firebase email/password auth is called from the browser; the website does not store passwords. ID tokens are held in page memory only; refresh requires sign-in again.
- Invitations are created and can be accepted, but outbound email delivery is not integrated. Deliver invitation tokens only through a secure channel to the exact invited email.
- Knowledge files are securely uploaded and metadata is recorded. Automated text extraction, malware scanning, chunking, embeddings and retrieval are not connected; documents remain in `pending` status until that pipeline is implemented.
- Conversation history and usage views are tenant-scoped read models. Runtime ingestion into these tables is not yet connected; empty views are expected until agent traffic is integrated.
- Usage amounts are estimates from the usage ledger, not subscription invoices or payment status.
- Customer API routes are not production-ready until the Firebase project, D1 database, R2 bucket, CORS, privacy/retention and security configuration are supplied and verified.


## Platform Admin API (Phase 5 — in progress)

The privileged platform control plane is separate from customer workspace membership. Admin routes require a valid Firebase ID token and a matching active record in platform_admins (Firebase UID and email). A customer owner/admin role is not sufficient.

Current routes:
- GET /api/platform/admin/session and /overview
- GET /api/platform/admin/tenants?limit=25&offset=0&q=...
- GET|PATCH /api/platform/admin/tenants/:tenantId — detail (members, purchased agents and subscriptions) and audited lifecycle state (active, suspended, closed).
- GET|POST /api/platform/admin/agents/:slug/versions — semantic version history and audited release registration.
- GET /api/platform/admin/agents and POST /api/platform/admin/agents; PATCH /api/platform/admin/agents/:slug for draft/publish/pause/archive; POST /api/platform/admin/agents/:slug/assignments.
- GET /api/platform/admin/plans and PATCH /api/platform/admin/plans — plan metadata and entitlements (no payment processing).
- GET|POST /api/platform/admin/subscriptions and PATCH /api/platform/admin/subscriptions/:id — manual entitlement records only; no payments.
- GET /api/platform/admin/usage and GET|PUT /api/platform/admin/budgets — recorded ledger views and per-tenant monthly budget configuration. Budget enforcement/alerts are not yet connected.
- GET /api/platform/admin/audit — platform audit and already-ingested redacted operational events.
- GET|POST /api/platform/admin/support and PATCH /api/platform/admin/support/:id — support ticket lifecycle and assignment.
- GET|POST /api/platform/admin/support/:ticketId/notes — private platform-admin internal notes.

Database migrations:
- 0003_platform_admin.sql — platform admin, agent catalogue, plans, subscriptions, audit, support and operational-event tables.
- 0004_platform_admin_operations.sql — tenant lifecycle, agent versions and usage budgets.

Apply migrations only in a controlled local/staging environment during the owner-authorized consolidated verification phase. Do not run them in production as part of this implementation pass.

Platform administrator rows must be provisioned out-of-band after verifying the operator's Firebase UID and email. There is deliberately no public admin bootstrap endpoint and no seeded default admin. Keep customer Firebase credentials and all provider secrets out of browser code.

## Platform Admin UI

The restricted BISHORA Platform Admin interface is available at /platform-admin in the web app. It uses Firebase email/password sign-in and then asks the API to validate the identity against the server-side platform_admins table. The UI does not grant roles or provision admins.

Current UI areas: overview, tenant directory/search and detail panel, tenant lifecycle controls, agent catalogue and lifecycle, manual subscriptions, usage ledger, audit/operational logs and support tickets with an internal-note action. Some newly added API controls (plan editing, budget configuration and agent version management) do not yet have complete dashboard forms.

Phase 5 remains in progress and is not production-ready. Firebase/D1/R2 configuration, secure super-admin provisioning, entitlement enforcement, event ingestion, provider cost ingestion, polished admin UX and consolidated security/testing remain outstanding.


## Customer Billing API (Phase 8 — in progress)

Tenant-authenticated billing routes are mounted from `src/billing.ts`:
- `GET /api/customer/billing/plans`
- `GET /api/customer/billing/overview`
- `POST /api/customer/billing/trial`
- `POST /api/customer/billing/checkout` (fails closed until a provider is configured)
- `POST /api/customer/billing/change-plan`
- `POST /api/customer/billing/cancel`
- Trusted internal runtime endpoints (not browser-facing): `POST /api/internal/billing/usage/reserve` atomically reserves one monthly message against the effective plan quota; `POST /api/internal/billing/usage/settle` commits a successful message or releases a failed one. Both require the `BILLING_INTERNAL_TOKEN` Bearer secret (minimum 32 characters). Runtime callers must reuse the same `requestId` for retries and settle every reservation.


Migration `0005_saas_billing.sql` adds trial/period/cancellation fields, invoices, payment attempts, plan-change requests and webhook idempotency storage. It also seeds a Free plan. Migration `0006_trial_uniqueness.sql` adds a database-level one-trial-per-workspace constraint to close concurrent trial-start races. Migrations 0005, 0006 and 0007 are source only and have not been applied. No real payment gateway, recurring charge, invoice generation or provider webhook is active. See `docs/agents-platform/PHASE_8_PROGRESS.md` for the implementation boundary and remaining work.

A five-minute Worker scheduled handler now runs source-level billing housekeeping and restaurant provider delivery: expire elapsed trials, honour period-end cancellations and apply scheduled downgrades at their effective boundary. It does not charge, renew or process payment-provider events. It checks that the billing migration exists before processing. The cron is configured in Wrangler but is not active until an approved deployment. No tests, typechecks, builds or migrations have been run for this change.

### Atomic monthly message quota — source implementation

Migration `0007_atomic_message_quotas.sql` creates monthly usage counters and an idempotent reservation ledger. The trusted internal API uses an atomic D1 upsert so concurrent reservations cannot take the counter above the plan's `monthlyMessages` entitlement. A denied reservation returns HTTP 429. The API fails closed if the plan quota is missing or invalid.

The Marketplace API and Agent Runtime currently use separate D1 bindings. The endpoint is implemented, but the runtime-to-marketplace service binding/caller is not yet connected. Do not mark monthly message quota end-to-end complete until that host integration and tests are in place. Configure `BILLING_INTERNAL_TOKEN` as a Worker secret; never put it in `[vars]`, browser code, or source control.


## Phase 11 — Restaurant provider integrations (source implementation)

Restaurant reservation notifications and calendar synchronization are now implemented as tenant-scoped provider workflows.

- Migration `0017_phase11_restaurant_notification_outbox.sql` creates the durable email/WhatsApp outbox.
- Migration `0018_phase11_restaurant_provider_integrations.sql` creates encrypted tenant provider connections, single-use OAuth state, calendar sync jobs and external event mappings.
- `src/restaurant-integrations.ts` implements Resend email, Meta WhatsApp Cloud API, Google Calendar OAuth/API, Microsoft Graph OAuth/API, AES-GCM token storage, retry/backoff and blocked-job recovery.
- `src/restaurant-reservations.ts` enqueues notifications on request/status changes and calendar sync jobs on confirmation/rejection/cancellation.
- `src/index.ts` runs the provider worker from the scheduled handler. Wrangler cron is configured for every five minutes.
- `src/customer-workspace.ts` exposes authenticated tenant integration management routes.
- `src/pages/CustomerDashboard.tsx` provides Google/Outlook connect controls, WhatsApp token connection and provider status.

Workspace integration routes:
- `GET /api/customer/integrations`
- `POST /api/customer/integrations/google_calendar/connect`
- `POST /api/customer/integrations/microsoft_calendar/connect`
- `POST /api/customer/integrations/whatsapp`
- `DELETE /api/customer/integrations/:provider`
- OAuth callback: `GET /api/integrations/oauth/callback`

Required server-side configuration and WhatsApp template contract are documented in `docs/agents-platform/PHASE_11_RESTAURANT_PROVIDER_SETUP.md`. Configure provider secrets as Worker secrets; do not commit them or place them in browser code.

Implementation boundary: provider credentials, OAuth application registration, Meta template approval, customer consent, migrations, deployment and live provider delivery are environment/owner operations. No provider is connected by code changes alone. The migration files have not been applied, no production data was changed, and no tests/typechecks/builds were run during this implementation pass.


## Phase 11 — E-commerce order / return workflow (source implementation)

The Shopify-backed workflow is tenant-scoped and is mounted from `src/ecommerce-integrations.ts`.

- Migration `0019_phase11_ecommerce_order_return_workflow.sql` creates encrypted store connections, return requests and idempotent external-action records.
- Store setup verifies the Shopify Admin API token and required scopes before saving it encrypted with AES-GCM.
- Product search, verified order lookup (order number + customer email + shipping postal code), order status, fulfillment tracking and provider ETA are implemented.
- Cancellation is restricted to active unfulfilled orders, requires explicit confirmation and an idempotency key, and asks Shopify to notify the customer.
- Return eligibility checks fulfilled status, selected line items, fulfilled quantities and Shopify refundable quantities. Return requests persist in the tenant database and require staff approval.
- Staff can approve/reject, create the Shopify return, and create a refund against the original successful Shopify sale transaction. Missing refund values or payment transaction fail closed.
- Customer workspace UI includes Shopify connection, order lookup, tracking, cancellation, return creation and staff return/refund inbox.
- Return request, review, submission, refund and cancellation milestones enter a durable tenant-scoped email/WhatsApp outbox. Customer contact values are encrypted; the five-minute Worker delivers via Resend and the connected Meta WhatsApp Cloud API template.
- Required setup is documented in `docs/agents-platform/PHASE_11_ECOMMERCE_ORDER_RETURN_SETUP.md`.

Routes:
- `GET|POST|DELETE /api/customer/ecommerce/store`
- `POST /api/customer/ecommerce/products/search`
- `POST /api/customer/ecommerce/orders/lookup`
- `POST /api/customer/ecommerce/orders/:shopifyOrderGid/cancel`
- `GET|POST /api/customer/ecommerce/returns`
- `PATCH /api/customer/ecommerce/returns/:returnId`
- `POST /api/customer/ecommerce/returns/:returnId/submit`
- `POST /api/customer/ecommerce/returns/:returnId/refund`

Required Shopify custom-app scopes: `read_products`, `read_orders`, `write_orders`, `read_returns`, `write_returns`. Configure the existing Resend and WhatsApp Worker secrets/templates to deliver the E-commerce notification outbox. Set `PROVIDER_TOKEN_ENCRYPTION_KEY` as a Worker secret (32+ characters). `SHOPIFY_API_VERSION` defaults to `2026-10`.

Implementation boundary: Shopify credentials, merchant installation/consent, D1 migration, live provider calls, deployment and production enablement remain owner/environment steps. No store is connected, no migration has been applied, and no tests/typechecks/builds were run. The overall public customer chat/model runtime is still a separate platform wiring task; return status notifications beyond Shopify's native cancellation/refund notifications are not yet integrated.


## Phase 11 — WooCommerce and Shopify webhook extensions

Migration `0020_phase11_ecommerce_provider_extensions.sql` adds encrypted WooCommerce REST API credentials, a verified webhook event inbox and an idempotent WooCommerce order-cancellation ledger.

WooCommerce source routes are mounted in the authenticated customer workspace:
- `GET|POST|DELETE /api/customer/ecommerce/woocommerce/store`
- `POST /api/customer/ecommerce/woocommerce/products/search`
- `POST /api/customer/ecommerce/woocommerce/orders/lookup`
- `POST /api/customer/ecommerce/woocommerce/orders/:id/cancel`

WooCommerce credentials use the existing `PROVIDER_TOKEN_ENCRYPTION_KEY` Worker secret. Order lookup requires the order ID, billing email and billing postcode. Cancellation is manager-only, requires explicit confirmation and an idempotency key, and only accepts pending/processing/on-hold orders. WooCommerce return/refund parity and WooCommerce webhooks are not implemented.

Shopify signed webhook intake is available at `POST /api/webhooks/shopify`. Set `SHOPIFY_WEBHOOK_SECRET` as a Worker secret. The handler validates the raw-body HMAC, maps the shop to an active tenant and stores duplicate-safe event records. It does not yet process webhook payloads into order read models or customer notifications.

See `docs/agents-platform/PHASE_11_ECOMMERCE_PROVIDER_EXTENSIONS.md` and the superseding audit section in `PHASE_11_ECOMMERCE_PROGRESS.md`. These remain source-only changes until approved migrations, provider credentials and consolidated verification are completed.


### WooCommerce return, refund and signed webhook extensions

Migration `0021_phase11_woocommerce_returns.sql` adds tenant-scoped WooCommerce return requests and refund action records, plus an encrypted per-store webhook signing secret.

The WooCommerce connection endpoint accepts an optional `webhookSecret` (stored encrypted using `PROVIDER_TOKEN_ENCRYPTION_KEY`). Configure the WooCommerce webhook delivery URL as `POST /api/webhooks/woocommerce`, with the same secret in WooCommerce. Supported signed topics are `order.created`, `order.updated` and `order.deleted`; raw-body HMAC-SHA256 is verified before duplicate-safe event persistence.

Authenticated workspace return endpoints:
- `POST /api/customer/ecommerce/woocommerce/returns` — verifies order ID, billing email and billing postcode, then persists selected eligible line items as a request for staff review.
- `GET /api/customer/ecommerce/woocommerce/returns?status=requested` — lists tenant-scoped requests.
- `PATCH /api/customer/ecommerce/woocommerce/returns/:id` — manager approval/rejection.
- `POST /api/customer/ecommerce/woocommerce/returns/:id/refund` — manager-only refund after approval, with an idempotency key.

Refund execution is a real WooCommerce REST mutation when connected credentials permit it; do not invoke until a manager has reviewed the request and the consolidated verification pass is complete. WooCommerce webhook event processing into live order read models/notifications remains pending; signed event intake and persistence are implemented.


### Public E-commerce AI chat and additional store adapters

Migration `0022_phase11_ecommerce_runtime_and_adapters.sql` adds tenant-scoped order projections, encrypted public chat transcripts/session tokens and encrypted Magento, BigCommerce and custom-store credentials. It also adds bounded retry metadata to the verified webhook inbox.

Public customer chat:
- `POST /api/public/ecommerce/chat/sessions` with `{ "tenantId": "<active tenant id>" }` creates a short-lived opaque session only when the tenant has an active E-commerce Support Agent assignment and has enabled it with staff handoff.
- `POST /api/public/ecommerce/chat/messages` with `{ "sessionId": "...", "token": "...", "message": "..." }` invokes the server-side Agent Runtime. The transcript is encrypted at rest.
- Configure Worker secrets `PROVIDER_TOKEN_ENCRYPTION_KEY`, `AI_PROVIDER` (`openai` or `gemini`), `AI_MODEL`, and the matching `OPENAI_API_KEY` or `GEMINI_API_KEY`. No provider key is returned to the browser.
- The runtime exposes a verified order-status tool for connected Shopify/WooCommerce and configured Magento/BigCommerce/custom adapters. Cancellation, return, refund and disputes are captured as tenant-scoped staff-handoff requests; the public AI never performs a refund or cancellation.

Additional provider adapters (workspace manager only):
- `GET /api/customer/ecommerce/adapters`
- `POST /api/customer/ecommerce/adapters/magento`, `/bigcommerce`, or `/custom` with `baseUrl`, `accessToken`, and `storeHash` for BigCommerce.
- `DELETE /api/customer/ecommerce/adapters/{provider}`
- `POST /api/customer/ecommerce/adapters/{provider}/products/search`
- `POST /api/customer/ecommerce/adapters/{provider}/orders/lookup` with order ID, billing email and postcode.

Magento uses the Magento REST `/rest/V1` contract. BigCommerce uses the v2/v3 REST API with the store hash. The custom adapter expects the documented BISHORA-compatible `/health`, `/products?search=` and `/orders/{id}` endpoints. Provider-specific credentials are encrypted at rest; all calls reject redirects and require HTTPS.

Verified Shopify and WooCommerce webhook inbox events are processed by the scheduled worker into tenant-scoped order snapshots. Cancellation events enqueue customer notifications into the existing email/WhatsApp outbox. Processing retries are bounded (8 attempts) and retain only a safe error code. The scheduled worker then delivers queued notifications when the relevant provider configuration is available.

These are source-code implementations only. Apply migration 0022, configure owner-controlled secrets, connect real stores and verify the custom adapter contract during the consolidated test/approval window. No live store, refund, notification or production database action is performed by these source changes.


The public storefront-facing React chat page is available at `/store-support/{tenantId}`. It starts a secure session against the public chat API and keeps the session token in page memory; mount/link this route using the active tenant ID supplied by the workspace/store setup. The page does not expose provider credentials or perform direct order mutations.
