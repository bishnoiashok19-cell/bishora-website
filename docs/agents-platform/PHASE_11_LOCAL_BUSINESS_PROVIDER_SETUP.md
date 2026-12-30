# BISHORA Local Business Booking — Provider Setup

This runbook is for the Phase 11 item 6 Local Business Booking workflow. Source code alone does not connect a tenant to an external provider. Complete setup only in an owner-approved staging environment first.

## 1. Prerequisites

- A tenant workspace with an active Local Business Agent assignment.
- The Local Business Agent must be activated, tenant-enabled and configured with human handoff enabled.
- Add active `service` records to the tenant's `local_services` vertical catalog.
- Create future service booking slots in the workspace Booking Planner.
- Apply Marketplace D1 migrations `0023_phase11_local_business_booking_workflow.sql`, `0024_phase11_local_business_notifications_calendar.sql` and `0025_phase11_local_business_reschedule_notifications.sql` after the full migration review and staging backup.

## 2. AI chat secrets

Configure Worker secrets (never commit them or expose them in browser variables):

- `AI_PROVIDER`: `openai` or `gemini`.
- `AI_MODEL`: model key supported by the configured provider.
- `OPENAI_API_KEY` when `AI_PROVIDER=openai`, or `GEMINI_API_KEY` when `AI_PROVIDER=gemini`.
- `PROVIDER_TOKEN_ENCRYPTION_KEY`: random secret with at least 32 characters. It protects encrypted public chat transcripts and existing provider tokens.

The public chat endpoints are:
- `POST /api/public/local-business/chat/sessions`
- `POST /api/public/local-business/chat/messages`

The website route is `/book/:tenantId`. The chat session is short-lived and token-based; transcript text is encrypted at rest. The model can read the tenant's published services and open slots, and can create only pending booking requests. Staff confirmation is required.

## 3. Email notifications

Configure:
- `RESEND_API_KEY`
- `EMAIL_FROM`

The notification worker sends booking request, confirmation, rejection, cancellation and staff-approved reschedule updates to the business contact email stored on the tenant profile. Delivery is queued with bounded retries; missing credentials leave events blocked rather than falsely reporting delivery.

## 4. WhatsApp notifications

Configure the existing tenant WhatsApp Cloud API connection through the authenticated workspace Integrations page. The connection must have the approved business phone number, token and permissions. Configure:
- `WHATSAPP_TEMPLATE_NAME`
- `WHATSAPP_TEMPLATE_LANGUAGE` (defaults to `en`)
- `WHATSAPP_GRAPH_API_VERSION` (defaults to `v23.0`)

The approved template must match the message body parameter contract used by the existing provider worker. Obtain Meta template approval before enabling live delivery. The worker sends to the business contact phone stored on the tenant profile.

## 5. Google Calendar and Microsoft Outlook

Connect Google Calendar or Microsoft Calendar from the authenticated workspace Integrations page. Required Worker secrets/vars:
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_REDIRECT_URI`
- `MICROSOFT_OAUTH_CLIENT_ID`
- `MICROSOFT_OAUTH_CLIENT_SECRET`
- `MICROSOFT_OAUTH_REDIRECT_URI`

The existing OAuth flow requests Google Calendar event write access and Microsoft Graph `Calendars.ReadWrite` plus `offline_access` and `User.Read`. Register the exact callback URI `/api/integrations/oauth/callback` for each provider.

When a local service booking is confirmed, a calendar event sync job is queued. A staff-approved reschedule updates the existing mapped event for confirmed bookings; cancellation queues deletion of the mapped event. Jobs use bounded retries and tenant-scoped event mappings. If no calendar is connected, the job remains blocked; no external calendar booking is claimed.

## 6. Verification and activation checklist

1. Apply migrations 0023, 0024 and 0025 to a disposable local/staging D1 database.
2. Verify tenant isolation, idempotent booking requests, slot capacity and assigned-staff overlap constraints.
3. Verify public chat session expiry, rate limits, transcript encryption and agent enablement checks.
4. Test AI service lookup, availability lookup, booking request, cancellation handoff and reschedule handoff.
5. Verify pending booking visibility in the staff workspace.
6. Confirm manager approval creates the expected notification outbox and calendar sync jobs.
7. Test provider delivery with synthetic recipients/accounts and verify retries/blocked states.
8. Obtain the business owner's explicit approval before production migration, provider activation or deployment.

Do not paste provider secrets into chat, GitHub issues, source files or browser configuration. No live store, calendar, email or WhatsApp account is connected by this source-code implementation alone.
