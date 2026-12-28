# Phase 10 — Analytics & Monitoring Consolidated Tracker

**Project:** BISHORA Agents Platform  
**Repository:** `bishnoiashok19-cell/bishora-website`  
**Working branch:** `feat/bishora-agent-app`  
**Baseline HEAD inspected:** `988b8d318ef55a6e02af10851557b78b97265ef8`  
**Status:** IN PROGRESS — baseline source inventory started; no Phase 10 acceptance item is yet end-to-end verified.  
**Safety:** main branch untouched. No deployment, remote migration, production data operation, provider call, tests, typecheck or build performed.

## 1. Authoritative Phase 10 scope

This tracker follows only the seven items in the user's approved Phase 10 checklist. No additional feature is silently added to the official scope.

1. Agent performance
2. Conversations and resolutions
3. Appointment conversion
4. Model/API usage
5. Customer usage reports
6. Platform error monitoring
7. Cost per tenant and agent

## 2. Status definitions

- **Source present:** relevant schema or code exists, but the requested metric/report is not proven complete.
- **Partial:** some event/usage capture exists; aggregation, completeness, endpoint, UI, scope controls or evidence remain.
- **Not found in inspected source:** no sufficient implementation was identified in the reviewed files; this is not a claim that no related code exists anywhere.
- **Verified:** only after route-level, tenant-scope, correctness and authorized test evidence. No item is marked Verified in this initial inventory.

## 3. Initial source inventory

| Phase 10 item | Initial status | Evidence found | Main gaps before completion |
|---|---|---|---|
| Agent performance | Partial | `apps/agent-runtime/src/agent-observability.ts` defines run started/completed/failed and tool/handoff event types; `AgentEventLogger` sanitizes metadata. `apps/clinic-api/src/agent-runtime-store.ts` persists events in D1 `agent_events`. | No demonstrated performance aggregation/report API or dashboard; event coverage for all tools/agents and duration/failure denominators needs review; no verified percentile/throughput calculations. |
| Conversations and resolutions | Partial | `agent_conversation_messages` stores tenant-scoped messages; `agent_handoffs` stores status and resolution-related fields; customer workspace has a conversations area. | Need define conversation-level outcome/resolution taxonomy; distinguish AI-resolved, human-resolved, abandoned, escalated and unresolved; derive counts without exposing message content; confirm endpoint and tenant-scoped UI. |
| Appointment conversion | Partial / insufficient evidence | Clinic schema contains appointments and appointment status history; public booking flow exists in clinic API. | No proven funnel linking eligible booking views/starts to confirmed appointments; define event capture and deduplication; conversion denominator, attribution window and cancellation/no-show treatment need product decision; avoid claiming website analytics equals clinic booking conversion. |
| Model/API usage | Partial | `agent_usage_records` stores tenant, agent, conversation, provider/model, input/output tokens, estimated cost and timestamp. `UsageMeter` validates and records; D1 repository has tenant totals. GA4 website events exist separately in `src/lib/analytics.ts`. | Need provider/API call-level coverage, failed/timeout requests, total tokens, date/provider/model filters and reporting endpoints; do not mix GA4 website events with server-side AI usage. |
| Customer usage reports | Partial | Customer workspace includes Usage & billing navigation; usage ledger and tenant usage repository exist. | Need inspect actual usage endpoint and ensure tenant membership permissions, report definitions, date range, pagination, exports and clear estimated-vs-invoiced labels. |
| Platform error monitoring | Partial / insufficient evidence | Agent runtime has run.failed events; platform admin overview reads recent error/critical rows from `platform_operational_events` with a fallback if the table query fails. | Need prove event producers populate the table, schema/indexes, route/worker error coverage, alerting, severity taxonomy, retention and dashboard filters; silent fallback must not be mistaken for zero errors. |
| Cost per tenant and agent | Partial | Runtime usage records include tenantId, agentId and estimatedCostMicros; model pricing is time-effective; platform usage ledger has cost_minor. | Need reconcile separate clinic runtime and marketplace ledger sources; verify pricing/version/currency, avoid double counting, define cost allocation and report tenant + agent aggregates; estimated model cost must remain distinct from actual provider invoice/billed cost. |

## 4. Key architectural observations and constraints

