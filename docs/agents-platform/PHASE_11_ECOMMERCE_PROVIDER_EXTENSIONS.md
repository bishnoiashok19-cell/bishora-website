# Phase 11 — E-commerce provider extension setup

Status: source implementation only. No store has been connected and no migration has been applied.

## WooCommerce

Migration: `apps/marketplace-api/migrations/0020_phase11_ecommerce_provider_extensions.sql`.

Authenticated manager routes:
- `GET /api/customer/ecommerce/woocommerce/store`
- `POST /api/customer/ecommerce/woocommerce/store`
- `DELETE /api/customer/ecommerce/woocommerce/store`
- `POST /api/customer/ecommerce/woocommerce/products/search`
- `POST /api/customer/ecommerce/woocommerce/orders/lookup`
- `POST /api/customer/ecommerce/woocommerce/orders/:id/cancel`

Connection requires the HTTPS store URL, WooCommerce REST API consumer key and consumer secret. Create a dedicated WooCommerce REST API key for the BISHORA integration with Read/Write permissions. Credentials are encrypted using the existing `PROVIDER_TOKEN_ENCRYPTION_KEY` Worker secret. Never put keys in website build variables, source control, logs or support messages.

Order lookup requires exact order ID, billing email and billing postcode to match the store response. Cancellation is restricted to pending, processing or on-hold orders, requires explicit customer confirmation and an idempotency key, and is manager-only.

Current WooCommerce boundary:
- Product search, verified order lookup and guarded cancellation are implemented in source.
- WooCommerce return creation, return approval/rejection and refund processing are not implemented. Do not use Shopify return/refund endpoints for WooCommerce.
- WooCommerce webhook signature verification and asynchronous webhook processing are not implemented yet.
- This first adapter is not a complete WooCommerce parity implementation.

## Shopify webhooks

Set `SHOPIFY_WEBHOOK_SECRET` as a Worker secret using the app's webhook signing secret. Do not commit it to Wrangler vars. Configure Shopify to send the supported order topics to:

`POST https://<marketplace-api-host>/api/webhooks/shopify`

Supported topics accepted into the signed inbox:
- `orders/created`
- `orders/updated`
- `orders/cancelled`
- `orders/fulfilled`
- `orders/paid`
- `orders/partially_fulfilled`

The handler verifies Shopify's HMAC-SHA256 against the raw request body, maps the shop domain to an active tenant connection, bounds payload size and stores a duplicate-safe event record. It does not yet apply webhook payloads to customer order read models or trigger event-specific customer notifications. Keep live webhook subscriptions disabled until the migration is applied and the consolidated webhook tests pass.

## Migrations and release safety

- Apply migrations 0019 and 0020 only in an approved local/staging environment first.
- Never apply these migrations to production as part of this source-only change.
- Configure the provider token encryption key before attempting a store connection.
- Run the full six-agent verification plan before enabling any public-facing action.
- No test, typecheck, build, migration, deployment or live provider request was run in this implementation pass.
