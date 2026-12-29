# Phase 11 — E-commerce Order / Return Workflow

## Implemented source scope

The E-commerce workflow is a tenant-scoped Shopify Admin API adapter. It is not a generic adapter for every commerce platform.

- Shopify store connection is verified against the Admin GraphQL API and the actual Admin API scopes are checked before the store is enabled.
- Store Admin API tokens are encrypted with AES-GCM using the Worker secret `PROVIDER_TOKEN_ENCRYPTION_KEY`; the token is never returned to the dashboard.
- Product search reads live Shopify products, variants, prices and storefront URLs.
- Order lookup matches the Shopify order name, customer email and shipping postal code before returning order details.
- Fulfillment tracking carrier, tracking URL and provider-estimated delivery date are returned when Shopify has them.
- Cancellation is restricted to unfulfilled active orders, requires explicit customer confirmation, uses an idempotency key, and asks Shopify to notify the customer.
- Return requests validate the order, fulfilled status, selected line item, fulfilled quantity and Shopify refundable quantity. Requests are persisted in the tenant database and require staff approval.
- Staff can approve/reject, submit an approved return to Shopify, and issue a refund against the original successful Shopify sale transaction.
- Refunds use discounted unit prices for the selected returned items and the original payment gateway transaction. If Shopify cannot provide a safe amount or original sale transaction, the operation fails closed.
- Request, review, cancellation and refund actions are audited. Store records and return inbox reads are tenant-scoped.
- Return request, approval/rejection, submission, refund and cancellation milestones are queued to a durable email/WhatsApp outbox. Customer contact values are AES-GCM encrypted at rest. The scheduled worker delivers email through Resend and WhatsApp through the connected Meta Cloud API using the approved template.
- Dashboard includes store connection, verified order lookup, tracking, cancellation, return request and staff approval/refund controls.

## API routes

All routes require a verified Firebase ID token and active workspace membership. Store configuration, cancellation, return review, return submission and refund actions require manager-level workspace role where indicated.

- `GET /api/customer/ecommerce/store`
- `POST /api/customer/ecommerce/store` — manager; `shopDomain`, `adminApiToken`, optional `apiVersion`
- `DELETE /api/customer/ecommerce/store` — manager
- `POST /api/customer/ecommerce/products/search` — body: `{ "query": "..." }`
- `POST /api/customer/ecommerce/orders/lookup` — body: `{ "orderName": "#1001", "email": "...", "postalCode": "..." }`
- `POST /api/customer/ecommerce/orders/:shopifyOrderGid/cancel` — explicit `confirm: true`, order name, email, postal code and idempotency key
- `GET /api/customer/ecommerce/returns`
- `POST /api/customer/ecommerce/returns` — verified order, postal code, reason, line item IDs/quantities and idempotency key
- `PATCH /api/customer/ecommerce/returns/:returnId` — manager; `approved` or `rejected`
- `POST /api/customer/ecommerce/returns/:returnId/submit` — manager; creates the Shopify return after approval
- `POST /api/customer/ecommerce/returns/:returnId/refund` — manager; creates the Shopify refund using the original sale transaction

## Required Shopify setup

Create a Shopify custom app in the merchant's Shopify Admin and grant only the scopes required by the enabled features:

- `read_products`
- `read_orders`
- `write_orders`
- `read_returns`
- `write_returns`

Install the app and provide its Admin API access token through the authenticated workspace dashboard. Use the store's canonical `*.myshopify.com` domain. The connection endpoint checks the token against Shopify and verifies the granted scopes.

Set the Worker secret:

```sh
npx wrangler secret put PROVIDER_TOKEN_ENCRYPTION_KEY
```

Use a randomly generated secret of at least 32 characters. Do not commit it, add it to `wrangler.toml`, send it in chat, or expose it to browser code. `SHOPIFY_API_VERSION` defaults to `2025-10` and can be changed through Worker configuration after compatibility review.

## Important operational boundaries

- Migration `0019_phase11_ecommerce_order_return_workflow.sql` is source only and has not been applied to local, staging or production D1.
- No Shopify store is connected yet; no merchant token was supplied.
- No live product, order, cancellation, return or refund request has been made.
- Shopify store policy and Shopify's own eligibility validation remain authoritative. This workflow intentionally requires staff approval before creating a return.
- Email delivery requires the existing `RESEND_API_KEY` and `EMAIL_FROM` Worker secrets/vars. WhatsApp delivery requires the tenant WhatsApp connection, `WHATSAPP_TEMPLATE_NAME`, language and an approved four-parameter body template. The worker retries transient failures and leaves missing configuration blocked.
- The dashboard uses workspace authentication for its operator workflows. A public unauthenticated end-customer chat endpoint and customer OTP delivery are not part of this change; the overall model runtime / customer chat wiring remains a separate platform task.
- Shopify built-in notifications are requested for cancellation/refund, and BISHORA email/WhatsApp notifications are queued for each return lifecycle milestone.
- Delivery ETA is only shown when Shopify supplies an estimated delivery date. No carrier-specific prediction is fabricated.
- This implementation has not been tested, typechecked, built, migrated or deployed. Perform the consolidated test pass with synthetic Shopify fixtures and a development store before enabling real merchants.
- Never use production customer data for first verification. Do not run the migration or deploy without the owner's explicit approval.

## Rollback

Disconnect the store in the workspace to revoke BISHORA's stored credential. For a schema rollback, first confirm no return/action records need retention, export required audit records, then prepare a separately reviewed forward migration. Do not manually delete production tables.