### Separate data domains
- Clinic runtime telemetry is persisted through the clinic API D1 binding and includes `agent_events`, `agent_usage_records`, `agent_conversation_messages`, `agent_handoffs` and appointment tables.
- Marketplace platform administration uses its own D1 binding and has a `customer_usage_ledger` plus `platform_operational_events` references.
- Do not assume these databases are the same database or that one worker can query the other's D1 binding. Cross-domain reporting requires an explicit, secure ingestion/aggregation design or separately scoped reports.

### Privacy and tenant safety
- Never put conversation text, patient details, phone/email, access tokens, raw webhook payloads or secrets into analytics dimensions or operational logs.
- Tenant IDs must be derived from authenticated server-side principal/membership for customer-facing reports. Platform-wide aggregation must require explicit platform-admin permission.
- All queries must have bounded date windows, bounded result limits and appropriate indexes.
- Do not expose a tenant's agent/provider/model usage or operational errors to another tenant.
- Do not treat missing telemetry as zero. Return an explicit availability/coverage indicator.

### Metric definitions to approve before implementation
- Agent performance: run count, success rate, failure rate, median/p95 duration, handoff rate; define whether tool calls are included.
- Conversations/resolutions: unique conversation count and mutually exclusive terminal outcomes; define inactivity/abandonment window.
- Appointment conversion: define funnel stages, deduplication key, attribution window, cancellation/no-show handling and booking confirmation event.
- Model/API usage: provider/model calls, tokens, failed calls, latency, retries and date grouping.
- Customer usage: billable message units versus model tokens versus API requests; define customer-facing billable units.
- Errors: severity, source, grouping/fingerprint, first/last seen and acknowledged state.
- Cost: currency and precision; estimated model cost vs actual provider cost vs customer charge; allocation when a request spans multiple agents/providers.

## 5. Implementation sequence

1. Complete read-only route/schema inventory for clinic API, agent runtime, marketplace API, customer workspace and platform admin.
2. Lock metric definitions and source-of-truth for each of the seven checklist items. Mark business decisions as pending rather than inventing them.
3. Add missing event instrumentation at source boundaries, using stable event names, correlation IDs, tenant/agent scope and privacy-safe metadata.
4. Add tenant-scoped clinic/customer aggregation endpoints and permission-checked platform-wide aggregation endpoints. Keep clinic and marketplace data boundaries explicit.
5. Add indexes or migrations only after query plans and existing migration numbering are reviewed. Do not run remote migrations.
6. Add dashboard/report UI: filters, date ranges, empty/partial telemetry states, loading/error states and accessible tables/charts.
7. Add operational error visibility and alert integration only where a real destination/configuration exists; otherwise document owner setup and mark it blocked.
8. Add automated tests for aggregation correctness, timezone/date boundaries, deduplication, permission denial, cross-tenant isolation, missing telemetry and large result bounds.
9. Defer tests, typecheck and build to the user's later consolidated testing session across all 12 phases. Test files may be authored, but do not execute commands until explicitly authorized.
10. Update this tracker with exact files, commit SHAs, metric definitions, endpoint paths, UI paths and evidence. Never mark a checklist item complete based on source presence alone.

## 6. Acceptance criteria per official item

### 6.1 Agent performance
- Event lifecycle is captured for started/completed/failed and relevant tool/handoff outcomes.
- Duration values are non-negative and consistently measured.
- Aggregations report count, success/failure rate, handoff rate and agreed latency percentiles.
- Tenant and platform-admin scopes are separately enforced.
- Synthetic tests validate counts, denominators, empty periods and tenant isolation.

### 6.2 Conversations and resolutions
- Conversation identity is tenant-scoped and deduplicated.
- Outcome categories are explicit and mutually exclusive.
- AI completion is not automatically labelled successful resolution without a defined outcome signal.
- Human handoff and resolution status are reflected without reading or exposing message bodies.
- Tests cover open, escalated, resolved, abandoned and unresolved cases.

### 6.3 Appointment conversion
- Funnel stages and attribution rules are approved and documented.
- Booking attempts and confirmed bookings are recorded server-side with idempotency.
- Duplicate/replayed events do not inflate conversion.
- Cancellation/no-show handling follows the approved definition.
- Tests cover the full synthetic funnel and tenant separation.

