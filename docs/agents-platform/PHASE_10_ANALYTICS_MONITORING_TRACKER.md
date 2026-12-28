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
