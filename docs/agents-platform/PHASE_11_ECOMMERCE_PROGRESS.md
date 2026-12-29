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