### 6.4 Model/API usage
- Usage records include provider/model, tenant, agent, timestamp, token counters and status/latency where available.
- Failed calls and missing provider usage are represented honestly.
- Provider/model and date filters are bounded and indexed.
- GA4 website analytics is not presented as AI runtime usage.

### 6.5 Customer usage reports
- Customer role permissions are enforced server-side.
- Reports are restricted to the authenticated tenant.
- Date ranges, pagination and output sizes are bounded.
- Estimated, billable and invoiced quantities are labelled distinctly.
- Tests prove cross-tenant requests are denied.

### 6.6 Platform error monitoring
- Relevant API, worker, webhook, queue and agent failures emit structured events.
- Error records contain safe codes/context but no secrets or personal content.
- Admin-only filters and grouping are available.
- Missing telemetry/database failures are visible as unavailable, not zero.
- Alert delivery is verified only after an approved destination is configured.

### 6.7 Cost per tenant and agent
- Costs are derived from versioned pricing and immutable usage records.
- Aggregation supports tenant, agent, provider/model and date range.
- Currency and micros/minor-unit conversions are explicit and tested.
- Estimated model cost, actual provider charges and customer charges are not conflated.
- Reconciliation identifies missing pricing or missing usage instead of silently under-reporting.

## 7. Deferred verification register

The following commands have intentionally NOT been run:
- Unit/integration tests
- Typecheck
- Build
- Local or remote D1 migrations
- End-to-end/browser tests
- Live provider/API calls
- Production deployment or production data checks

A single coordinated test session across Phases 1–12 is to be run later, as requested by the user.

## 8. Change log

- 2026-12-28: Initial Phase 10 tracker created after inspecting feature branch HEAD `988b8d318ef55a6e02af10851557b78b97265ef8`. Seven official checklist items recorded. Existing telemetry/storage foundations identified. No acceptance item marked verified. No tests/build/migrations/deployment performed.


## 9. Source implementation update — 2026-12-28

The following Phase 10 source changes were committed on `feat/bishora-agent-app` after the initial inventory. These are implementation increments, not final acceptance.

### Files changed
- `apps/marketplace-api/src/customer-workspace.ts`
  - Expanded the authenticated `GET /api/customer/usage` report.
  - Enforces a valid date range no longer than 366 days.
  - Returns tenant-scoped totals, per-agent usage/cost, per-provider usage, and conversation status counts.
  - Preserves the existing server-derived tenant principal and `usage:read` permission.
  - Labels ledger costs as estimates and explicitly distinguishes them from provider invoices/customer charges.
- `apps/marketplace-api/src/platform-admin.ts`
  - Added `GET /api/platform/admin/analytics`, guarded by authenticated platform-admin identity and `overview:read`.
  - Bounded date range (maximum 366 days).
  - Returns usage by agent, usage/cost by tenant, conversation status totals, operational error counts by service/severity, and daily usage.
  - Explicitly reports coverage limitations: marketplace data does not contain clinic D1 appointment funnel or agent runtime event tables; agent performance and resolution cannot be inferred from marketplace usage volume alone.
- `apps/clinic-api/migrations/0014_phase10_analytics_events.sql`
  - Adds privacy-safe appointment funnel events, tenant-scoped and indexed.
  - Stores only event type, doctor/service IDs and timestamp; no patient details.
- `apps/clinic-api/src/index.ts`
  - Records slot-search and successful booking-confirmed events. Booking conversion is logged only after the appointment transaction succeeds.
- `apps/clinic-api/src/phase10-analytics.ts`
  - Adds clinic-D1 analytics aggregation for agent run completion/failure and duration, handoff status, conversation counts, appointment funnel events, model usage, estimated cost by tenant/agent, and runtime failure codes.
  - Restricts analytics to clinic-admin principal with `audit:read`, and bounds the reporting period.
- `apps/clinic-api/src/clinic-management.ts`
  - Exposes the authenticated `GET /api/clinic/analytics` endpoint to active clinic admins only.

