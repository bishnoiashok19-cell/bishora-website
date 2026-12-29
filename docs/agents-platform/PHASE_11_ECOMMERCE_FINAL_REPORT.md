# Phase 11 — Item 5: E-commerce Order / Return Workflow
## Consolidated implementation report — 29 December 2026

Branch: `feat/bishora-agent-app`
Latest source commit at report time: `0af0906d297831a5ed55baf4f24ed80b1efacf3e`
Main branch was not modified or merged.

## Work present in source

### Shopify
- Encrypted tenant store connection and Admin API scope verification.
- Product search and product details.
- Customer order lookup verified by order name, email and shipping postal code.
- Live order/payment/fulfillment status, carrier tracking and provider ETA when supplied.
- Guarded customer-confirmed cancellation for eligible unfulfilled orders.
- Tenant-persisted return requests, duplicate protection and manager approval/rejection.
- Shopify return submission and refund mutation against the original successful sale transaction.
- Durable email/WhatsApp notification outbox and scheduled retry worker.
- Signed webhook intake with bounded raw request body, HMAC-SHA256 verification, tenant mapping and duplicate-safe event persistence.

### WooCommerce
- Encrypted tenant credentials and authenticated workspace connect/disconnect controls.
- Live product search.
- Order lookup verified by order ID, billing email and billing postcode.
- Manager-only, explicit-confirmation cancellation for eligible pending/processing/on-hold orders, with idempotency ledger.
- Customer Dashboard connection and order lookup/cancel UI.

### Security / data
- Tenant-scoped provider connections.
- AES-GCM credential encryption via Worker secret.
- Manager checks for store configuration and cancellation.
- Customer order verification.
- Idempotency record for WooCommerce cancellation.
- Shopify webhook signature validation and event de-duplication.

## Accurate remaining work

| Item | Status | Why it remains |
|---|---|---|
| Shopify real store credentials and connection | Owner setup | Merchant must provide/install the Shopify custom app and required scopes |
| WooCommerce real store credentials and connection | Owner setup | Store owner must create dedicated Read/Write REST API keys |
| Provider encryption key | Owner setup | Worker secret `PROVIDER_TOKEN_ENCRYPTION_KEY` required |
| Shopify webhook signing secret + subscriptions | Owner setup | `SHOPIFY_WEBHOOK_SECRET` and merchant webhook configuration required |
| Shopify webhook event processing | Pending code | Events are verified and stored; event-specific read-model updates/notifications are not wired |
| WooCommerce returns and refund processing | Pending code | Only connection, product search, verified order lookup and guarded cancellation exist |
| WooCommerce webhooks | Pending code | Not implemented |
| Magento / BigCommerce / other platform adapters | Pending code | Not implemented |
| Public E-commerce customer chat | Pending code | No public E-commerce chat session/widget/API has been mounted |
| E-commerce chat to live model runtime | Pending code/config | Provider-neutral runtime and model adapters exist, but Marketplace host composition, tenant model policy, pricing, prompt and tool registry are not wired for E-commerce |
| Customer chat order/return tools | Pending code | Public model tool calls must be wired to verified order APIs and approval-gated actions |
| Public chat staff handoff | Pending code | Authenticated staff workflows exist, but public E-commerce chat handoff is not connected |
| Resend / WhatsApp live delivery | Owner setup + verification | Credentials, connected WhatsApp number, approved template and consent required |
| Migrations 0019 and 0020 | Pending owner-authorized migration | Not applied to local, staging or production |
| Consolidated tests / typecheck / build | Pending | Not manually run in this implementation pass, per instruction to test all agents together |

## Environment configuration required

Worker secrets (never commit these):
- `PROVIDER_TOKEN_ENCRYPTION_KEY` — at least 32 characters.
- `SHOPIFY_WEBHOOK_SECRET` — Shopify app webhook signing secret.
- `RESEND_API_KEY` and `EMAIL_FROM`.
- WhatsApp provider connection/token and approved template configuration.
- Model provider key (for example OpenAI or Gemini) and approved tenant model policy/pricing in the runtime host.

Merchant-provided configuration:
- Shopify shop domain, Admin API token and scopes: `read_products`, `read_orders`, `write_orders`, `read_returns`, `write_returns`.
- WooCommerce HTTPS store URL and dedicated REST API consumer key/secret with Read/Write permissions.

## Verification state

- No production database migration was applied.
- No production deployment was made.
- No real Shopify/WooCommerce order was read, cancelled or refunded.
- No real customer email or WhatsApp notification was sent.
- No local tests/typecheck/build were manually run.
- A GitHub Actions CI run was automatically queued by the branch push; it must be checked as part of the consolidated verification pass.

## Release decision

