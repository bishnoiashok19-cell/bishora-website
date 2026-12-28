# Phase 10 — Safe Migration, Privacy and Unified Monitoring Runbook

**Branch:** `feat/bishora-agent-app`  
**Status:** Source/configuration preparation only. No migration has been applied and no production secret has been set.

## 1. New migration files

| Service | Migration | Purpose |
|---|---|---|
| Clinic API | `0015_phase10_visitor_sessions.sql` | Adds hashed short-lived visitor-session field and index. |
| Marketplace API | `0008_phase10_conversation_resolution.sql` | Adds explicit AI/human/unresolved attribution fields. |
| Marketplace API | `0009_phase10_ops_ingestion.sql` | Adds indexes for service/tenant operational event queries. |

The clinic migration sequence already contains `0014_phase10_analytics_events.sql`. Marketplace sequence already contains `0001` through `0008`. Do not apply migrations until each D1 database ID and environment has been confirmed.

## 2. Safe test-database migration procedure

1. Create or identify separate **non-production** D1 databases for clinic and marketplace. Never point this procedure at production.
2. Confirm each Worker’s `wrangler.toml` database binding points to its own test database. The checked-in files currently contain a placeholder clinic database ID and a placeholder marketplace database ID; these are not deployable IDs.
3. Take a D1 export/backup of each test database before migration and record the export location and timestamp.
4. Apply migrations locally or remotely only against the explicitly named test databases:
   - Clinic: apply the existing clinic migrations in numeric order through `0015`.
   - Marketplace: apply marketplace migrations in numeric order through `0009`.
5. Inspect the migration history and verify the new columns and indexes exist before running API-level acceptance tests.
6. Run the rollback/recovery rehearsal against disposable test data. Do not improvise destructive down-migrations: use restore from the pre-migration export if recovery is required.
7. Record migration output and test database identifiers in the Phase 10 acceptance evidence.

No database IDs, Cloudflare account access or test database credentials were available in this source-only session, so none of these operations was executed.

## 3. Analytics consent and retention

- Appointment slot-search visitor tracking now requires the first-party cookie `bishora_analytics_consent=granted`. Without explicit grant, no visitor ID cookie or slot-search analytics row is created.
- To deny or withdraw consent, set `bishora_analytics_consent=denied`; on the next appointment slot-search request, the current pseudonymous visitor session's linked analytics rows are deleted and the visitor cookie is expired.
- The consent cookie should be set only by a clear, accessible consent choice in the booking UI, with `Path=/; Secure; SameSite=Lax`. **A complete consent banner/UI and legal text are not yet implemented in this batch.** Until that UI is approved and connected, visitor-level analytics should remain opt-in/unavailable.
- Confirmed booking totals are retained as aggregate operational events. A visitor-session hash is attached to a confirmed booking only if the same browser has granted analytics consent and presents the short-lived visitor cookie.
- Clinic appointment analytics rows are deleted after 90 days by the existing scheduled Worker task.
- Marketplace operational events are deleted after 90 days by its scheduled Worker task.
- These 90-day periods are source defaults and must be reviewed against the operator’s documented retention policy and applicable law before production use.

## 4. Signed cross-worker operational event ingestion

Marketplace API now exposes `POST /api/internal/ops/events`.

### Authentication contract
- Configure a high-entropy secret of at least 32 characters as the Marketplace Worker secret `OPS_INGEST_HMAC_SECRET`.
- Never commit the secret to Git, Wrangler vars, source code, tickets or logs.
- Sender computes HMAC-SHA256 over the exact UTF-8 bytes of `<unix_timestamp>.<raw_json_body>`.
- Send headers:
  - `X-Bishora-Timestamp: <10-digit Unix seconds>`
  - `X-Bishora-Signature: <lowercase 64-character hex HMAC>`
  - `Content-Type: application/json`