### Current honest status of the seven official checklist items
1. **Agent performance — Partial implementation.** Runtime run counts, completion/failure rates and average duration are available from clinic D1 analytics. p95 latency is not computed; tool-level metrics and dashboard are not complete.
2. **Conversations and resolutions — Partial implementation.** Conversation counts and handoff status breakdown are reported. A trustworthy AI-resolution/satisfaction outcome taxonomy is not yet present.
3. **Appointment conversion — Partial implementation.** Slot-search and confirmed-booking events are now captured. Ratio is coarse and can count repeat searches; unique visitor/session deduplication and a reviewed funnel definition remain.
4. **Model/API usage — Partial implementation.** Clinic runtime usage is grouped by provider/model/agent; marketplace customer ledger reports are grouped separately. Cross-database reconciliation and failed provider-call/latency coverage remain.
5. **Customer usage reports — Partial implementation.** Authenticated tenant usage endpoint now returns totals, agent/provider breakdown and conversation statuses. A customer-facing report dashboard/export is not yet implemented.
6. **Platform error monitoring — Partial implementation.** Platform admin analytics groups recorded operational events; clinic analytics groups recorded agent runtime failures. Unified cross-worker telemetry, alert delivery, filters and dashboard remain.
7. **Cost per tenant and agent — Partial implementation.** Both data domains expose recorded estimates by tenant/agent. Provider invoice reconciliation, currency harmonization and unified cost accounting remain.

### Not done / explicitly deferred
- No frontend analytics dashboards or charts have been built.
- No unique visitor/session instrumentation for appointment funnel.
- No provider invoice reconciliation or claim of actual billed cost.
- No unified cross-database analytics warehouse/ingestion.
- No operational alert destination has been configured.
- No tests, typecheck, build, local/remote migration, E2E test, live API call or deployment has been run.
- Migration `0014_phase10_analytics_events.sql` is committed as source only; it has NOT been applied to any database.

### Commit trail
- `91e317039085949f064b443288781a45a5edff93` — tenant usage and conversation reports
- `14f886eefffa4cffa14cd0fdaada47059f392642` — platform analytics and monitoring endpoint
- `e11aa6fa72c1fda61f3825d8d841d1a6a69a1fa1` — appointment funnel telemetry migration
- `f596fb5edc8b506922c43f4501e8a57de6ca9c33` — appointment funnel instrumentation
- `4006800005ad062d3fafb176ac5c772d9fbb43cc` — clinic analytics aggregation service
- `98721298546717a84cc58b086be9c9a9db0dfc8c` — authenticated clinic analytics endpoint

**Phase 10 remains IN PROGRESS.** Source work is materially advanced, but none of the seven checklist items is marked complete until UI, deployment-independent tests and consolidated verification establish acceptance.


### Frontend reporting surfaces added — 2026-12-28
- `src/pages/PlatformAdmin.tsx`: added an Analytics & Monitoring tab that calls the new platform analytics endpoint and displays agent usage proxy, tenant cost/usage, conversation status, operational error summary and daily usage. The page labels marketplace-only coverage and warns that appointment conversion is a separate clinic data source.
- `src/pages/CustomerDashboard.tsx`: customer Usage & Billing view now displays per-agent usage/cost, per-provider requests/tokens and conversation status using the authenticated tenant usage report endpoint.
- Commits:
  - `1e35cc2750df6bdadffa2f560ef1aeb61e0e426b` — platform analytics dashboard tab
  - `2e0163ab061b8f3cba9079f423facdaaaad53337` — customer usage report UI

### Updated acceptance status
All seven official Phase 10 areas now have source-level implementation work or instrumentation in the relevant service/UI surfaces, but **all seven remain Partial pending verification and product-level completeness**:
- Agent performance: clinic admin analytics endpoint + platform usage proxy dashboard. Tool-level performance, p95 and full event coverage remain.
- Conversations/resolutions: customer report and clinic handoff/conversation aggregates. Explicit resolution outcome taxonomy remains.
- Appointment conversion: clinic event capture + clinic admin analytics endpoint. Unique visitor/session deduplication remains.
- Model/API usage: tenant and platform reports with agent/provider/model dimensions. Failed API call/latency coverage and cross-database reconciliation remain.
- Customer usage reports: tenant API and customer workspace breakdown UI. Export and broader report filtering remain.
- Platform error monitoring: admin analytics error summary plus existing operational log view. Unified worker telemetry and verified alert delivery remain.
- Cost per tenant and agent: clinic and marketplace cost breakdowns. Actual provider invoice reconciliation and currency normalization remain.

No test, typecheck, build, migration application, deployment or live integration verification has been performed. The migration file remains unapplied.


## 10. Follow-up implementation on the nine remaining gaps — 2026-12-28

