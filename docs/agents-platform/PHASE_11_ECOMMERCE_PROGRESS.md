# Phase 11 — E-commerce Order / Return Workflow Progress

Status as of 2026-12-29. Source implementation only; verification is intentionally pending.

## A. Store and Product Integration

| # | Work item | Source status | Notes |
|---|---|---|---|
| A1 | Store API connection | Implemented | Shopify custom-app Admin token; store identity verified |
| A2 | Product catalog connection | Implemented | Live Shopify product catalog read |
| A3 | Product search API | Implemented | Tenant-authenticated search route |
| A4 | Product details | Implemented | Search returns description, category, vendor, variants, SKU, price, availability, image and product URL |
| A5 | Customer / order verification | Implemented | Order name + email + shipping postal code must match Shopify |

## B. Order Management

| # | Work item | Source status | Notes |
|---|---|---|---|
| B1 | Customer order lookup | Implemented | Live Shopify Admin GraphQL lookup |
| B2 | Real-time order status | Implemented | Read from Shopify at lookup time |
| B3 | Order details | Implemented | Items, quantity, payment and fulfillment status, total |
| B4 | Delivery tracking | Implemented | Carrier, tracking number/link and Shopify ETA when present |
| B5 | Order cancellation | Implemented | Active unfulfilled orders only; explicit confirmation, manager permission and idempotency |

## C. Return and Refund Management

| # | Work item | Source status | Notes |
|---|---|---|---|
| C1 | Return eligibility | Implemented | Checks fulfilled/active order, refundable quantity and fulfillment-line quantities; Shopify remains final authority |
| C2 | Return request creation | Implemented | Tenant-persisted, idempotent, customer contact encrypted |
| C3 | Return approval / rejection | Implemented | Manager-only workspace actions |
| C4 | Refund integration | Implemented | Shopify refundCreate against the original successful sale transaction; fails closed when amount/transaction cannot be verified |
| C5 | Audit logging | Implemented | Order cancellation, return request/review/submission and refund events |

## Customer support and staff workflow

| Work item | Source status | Notes |
|---|---|---|
| Live Shopify product search in workspace | Implemented | Search form and result cards |
| Verified order lookup in workspace | Implemented | Requires order number, email and postal code |
| Customer cancellation action | Implemented | Confirmation prompt and server-side eligibility guard |
| Return request inbox | Implemented | Manager approve/reject controls |
| Submit approved return to Shopify | Implemented | Uses Shopify returnCreate and provider idempotency |
| Issue refund | Implemented | Explicit confirmation and original gateway transaction |
| Customer email notifications | Implemented in source | Durable outbox + Resend adapter |
| Customer WhatsApp notifications | Implemented in source | Durable outbox + tenant Meta Cloud API connection + approved template |
| Notification retries / blocked recovery | Implemented in source | Scheduled Worker, retry/backoff and blocked status |
| Tenant isolation / encrypted credentials and contact data | Implemented in source | Tenant-scoped D1, AES-GCM encrypted tokens/contact fields |
| AI customer chat / model tool wiring | Pending platform item 9 | Operational agent definitions remain disabled/tool-free until overall model runtime wiring and enable enforcement are completed |
| Public customer portal / customer OTP | Pending | Current operator UI uses authenticated workspace and order/email/postal-code verification |
| Non-Shopify adapters (WooCommerce, Magento, custom REST) | Pending | Current provider implementation is Shopify-specific |
| Shopify webhooks / push order-status events | Pending | Status/tracking is fetched live when requested; no webhook subscription/push workflow yet |

## Required owner / environment setup

- Create and install a Shopify custom app with `read_products`, `read_orders`, `write_orders`, `read_returns`, `write_returns` scopes.
- Set `PROVIDER_TOKEN_ENCRYPTION_KEY` as a Worker secret (32+ characters).
- Configure Resend `RESEND_API_KEY` and `EMAIL_FROM`.
- Connect the tenant's WhatsApp Cloud API and set the approved `WHATSAPP_TEMPLATE_NAME` and `WHATSAPP_TEMPLATE_LANGUAGE`. The configured template must match the four body parameters used by the worker.
- Connect a development Shopify store in the workspace.
- Apply migration `0019_phase11_ecommerce_order_return_workflow.sql` only after owner approval and in the authorised test environment.

## Explicitly not performed

- No typecheck, automated tests, build, migration, deployment or live provider request.
- No Shopify merchant token was supplied or stored.
- No production database was modified.
- No changes were made to `main`; work remains on `feat/bishora-agent-app`.

## Completion gate

The E-commerce source implementation is in place. Mark the workflow operational only after the consolidated six-agent test pass, a development-store end-to-end run, provider notification verification, migration review and the overall model-runtime/customer-chat wiring.


---

## Superseding implementation audit — 2026-12-29

This section supersedes any broader completion wording above. It distinguishes source code from verified operational integrations.

### Additional source work added after the initial Shopify workflow

