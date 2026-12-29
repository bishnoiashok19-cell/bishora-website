# Phase 11 — Restaurant provider integration setup

This source implementation adds tenant-scoped provider connections and a scheduled delivery worker. It does not enable a provider until the workspace owner configures the provider credentials and connects the workspace. No credentials belong in source control or browser bundles.

## Provider capabilities

- Email: Resend API, configured with Worker secrets `RESEND_API_KEY` and `EMAIL_FROM`.
- WhatsApp: Meta WhatsApp Cloud API using a tenant-specific phone-number ID and access token stored encrypted in D1. An approved WhatsApp message template is required because these are business-initiated notifications.
- Google Calendar: delegated OAuth connection with Calendar Events scope.
- Outlook Calendar: delegated Microsoft OAuth connection with offline access and Calendars.ReadWrite scope.
- Worker: scheduled every five minutes; processes notification outbox and calendar sync jobs with idempotency, retry backoff and blocked states.

## Required Worker secrets

Set these as Cloudflare Worker secrets, never in `wrangler.toml` or browser code:

- `PROVIDER_TOKEN_ENCRYPTION_KEY` — random secret of at least 32 characters, used for AES-GCM encryption of tenant OAuth and WhatsApp tokens.
- `RESEND_API_KEY` — Resend API key.
- `EMAIL_FROM` — verified sender, e.g. `BISHORA Reservations <reservations@example.com>`.
- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`.
- `MICROSOFT_OAUTH_CLIENT_ID`, `MICROSOFT_OAUTH_CLIENT_SECRET`, `MICROSOFT_OAUTH_REDIRECT_URI`.
- `WHATSAPP_TEMPLATE_NAME` — approved Meta template name. The current adapter sends six text body parameters in this order: event status, restaurant name, guest name, party size, slot label, start time. The approved template must contain six matching body placeholders.
- Optional: `WHATSAPP_TEMPLATE_LANGUAGE` (defaults to `en`) and `WHATSAPP_GRAPH_API_VERSION` (defaults to `v23.0`).

## OAuth redirect URIs

Register the exact redirect URI configured in each provider console. The callback endpoint is:

`https://<marketplace-api-host>/api/integrations/oauth/callback`

Google OAuth requires Calendar Events access and offline consent. Microsoft OAuth requires delegated `offline_access`, `Calendars.ReadWrite` and `User.Read`. The OAuth state is random, tenant-bound, hashed at rest, expires after ten minutes and is single-use.

## Workspace API routes

All routes except the OAuth callback require a verified Firebase session and active workspace membership.

- `GET /api/customer/integrations` — provider connection status and email readiness.
- `POST /api/customer/integrations/google_calendar/connect` — returns a Google authorization URL.
- `POST /api/customer/integrations/microsoft_calendar/connect` — returns a Microsoft authorization URL.
- `POST /api/customer/integrations/whatsapp` — accepts `{ "accessToken": "...", "phoneNumberId": "..." }`; only a workspace manager may call it. The token is encrypted before persistence.
- `DELETE /api/customer/integrations/google_calendar`
- `DELETE /api/customer/integrations/microsoft_calendar`
- `DELETE /api/customer/integrations/whatsapp`

The connect endpoints return `authorizationUrl`; the signed-in workspace owner must open that URL and complete provider consent. The provider redirects to the callback, which exchanges the code and stores encrypted access/refresh tokens.

## Delivery behavior

- Reservation request, confirmation, rejection and cancellation create tenant notification outbox entries for the workspace contact email and phone.
- Confirmation creates a calendar sync job. Rejection/cancellation creates a calendar deletion job.
- Calendar jobs sync to every connected Google and Microsoft calendar for that tenant.
- Email and WhatsApp delivery is asynchronous. The five-minute scheduled worker retries temporary failures with exponential backoff and records only safe error codes.
- Missing credentials or disconnected providers leave jobs blocked rather than falsely reporting delivery. Connecting a provider re-queues its blocked jobs.
- WhatsApp notifications use an approved template. The provider must have permission to message the recipient and the recipient must meet Meta's messaging/consent rules.
- No provider is connected by this source change, no customer has been contacted, and no external calendar event has been created yet.

## Migrations and rollout

New migrations:
- `0017_phase11_restaurant_notification_outbox.sql`
- `0018_phase11_restaurant_provider_integrations.sql`

Do not apply these migrations to production during this implementation pass. Apply and verify them in the consolidated local/staging testing phase. Configure secrets and provider OAuth applications before enabling live integrations. The Worker cron is configured for every five minutes but takes effect only after an approved deployment.