### Additional source changes committed
- `apps/agent-runtime/src/index.ts`
  - Added a safe optional tool-event callback to runtime execution.
  - Emits per-tool success/failure outcome and measured duration; does not include tool input/output or patient/customer content in telemetry.
- `apps/agent-runtime/src/agent-turn-service.ts`
  - Persists per-tool completed/failed telemetry through the existing allowlisted `AgentEventLogger`, scoped to tenant, agent and correlation ID.
- `apps/clinic-api/src/phase10-analytics.ts`
  - Computes p95 run duration using ranked D1 window-function aggregation.
  - Reports tool-level calls, completed/failed counts, failure rate, average duration and maximum duration.
- `apps/marketplace-api/src/customer-workspace.ts`
  - Adds authenticated CSV export for the same tenant-scoped usage report using `?format=csv`.
  - CSV cells are quoted/escaped; export contains aggregate usage only, not conversation content or patient details.

### Updated nine-item outstanding-gap ledger
1. **p95 Response Time + Tool Performance — Partially addressed.** p95 run latency and per-tool duration/failure metrics are now implemented in source. Provider network latency as a separate measure, dashboard presentation and test verification remain.
2. **AI Resolution vs Human Resolution — Still partial.** Existing conversation/handoff states are surfaced, but no approved outcome taxonomy or explicit resolution attribution is stored. Do not infer AI resolution merely because a conversation is closed.
3. **Unique Visitor Tracking — Still pending.** Requires a privacy/consent decision and a durable, non-identifying session design; no IP-based visitor identity has been added.
4. **Provider Failed Calls + Latency — Partially addressed.** Runtime failures and total run duration are recorded; provider-specific attempt-level latency, retry count and provider error classification are not yet separately persisted.
5. **Customer Report Export + Filters — Partially addressed.** Date range validation/filtering already exists; authenticated CSV export is now available at the usage-report endpoint. UI download control and additional agent/provider filters remain.
6. **Unified Worker/Service Error Monitoring — Still partial.** Platform operational event reporting and clinic runtime failure reporting remain separate databases. Unified ingestion, dashboards across all services and alert routing remain.
7. **Actual Provider Invoice Reconciliation — Not implementable from current repository data alone.** No provider invoice feed, billing credentials, invoice records or verified pricing/FX reconciliation source is configured. Keep cost labeled as estimate/recorded ledger; do not call it actual spend.
8. **Alert Notification Configuration — Source design only / pending.** No verified notification destination, owner-approved thresholds, delivery credentials or alert recipient is available. Do not send alerts or add a guessed destination.
9. **Migration + Endpoint Testing — Pending.** Migration remains source-only and unapplied. Must run in a disposable/local D1 environment first, then automated tests/typecheck/build and endpoint tests. No production migration.

### Explicit acceptance rule
Phase 10 stays **IN PROGRESS**. Source work is not equivalent to verified completion. Items 7, 8 and 9 require external billing/configuration or safe test-environment setup; items 2, 3 and 6 need explicit product/privacy/architecture decisions. No production resources were changed.


## Additional Phase 10 implementation batch — 2026-12-28

### New source changes
- **Conversation resolution attribution**
  - Added marketplace migration `0008_phase10_conversation_resolution.sql` with explicit `resolution_type`, `resolved_at`, and `resolved_by` fields.
  - Added tenant-scoped manager-only PATCH endpoint `/api/customer/conversations/:id/resolution`.
  - Customer workspace conversation history now exposes an explicit AI / human / unresolved selector for business owners, workspace admins and managers.
  - This records a human-confirmed attribution; it does not infer AI success from a closed conversation.
- **Privacy-minimized unique visitor sessions**
  - Added clinic migration `0015_phase10_visitor_sessions.sql`.
  - Public appointment slot search issues a random, first-party, HttpOnly, Secure, SameSite=Lax 30-minute session cookie; only SHA-256 of the random token is stored in the analytics event. No IP address, fingerprint, patient name or phone is used for visitor identity.
  - Clinic analytics now reports distinct short-lived visitor sessions alongside slot-search and booking event counts.
  - This is a short-lived session metric, not a long-term unique-person metric; consent/legal review and real booking conversion attribution still require review.