- Receiver accepts a timestamp within ±5 minutes, payloads up to 8 KiB, and a constrained event schema. Event IDs are idempotent because the event table primary key rejects duplicates.
- Allowed service labels: `clinic-api`, `agent-runtime`, `marketplace-api`, `web`, `worker`.
- Allowed severity: `debug`, `info`, `warning`, `error`, `critical`.
- Do not send message bodies, patient details, names, email/phone, access tokens, raw provider errors, request headers or secrets. Send only safe event codes and short redacted summaries.

### Remaining connection work
The receiver and query indexes are source-ready, but the Clinic/Agent Runtime producer has **not** been connected to this endpoint. Production connection requires:
1. Configure a secret on both sender and receiver without exposing it to the browser.
2. Choose a Cloudflare Service Binding or authenticated private HTTPS route; prefer Service Binding where supported.
3. Implement bounded asynchronous forwarding with timeout, retry/backoff and a local outbox/dead-letter path. Do not make core booking or agent requests fail because telemetry forwarding is unavailable.
4. Add sender-side signature tests, receiver auth/replay/duplicate/schema tests, and cross-tenant privacy tests.
5. Add an authenticated platform-admin dashboard query and real alert destination before claiming unified monitoring is operational.

## 5. Acceptance checklist (not yet executed)

- [ ] Clinic test D1 migration through 0015 succeeds.
- [ ] Marketplace test D1 migration through 0009 succeeds.
- [ ] Consent absent: no visitor identifier and no slot-search row.
- [ ] Consent granted: 30-minute HttpOnly visitor cookie and hashed session analytics.
- [ ] Consent withdrawn: current session analytics rows removed and cookie expired.
- [ ] Confirmed booking count works without visitor-level attribution; visitor attribution only with consent.
- [ ] 90-day cleanup verified on disposable test data.
- [ ] HMAC valid request accepted; invalid signature, stale timestamp, oversized body and invalid schema rejected.
- [ ] Duplicate event ID is idempotent.
- [ ] Cross-tenant/platform-admin authorization and no-sensitive-data logging verified.
- [ ] Clinic/Agent Runtime producer forwarding and alert delivery verified.
- [ ] Typecheck, tests and build completed in the later consolidated test session.

## 6. Current honest completion boundary

Source changes and operational runbook are committed on the feature branch. Database migrations have not been applied, consent UI is not yet connected, sender forwarding is not yet configured, no alert destination exists, and no tests/typecheck/build/deployment have been run. Phase 10 remains **IN PROGRESS**.


## 7. Website analytics consent UI (source added; legal review pending)

- Website now displays a first-visit consent banner with separate allow-analytics and essential-only choices.
- The choice is stored in `bishora_analytics_consent` for up to one year.
- GA4 script loading is gated on the explicit `granted` value. Choosing essential-only does not load the script.
- The privacy notice is available at `/privacy`; visitors can reopen cookie preferences there.
- Withdrawing consent sends Google Consent Mode `analytics_storage=denied` for the current page session.
- The notice is a technical draft, not legal approval. Before production analytics is enabled, add verified data-controller/business contact details, processor disclosures, retention terms and reviewed rights/complaints information.

## 8. Platform Admin operational event view

The authenticated `GET /api/platform/admin/analytics` response now includes up to 100 recent operational events in the selected date range. The Platform Admin Analytics & Monitoring view displays only the safe allowlisted event fields: severity, service, event code, short safe summary, tenant ID and correlation ID. Do not add raw request bodies, headers, patient/customer messages, tokens or provider exception strings to this feed.

The HMAC receiver's timestamp/content-length digit patterns were corrected. Verify valid and invalid signatures, stale timestamps, oversized bodies, malformed JSON, duplicate IDs and tenant metadata handling in the consolidated test session.

## 9. Remaining gates (not claimed complete)

- Producer-side Clinic/Agent Runtime forwarding is not connected to the Marketplace receiver.
- No alert destination or credentials are configured; real notifications remain pending.
- Provider invoice exports are not available; cost reconciliation remains pending.
- No test D1 database IDs were supplied; migrations have not been applied.
- Privacy notice legal review and business-owner details remain pending.
- No tests, typecheck, build, deployment or remote migration have been run.