**Do not mark item 5 fully operational yet.** The source now contains a Shopify workflow, a partial WooCommerce adapter and signed Shopify webhook intake. Public customer AI chat/runtime integration, WooCommerce return/refund parity, webhook event processing, other platform adapters, owner credentials, migrations and consolidated verification remain before the full E-commerce Agent can be enabled safely.


---

## Superseding addendum — 29 December 2026

The following additional source implementation has since been committed to the same feature branch:

### WooCommerce return / refund
- Added migration `0021_phase11_woocommerce_returns.sql`.
- Added verified customer return intake requiring order ID, billing email and billing postcode.
- Validates requested line items and quantities against the live WooCommerce order before persisting a tenant-scoped return request.
- Added staff-visible return list with status filtering.
- Added manager approval/rejection with audit events.
- Added manager-only WooCommerce refund mutation after approval, with an idempotency ledger and stored provider refund ID.
- Refunds are not to be exercised against a real store until the consolidated tests and merchant verification pass.

### WooCommerce signed webhooks
- Added encrypted per-store webhook signing secret to migration 0021 and the connection API.
- Added `POST /api/webhooks/woocommerce` with bounded raw-body intake, HMAC-SHA256 verification, tenant mapping and duplicate-safe event persistence.
- Supported topics: `order.created`, `order.updated`, `order.deleted`.
- Webhook event processing into order read models and customer notifications remains pending; intake and persistence are implemented.

### Updated release status
| Area | Status |
|---|---|
| Shopify core product/order/cancel/return/refund source | Implemented; real credentials and live verification pending |
| Shopify signed webhook intake | Implemented; event processing pending |
| WooCommerce connect/product/order/cancel | Implemented; real credentials and live verification pending |
| WooCommerce return request/manager review/refund source | Implemented; migration and real-provider verification pending |
| WooCommerce signed webhook intake | Implemented; event processing pending |
| Magento / BigCommerce / custom platform adapters | Pending |
| Public E-commerce AI chat UI and public session API | Pending |
| E-commerce host wiring to model runtime, tenant policy, pricing and safe tool registry | Pending |
| AI chat tools for verified order status, cancellation, return and staff handoff | Pending |
| Live Resend and WhatsApp configuration / delivery | Owner credentials and approval pending |
| Migrations 0019–0021 | Not applied |
| Consolidated six-agent tests, typecheck and build | Pending by owner instruction |

No production migration, deployment, live refund, or production provider action was performed. The feature branch remains separate; do not merge into `main` before consolidated verification and owner review.


## Superseding source-development addendum — 29 December 2026

### Work completed in source (not yet tested)
- Added scheduled Shopify and WooCommerce webhook event processing into tenant-scoped order snapshots.
- Added cancellation notification enqueueing to the existing email/WhatsApp outbox.
- Added bounded webhook retries (maximum eight attempts) with safe error codes.
- Added public E-commerce AI chat session and message APIs, opaque session tokens, expiry/limits and encrypted transcript persistence.
- Wired the existing server-side Agent Runtime to OpenAI or Gemini through owner-configured Worker secrets.
- Added a verified order-status tool for Shopify, WooCommerce, Magento, BigCommerce and the BISHORA custom-store contract.
- Added AI staff-handoff tool for cancellation, return, refund and other support requests. These requests are persisted and handed to staff; public AI does not execute destructive order mutations or refunds.
- Added tenant-scoped encrypted Magento, BigCommerce and custom-store connection records and manager-only connection, product-search and verified order-lookup APIs.
- Mounted the new public chat and additional adapter routes in the marketplace API/customer workspace.
- Added migration `0022_phase11_ecommerce_runtime_and_adapters.sql` and updated setup documentation.

### Still requires owner action / live configuration
- Apply migrations 0019–0022 during the approved migration window.
- Configure `PROVIDER_TOKEN_ENCRYPTION_KEY`, `AI_PROVIDER`, `AI_MODEL`, and the selected model provider key.
- Supply and connect real Shopify, WooCommerce, Magento, BigCommerce or custom-store credentials.
- Configure approved Resend and WhatsApp credentials/templates and verify live delivery.
- Confirm the custom-store API contract and production domain allowlist.
- Run the consolidated typecheck, automated tests, integration tests and six-agent end-to-end suite.
- Review and approve production migration/deployment.

### Explicit release caveat
This addendum records source changes only. No automated or manual tests were run by instruction; no production migration, live store mutation, refund, message delivery or deployment was performed. Do not label this item production-complete until consolidated verification and owner approvals pass.

- Added a React public customer support chat page at `/store-support/{tenantId}` and mounted its route in the main application. It creates a tenant-enabled chat session and supports message exchange, loading/error states and explicit staff-handoff messaging.

- Security hardening follow-up: raw Shopify and WooCommerce webhook payloads are now encrypted at rest before inbox persistence; encrypted payload size is bounded to fit the D1 schema. Adapter connect/disconnect operations write tenant-scoped audit events.