- **Provider attempt telemetry**
  - Agent Runtime now emits provider request completed/failed events with measured duration and coarse error classification.
  - AgentTurnService stores the event with tenant, agent and correlation scope; provider ID/model key are allowlisted metadata.
  - Clinic analytics now reports provider attempt count, failures, failure rate, average latency and maximum latency.
  - No automatic retries were added; retry policy remains dependent on provider idempotency and retryable error classification.
- **Customer report filters and export**
  - Customer usage endpoint accepts validated date range plus tenant-scoped agent and provider filters.
  - Customer dashboard exposes date, agent ID and provider filters and an authenticated CSV download.
- **Unified monitoring**
  - Existing clinic and marketplace telemetry stores remain separate D1 databases. A true cross-worker unified feed is not implemented because no secure service-to-service ingestion credential/transport is configured. Do not label this complete.

### Updated status of the five additional items
1. AI vs human resolution attribution — **Source implemented; migration and endpoint verification pending.**
2. Unique visitor tracking — **Source implemented as 30-minute pseudonymous session metric; consent/legal review and booking conversion attribution pending.**
3. Provider failed calls and latency — **Source implemented for provider request success/failure and duration; retry count/retry instrumentation and provider-specific dashboard verification pending.**
4. Customer report export and filters — **Source implemented (date/agent/provider filters + CSV endpoint/UI); runtime verification pending.**
5. Unified error monitoring — **Partial only.** Existing platform and clinic error views remain separate; secure inter-service ingestion, cross-worker aggregation and alert delivery are still required.

### Safety and verification boundary
- New migrations `0008_phase10_conversation_resolution.sql` and `0015_phase10_visitor_sessions.sql` are source files only and have **not** been applied to any database.
- No tests, typecheck, build, deployment, production migration, provider invoice import, notification delivery or live endpoint verification was run.
- Phase 10 remains **IN PROGRESS**. Source implementation is not verified completion.


## 6. Follow-up implementation batch — 2026-12-28

The following source work was added after the initial inventory. It is committed on the feature branch, but remains **unverified** because the user requested that all tests/typecheck/build be deferred to the consolidated test session.

### Source changes now present

| Checklist item | New source work | Honest status |
|---|---|---|
| Agent performance | Provider request completion/failure events now carry measured duration and coarse error classification; clinic analytics aggregates provider attempts, failure rate, average and max latency. | **Partial** — provider telemetry path added; no verified production coverage or p95 provider latency. |
| Conversations and resolutions | Marketplace migration `0008`; tenant-scoped manager-only resolution PATCH endpoint; customer conversation list exposes resolution type and dashboard selector. | **Source implemented** — migration and endpoint/UI tests pending; does not infer resolution automatically. |
| Appointment conversion | Clinic migration `0015`; random 30-minute first-party visitor session; SHA-256 session hash; distinct visitor aggregation; confirmed booking can carry visitor hash. | **Partial/source implemented** — now requires explicit `bishora_analytics_consent=granted`; consent UI/legal text is not connected. Aggregate confirmed booking event remains independent of visitor consent; visitor attribution does not. |
| Model/API usage | Provider request event instrumentation now records successful/failed provider attempts and durations. | **Partial** — model usage ledger remains separate; retries, token-level provider failure reconciliation and external invoice reconciliation are not verified. |
| Customer usage reports | Date, agent and provider filters plus authenticated CSV export were added in the prior batch. | **Source implemented** — endpoint/UI permission, filter and CSV correctness tests pending. |
| Platform error monitoring | Marketplace internal endpoint `POST /api/internal/ops/events` added. HMAC-SHA256 authentication, ±5-minute timestamp window, 8 KiB body cap, strict schema/allowlists and event-ID idempotency. Migration `0009` adds service/tenant time indexes. | **Partial** — receiver exists; no producer connection, alert destination or end-to-end proof. |
| Cost per tenant and agent | Existing usage aggregation exposes estimated model cost grouped by tenant and agent. | **Partial** — still estimated model cost, not actual provider invoice reconciliation or customer billed-cost truth. |

### Privacy, retention and operational safety improvements