- Added migration `0020_phase11_ecommerce_provider_extensions.sql` for WooCommerce encrypted credentials, a webhook event inbox and idempotent WooCommerce cancellation records.
- Added `src/woocommerce-integrations.ts` with manager-only WooCommerce connection/disconnection, HTTPS URL validation, encrypted REST credentials, live product search, order lookup verified against billing email + postcode, and guarded/idempotent cancellation.
- Mounted the WooCommerce routes in the authenticated customer workspace.
- Added WooCommerce connection and order verification/cancellation controls to the customer dashboard.
- Added Shopify webhook ingestion at `POST /api/webhooks/shopify`. It verifies HMAC-SHA256 over the raw body, maps the Shopify shop domain to a connected tenant and stores duplicate-safe webhook events.
- Added `PHASE_11_ECOMMERCE_PROVIDER_EXTENSIONS.md` documenting provider setup and boundaries.

### Corrected final source-status matrix

| Area | Source status | Operational status |
|---|---|---|
| Shopify product catalog/search | Implemented | Needs credentials + verification |
| Shopify order lookup/status/tracking | Implemented | Needs credentials + verification |
| Shopify cancellation | Implemented | Needs credentials + verification |
| Shopify return request/approval/submission | Implemented | Needs credentials + verification |
| Shopify refund mutation | Implemented | Needs credentials + verification |
| Shopify email/WhatsApp outbox | Implemented | Needs secrets, template approval + delivery verification |
| Shopify signed webhook intake | Implemented | Needs signing secret, migration + tests |
| Shopify webhook event processing / order read-model updates | Pending | Not operational |
| WooCommerce encrypted connection | Implemented | Needs merchant REST keys + migration |
| WooCommerce product search | Implemented | Needs merchant REST keys + verification |
| WooCommerce verified order lookup | Implemented | Needs merchant REST keys + verification |
| WooCommerce guarded cancellation | Implemented | Needs merchant REST keys + verification |
| WooCommerce return approval / refund API | Pending | Not implemented |
| WooCommerce webhook intake / processing | Pending | Not implemented |
| Other commerce platforms (Magento, BigCommerce, custom) | Pending | Not implemented |
| Public customer chat UI + public session API | Pending | Not implemented for E-commerce |
| E-commerce chat-to-model runtime composition | Pending | Runtime library exists, host composition is not wired |
| Agent tool registry for safe order/product/return actions | Pending | Not wired to public model runtime |
| End-to-end staff handoff from public chat | Pending | Authenticated workflow foundation exists; public chat handoff is not wired |
| Automated tests, typecheck, build and migration verification | Pending by owner instruction | Not run |

### External prerequisites

- Owner-managed Shopify app credentials and approved API scopes.
- WooCommerce store URL and dedicated Read/Write REST API keys.
- Worker secret `PROVIDER_TOKEN_ENCRYPTION_KEY`.
- Worker secret `SHOPIFY_WEBHOOK_SECRET`.
- Resend API key and verified sender.
- Connected Meta WhatsApp Cloud API number, token and approved template.
- Approved model provider secret, model catalogue, tenant policy, pricing and budget configuration.
- Approved customer-facing chat origin, privacy notice, consent/retention and abuse controls.
- Local/staging database migration and consolidated tests before production rollout.

### No-go items

Do not mark E-commerce Agent as fully operational or enable public write actions until public chat/model runtime, tool authorization, WooCommerce return/refund parity, webhook event processing, provider credentials, migrations and consolidated tests are complete.


## Superseding addendum — WooCommerce return/refund and webhook source

- WooCommerce return intake with live order ownership verification: source implemented.
- WooCommerce return list and status filtering: source implemented.
- Manager approval/rejection: source implemented.
- Manager-only WooCommerce refund mutation after approval, with idempotency records: source implemented.
- WooCommerce webhook secret encrypted per store: source implemented.
- Signed WooCommerce webhook intake for order created/updated/deleted: source implemented.
- WooCommerce webhook processing into order read models and customer notifications: pending.
- Public E-commerce customer chat and model runtime composition: pending.
- Magento/BigCommerce/custom adapters: pending.
- Migrations 0019–0021 and consolidated testing: pending; do not apply or test until the owner-requested combined verification window.


## 29 December 2026 source-development status update

Implemented source: webhook processing and order projections; bounded retries; public e-commerce AI chat with encrypted transcripts; server-side Agent Runtime wiring; verified multi-provider order-status tool; staff handoff for cancellation/return/refund requests; Magento, BigCommerce and custom-store adapter connection/product/order APIs; migration 0022; docs and route mounting.

Pending: owner secrets and real store credentials, provider/WhatsApp/Resend live setup, migrations 0019–0022, custom API contract confirmation, consolidated automated and end-to-end testing, production approval and deployment. No tests or production actions were performed.

- Public chat frontend is now present at `/store-support/{tenantId}` and connected to the public session/message API through the marketplace API client.