- Appointment visitor analytics is now opt-in via the first-party `bishora_analytics_consent=granted` cookie. No visitor cookie or visitor event is created without that grant.
- A `denied` consent signal removes the current pseudonymous visitor session's analytics rows on the next slot-search request and expires its visitor cookie.
- Booking conversion can attach the visitor hash only when consent is granted; aggregate confirmed-booking counts do not depend on visitor-level tracking.
- Clinic appointment analytics and marketplace operational events now have source-level 90-day scheduled cleanup.
- Added `docs/agents-platform/PHASE_10_SAFE_MIGRATION_PRIVACY_AND_MONITORING_RUNBOOK.md` with safe test-DB migration steps, consent/retention contract, HMAC receiver contract, secret configuration instructions and acceptance checklist.

### Migrations now in branch

- Clinic: `0015_phase10_visitor_sessions.sql` (follows existing `0014_phase10_analytics_events.sql`).
- Marketplace: `0008_phase10_conversation_resolution.sql` and `0009_phase10_ops_ingestion.sql` (follows `0007_atomic_message_quotas.sql`).

**Important:** These are source migration files only. They have not been applied to local, test, staging or production databases. No Cloudflare secret was configured. No service binding or sender-side event forwarding has been wired.

### Remaining implementation and acceptance work

1. Connect an approved consent banner/UI and legal text to the opt-in/withdrawal cookie contract.
2. Wire Clinic/Agent Runtime event producers to the signed marketplace ingestion receiver using a Cloudflare Service Binding or private authenticated route, with bounded async retries and a local outbox/dead-letter strategy.
3. Add platform-admin operational event query/dashboard and real alert destination; define severity, acknowledgement and alert ownership.
4. Verify all seven Phase 10 metrics and customer-facing report permissions against test databases.
5. Reconcile estimated model cost against actual provider invoice data and currency/pricing periods.
6. Apply migrations only to confirmed non-production test databases after backups and record evidence.
7. Run consolidated tests, typecheck and build later, as instructed. No tests/typecheck/build/deployment were run in this batch.

## 7. Current overall status

**Phase 10 remains IN PROGRESS.** Source implementation has advanced, but no checklist item is promoted to end-to-end Verified until migrations, integration, permissions, correctness and test evidence are available. Main branch remains untouched; no production deployment or remote migration has been performed.


## 8. Additional implementation — consent UI and admin monitoring (2026-12-28)

### Source changes committed

| Area | Change | Status |
|---|---|---|
| Website consent UI | Added a first-visit consent banner with explicit “Analytics allow” and “essential only” choices, a persistent first-party preference cookie, and a route to the privacy notice. | Source implemented; browser acceptance tests pending. |
| Privacy notice | Added `/privacy` with a plain-language cookie/analytics notice and a way to reopen cookie preferences. The notice explicitly flags owner/legal details that still require review. | Draft/source implemented; legal approval and controller/contact details remain pending. |
| GA4 consent gating | GA4 script initialization now requires `bishora_analytics_consent=granted`. Withdrawal sends a Google Consent Mode update to deny analytics storage for the current page session. | Source implemented; verify with browser/network tests and GA4 debug view. |
| Platform admin monitoring | Admin analytics API now returns up to 100 recent safe operational events; Analytics & Monitoring view renders severity, service, event code, safe summary, tenant and correlation ID. | Source implemented; API/UI authorization and end-to-end data tests pending. |
| HMAC receiver validation | Fixed escaped digit regular expressions so content-length and 10-digit timestamp checks match actual decimal digits. | Source correction committed; signature acceptance/rejection tests pending. |

### Newly remaining / blocked work

1. Clinic and Agent Runtime event producers still need to forward events to the Marketplace receiver. The receiver is not proof of end-to-end ingestion until a sender is connected.
2. Real alert notifications still need an approved destination, delivery secret, retry policy, owner and acknowledgement workflow. No destination or credentials were provided, so no live notification was configured.
3. Provider invoice reconciliation still needs actual provider invoice exports, billing currency/period mapping and a reviewed import/reconciliation workflow. The current cost view remains ledger-recorded estimates only.
4. Test D1 databases and their actual database IDs are required before migrations `clinic 0015` and `marketplace 0008–0009` can be applied safely.
5. Legal owner/contact details, data controller identity, processor disclosures, retention decisions and applicable rights/complaint process require the business owner/legal reviewer; the new privacy notice deliberately identifies these as pending instead of inventing them.
6. All tests, typecheck, build and end-to-end checks remain deferred to the consolidated test session, as instructed.

**No production deployment, remote migration, or production secret configuration was performed.**
