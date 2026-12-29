# Phase 11 — Additional Business Agents Implementation Tracker

Status: IN PROGRESS  
Working branch: `feat/bishora-agent-app`  
Safety: no changes to `main`; no production deployment; no production data or migrations.

## Scope from the approved roadmap

Phase 11 contains exactly these six deliverables:

1. Sales Agent
2. Real Estate Agent
3. Restaurant Agent
4. Ecommerce Agent
5. Local Business Agent
6. Custom Business Agent Builder

## Source review and changes in this implementation slice

| Deliverable | Before this slice | Change in this slice | Current truthful status |
|---|---|---|---|
| Sales Agent | Marketplace concept entry existed | No backend workflow claimed | Planned concept |
| Real Estate Agent | Marketplace concept entry existed | No property inventory or booking integration claimed | Planned concept |
| Restaurant Agent | Marketplace concept entry existed | No live reservation/order integration claimed | Planned concept |
| Ecommerce Agent | Marketplace concept entry existed | No store/order API integration claimed | Planned concept |
| Local Business Agent | No dedicated marketplace entry | Added a dedicated marketplace entry and capability/integration scope | Catalog entry added; runtime workflow remains |
| Custom Business Agent Builder | No dedicated marketplace entry | Added a scoped builder entry with discovery, workflow, knowledge, permissions and approval capabilities | Catalog entry added; builder UI/backend remains |

## Runtime contract and implementation update

- Extended `AgentVertical` with `custom_business`.
- Added typed business-agent blueprints for all six roadmap verticals in `apps/agent-runtime/src/business-agents.ts`.
- Each blueprint now defines purpose, intake fields, required knowledge sources, read-only capabilities, approval-gated actions, default roles and activation requirements.
- Added safe vertical instruction assembly that prohibits invented prices/availability/status, cross-tenant disclosure and unapproved external actions.
- Added a strict Custom Agent Builder draft validator with bounded fields, role allowlists, sensitivity classification and rejection of unknown fields, credential-like names and production activation flags.
- Added Phase 11 test cases for six-vertical coverage, approval gates, prompt safety and builder input validation. Tests have been authored but not run.
- Added Local Business Agent and Custom Business Agent Builder to the enquiry form options.
- Updated the Marketplace API enquiry allowlist to accept those two planned slugs without enabling them as live demos.
- Added D1 migration `0010_phase11_custom_agent_drafts.sql` for tenant-scoped, versioned drafts and draft audit records.\n- Added authenticated customer API endpoints to create, list, read, version-update and submit a custom-agent draft for review; all queries are tenant-scoped and role-gated.\n- Added D1 migration `0011_phase11_tenant_agent_toggle.sql` and strict tenant configuration updates for an enable preference and handoff/capability settings. The preference is stored but is not yet enforced by a live agent execution gateway.\n- Added runtime definitions for all six verticals, deliberately disabled with empty tool lists until reviewed integrations and activation exist.\n- The work remains a source-level/backend foundation; no vertical agent is activated or production-connected.

## Remaining implementation work

### Shared platform work
- Define versioned, validated configuration schemas for each vertical.
- Add per-tenant agent assignment and enable/disable controls.
- Define role-aware tool allowlists and explicit confirmation for external side effects.
- Add tenant-scoped knowledge sources, retention and audit requirements.
- Add safe human handoff and operational event contracts.
- Connect authenticated API routes and persistence adapters to the live agent runtime after confirming the host architecture.
- Add unit/integration tests using synthetic data.

### Vertical-specific work
- Sales: lead qualification fields, pipeline stages, CRM handoff and follow-up consent.
- Real Estate: property inventory contract, verified availability, buyer criteria and site-visit request lifecycle.
- Restaurant: menu/availability source, reservation request lifecycle and staff confirmation.
- Ecommerce: verified customer/order lookup, order status, return eligibility and support handoff.
- Local Business: business profile, service catalogue, service area, hours, lead capture and booking handoff.
- Custom Builder: discovery form/schema, workflow designer contract, integration review, permission matrix, draft preview and explicit publish approval.

## Release gates (not completed here)

- No agent may be marked production-ready from a catalog entry alone.
- No live customer data, external messaging, payments, order mutations, property commitments or reservations in demos.
- Provider credentials remain server-side.
- Tenant isolation, RBAC, consent, idempotency, audit and abuse controls must be tested.
- Run the consolidated testing plan for all 12 phases later as directed; do not claim tests passed until executed and recorded.
- Staging pilot and explicit owner approval are required before production activation.

## Commits recorded for this slice

- Marketplace entries for Local Business Agent and Custom Business Agent Builder: see commit history on this branch.
- Runtime `custom_business` vertical type: see commit history on this branch.

## Completion decision

Phase 11 is **not complete**. This slice closes the missing catalogue/type-level foundation for all six roadmap entries, but the five vertical workflows and the custom builder still require implementation, integration, and consolidated verification.


## Additional source implementation — tenant-scoped vertical request queue

- Added migration `0012_phase11_vertical_request_queue.sql` for a tenant-scoped request inbox covering Sales leads, Real Estate enquiries/viewing requests, Restaurant reservation/catering requests, E-commerce order-support/return requests, and Local Business service/booking requests.
- Added authenticated `GET /api/customer/vertical-requests` to list only the active tenant's requests.
- Added authenticated `POST /api/customer/vertical-requests` with vertical/request-type allowlists, per-vertical field allowlists, bounded field lengths, payload-size limits, sensitive-field rejection and audit logging.
- Added manager-only `PATCH /api/customer/vertical-requests/:id` status transitions to `in_review`, `resolved` or `rejected`, scoped by tenant and audited.
- The queue is an intake and staff-handoff foundation only. It does not connect to a CRM, property inventory, restaurant reservation provider, ecommerce order system, payment service or booking calendar. It never confirms availability, bookings, orders, returns or refunds.
- Migration is authored but has not been applied to any database. API and migration tests have not been run, per the consolidated-testing instruction.

## Updated remaining work after the request-queue slice

1. Add a customer-facing request inbox and staff workflow UI in the authenticated workspace.
2. Connect Sales lead records to a selected CRM provider and implement consent-aware follow-up.
3. Connect Real Estate requests to a verified tenant property inventory and viewing calendar.
4. Connect Restaurant requests to an authoritative menu, availability and reservation system.
5. Connect E-commerce support to verified customer authentication and a store order/returns API.
6. Connect Local Business requests to service catalogue, staff availability and booking calendar.
7. Add secure provider credential configuration, per-tenant connection ownership, scopes and rotation.
8. Add platform review/approval UI for custom-agent drafts and a publish lifecycle.
9. Enforce tenant agent enable/disable preference in the authoritative runtime execution gateway (not merely store the preference).
10. Add staff dashboard, assignment, notifications, escalation and human-handoff completion.
11. Add integration, tenant-isolation, permission, migration and end-to-end tests in the consolidated Phase 12 session.

## Additional commits

- `503b1b28373a9b1daf4990abc198de3686a81f83` — tenant-scoped vertical request intake/list API.
- `71318297815082928abccb52d3064129229f3063` — Phase 11 request queue migration.
- `d11a4cc56811712214997f282a50d1af31269707` — audited request status workflow.

## Item 4 — six operational agent workflow foundation (source update)

The six operational agents in this item are Clinic AI, Sales, Real Estate, Restaurant, E-commerce and Local Business. CRM integration remains outside this item and is not implemented here.

### Completed in this source slice

- Added `apps/agent-runtime/src/vertical-workflows.ts` with a shared tenant-scoped workflow service for the six operational verticals.
- Added `createOperationalAgentDefinitions()` as the canonical six-agent runtime catalogue (Clinic AI, Sales, Real Estate, Restaurant, E-commerce and Local Business); all definitions are disabled and have empty tool lists until runtime wiring and owner approval.
- Added strict vertical-to-request-type allowlists and per-vertical request field allowlists.
- Added bounded payload validation, rejection of unknown/sensitive fields, conversation scope checks, agent/session matching and role checks.
- Added a read-only lookup path that can use an explicitly supplied tenant-owned vertical adapter, with tenant-filtered knowledge retrieval as the fallback.
- Added a request-intake path that delegates persistence to an idempotency-aware request port, then creates a staff handoff and records a safe audit event.
- Hardened partial-failure retries: handoff and audit-event IDs are now deterministically derived from the persisted request ID, so retrying an already-persisted request replays the same handoff/event IDs instead of silently leaving a request without staff follow-up. The concrete adapters must upsert/insert-ignore by those IDs.
- Added a public export from the runtime entry point.
- Added `apps/marketplace-api/src/vertical-workflow-store.ts` with D1-backed request persistence, deterministic handoff persistence and audit-event persistence for the five non-clinic business verticals.
- Added migration `0013_phase11_agent_workflow_handoffs.sql` with tenant-scoped idempotency keys and a durable handoff table linked to each vertical request. The migration is source-only and has not been applied to a database.
- Added authenticated `POST /api/customer/agent-workflows/:agentSlug/requests` for Sales, Real Estate, Restaurant, E-commerce and Local Business. It requires an assigned active agent, explicit tenant enablement, handoff enabled, a workspace role allowed to configure agents, bounded request fields and an idempotency key.
- Connected Clinic AI's model runtime to a single read-only `clinic_lookup_open_appointment_slots` tool. It queries only open slots belonging to the verified clinic tenant and active doctors/services, uses the clinic timezone for date boundaries, and returns no patient data.
- Clinic AI tool execution is enabled only for that read-only lookup; external actions remain disabled. The assistant is instructed to never claim a booking, reservation or confirmation from an availability lookup.
- Added Clinic AI availability tests for timezone conversion, invalid dates, bounded filters and rejection of unknown/credential-like fields.
- The new request route persists the request and staff handoff in D1 and records an audit event. It performs no external action and does not claim to create a CRM lead, confirm property availability, reserve a table, mutate an order or book a local service.
- The request workflow's knowledge adapter deliberately returns no text until the uploaded-document parsing/indexing pipeline exists; it must not invent business facts.
- Extended the audit metadata allowlist to retain only safe vertical handoff metadata (`vertical`, `requestId`, `requestStatus`).
- Added `apps/agent-runtime/test/phase11-vertical-workflows.test.ts` covering all six vertical request categories, tenant mismatch rejection, unknown field rejection, cross-tenant knowledge filtering, disabled-agent rejection, the six canonical agent registrations and retry-safe handoff replay.
- Full GitHub Actions run `52324110666` passed: Website Typecheck/Build, Agent Runtime Typecheck/Automated Tests, Marketplace API billing Typecheck/Tests and Clinic API Typecheck/Tests.
- Clinic API test fixtures now apply every migration in filename order and reset tenant-scoped tables in foreign-key-safe order. Added migration `0016_phase11_knowledge_document_tenant_key.sql` to enforce the composite parent key required by the clinic knowledge-chunk foreign key; this migration is committed but has not been applied to any database.
- Fixed Clinic knowledge search tokenization to use Unicode letter/number properties.

### Not completed / release blockers

- The shared workflow service is now wired to the authenticated Marketplace customer workspace for structured request intake across five business verticals. It is not yet wired into the production model-turn composition root, and Clinic AI still needs a safe appointment-repository adapter/approval path.
- Concrete tenant-owned read adapters and persistence adapters are still required for each vertical.
- Clinic AI can now look up open appointment slots, but actual appointment creation, cancellation or rescheduling still requires a separate staff-approved repository/action path. The read-only lookup is not a booking integration.
- Sales CRM connection, lead sync and follow-up remain excluded and belong to Phase 11 item 5.
- Real Estate property inventory and viewing calendar provider connections remain pending.
- Restaurant authoritative menu, table availability and reservation provider connections remain pending.
- E-commerce verified customer/order lookup and store order/return provider connections remain pending.
- Local Business service catalogue, staff availability and booking calendar connections remain pending.
- The existing customer workspace frontend is not yet wired to the new `/api/customer/agent-workflows/:agentSlug/requests` endpoint; the endpoint is source-ready but needs UI integration.
- Provider credentials, per-tenant connection ownership/scopes/rotation, runtime enable enforcement in the model-turn gateway, staff dashboard assignment/notifications and end-to-end verification remain pending.
- Full GitHub Actions run `52442593265` passed on the corrected branch head: Website Typecheck/Build, Agent Runtime Typecheck/Automated Tests, Marketplace API Typecheck/Tests and Clinic API Typecheck/Tests. The six agent definitions remain disabled in the runtime catalogue; Marketplace request intake is gated by each tenant's active assignment, enable preference and handoff setting. Migrations `0013` (Marketplace) and `0016` (Clinic API) are source-only and have not been applied; no production database was touched and no deployment was made.

### Current truthful status

**Shared workflow foundation added; item 4 remains IN PROGRESS.** The new service is source code, not proof of live provider integration or production operation. Keep all six agent definitions disabled until concrete adapters, authenticated route wiring, tests and owner approval are complete.


## Additional source implementation — tenant-owned vertical catalog and read-only lookup (2026-12-29)

- Added Marketplace migration `0014_phase11_vertical_catalog_records.sql` for tenant-owned, auditable catalog records. Supported record types are property, restaurant menu item, ecommerce product, local-business service and business policy.
- Added `apps/marketplace-api/src/vertical-catalog.ts` with D1-backed read-only adapters for Real Estate, Restaurant, E-commerce product catalogue and Local Business. Reads are scoped by the verified tenant and vertical; returned fields are explicitly allowlisted.
- Wired these adapters into `createMarketplaceVerticalWorkflowService`.
- Added authenticated customer workspace APIs:
  - `GET /api/customer/vertical-catalog` (optional vertical filter)
  - `POST /api/customer/vertical-catalog` (tenant-scoped, bounded allowlisted record creation)
  - `PATCH /api/customer/vertical-catalog/:id` (archive/activate a tenant-owned record)
  - `POST /api/customer/agent-workflows/:agentSlug/lookup` (read-only lookup, only for an assigned active and tenant-enabled agent)
- Added automated tests for vertical adapter registration, tenant-scoped SQL bindings, allowlisted result fields and malformed-record handling.
- These catalog records are tenant-maintained source data, not external provider connections. They do not prove live property availability, restaurant table availability, ecommerce order status, staff calendar availability or booking confirmation. Ecommerce adapter currently exposes product/policy catalogue only; verified customer/order lookup still requires a store provider and customer-authentication integration.
- Migration `0014` is source-only and has not been applied to any database. No production database, deployment, credentials or `main` branch were touched.

### Remaining blockers after this slice

1. Customer workspace frontend still needs catalog management, request inbox, assignment and handoff UI.
2. Clinic appointment creation/confirmation requires a separate staff-approved appointment repository/action adapter; the current clinic tool is read-only availability lookup.
3. Real Estate viewing calendar/provider connection and authoritative availability still require a selected provider and tenant-owned credentials.
4. Restaurant reservation/availability connection still requires a selected provider and tenant-owned credentials.
5. E-commerce verified customer/order/return connection still requires a selected store provider, authentication contract and tenant-owned credentials.
6. Local Business staff calendar and booking connection still requires a calendar/booking provider and tenant-owned credentials.
7. Sales CRM remains deliberately excluded from item 4; CRM provider integration remains item 5. The current CRM-free lead intake and staff handoff can be used without claiming CRM synchronization.
8. Tenant enablement is enforced on the new authenticated request and lookup APIs, but the model-turn runtime gateway and all customer-facing frontend entry points still need to enforce the same authoritative setting.
9. End-to-end tests, migration validation and consolidated Phase 12 testing remain pending. Do not run remote migrations or enable live agents without owner-approved staging credentials and a test tenant.

### Updated decision

**Item 4 remains IN PROGRESS.** Source-level catalog and read-only lookup capability has been added for four non-clinic verticals, and the CRM-free Sales lead intake remains available through the existing request queue. Provider-dependent write/confirmation workflows, clinic booking, frontend integration, runtime gateway enforcement and full end-to-end verification are not complete.


## Customer workspace frontend wiring — 2026-12-29

- Added an **Agent workflows** section to `src/pages/CustomerDashboard.tsx`.
- The workspace now loads and displays the tenant-scoped vertical request inbox and catalog records.
- Added a bounded catalog-entry form for tenant-owned Real Estate property, Restaurant menu, E-commerce product and Local Business service records, plus archive controls.
- Added a five-vertical workflow request form wired to authenticated `POST /api/customer/agent-workflows/:agentSlug/requests`. It sends the correct vertical request type/payload and a single matching idempotency key in both header and body.
- Added staff request status controls using the existing tenant-scoped PATCH route; server-side role checks remain authoritative.
- The UI explicitly explains that catalog records do not verify live availability or confirm external actions. Agent request submission remains blocked unless that agent is assigned, active, tenant-enabled and handoff-enabled.
- This frontend is a workspace staff/owner interface; it is not a public customer chat widget and does not create a provider connection.

### Revised remaining work

- External provider connections and credentials remain required for Real Estate viewing calendars, Restaurant table/reservation systems, E-commerce verified orders/returns, and Local Business staff calendars/booking.
- Clinic appointment creation/confirmation remains pending a staff-approved repository/action path.
- Sales CRM synchronization and follow-up remain excluded from item 4 and stay in item 5.
- Runtime model-turn gateway enforcement, full staff assignment/notification/escalation, tenant-isolation integration tests, migration verification and consolidated Phase 12 tests remain pending.


## Real Estate Viewing Planner — implementation update (2026-12-29)

### Implemented on `feat/bishora-agent-app`
- Added tenant-scoped D1 schema for internal viewing slots and viewing requests.
- Added authenticated workspace APIs to create/list viewing slots, block/complete slots, create idempotent viewing requests, and approve/reject/cancel requests.
- Added overlap protection for assigned staff, slot capacity checks, tenant-scoped reads/writes, role-gated approvals, bounded input validation and audit events.
- Added Customer Workspace UI for slot creation, calendar listing, request submission and staff approval queue.
- Added tests for viewing interval validation (future start, positive duration, maximum four hours, malformed/past/reversed intervals).
- Viewing planner is an internal tenant calendar. External Google/Outlook calendar sync, notifications and public visitor booking are not claimed or enabled.

### Verification status
- GitHub Actions run is pending at the time this entry was written. Do not mark this item CI-passed until the run completes successfully.
- Migration `0015_phase11_real_estate_viewing_planner.sql` is source-only and has not been applied to any database.
- No production database migration, deployment, or `main` branch change was made.


## Item 6 — Local Business Booking Workflow (source implementation, 2026-12-29)

### Added in this implementation slice
- Added Marketplace migration `0023_phase11_local_business_booking_workflow.sql` for tenant-scoped local service booking slots, idempotent booking requests, and encrypted public chat sessions/transcripts.
- Added `apps/marketplace-api/src/local-business-bookings.ts` with authenticated workspace APIs to create/list/block/complete service slots, submit/list booking requests, and manager-only confirm/reject/cancel transitions.
- Added future interval validation (positive duration, maximum eight hours), tenant-scoped catalog service validation, active staff membership validation, assigned-staff overlap protection, slot capacity protection and idempotent request replay.
- Added audit events for slot creation, slot state changes, public booking requests and staff booking status changes.
- Mounted local booking APIs in the authenticated customer workspace.
- Added the Local Business booking planner to `src/pages/CustomerDashboard.tsx` with slot creation, assigned staff, booking request entry and manager approval queue.
- Added `apps/marketplace-api/src/public-local-business-chat.ts` with opaque expiring sessions, rate limits, encrypted transcript storage, tenant-enabled agent checks, service catalogue lookup, slot availability lookup and a pending-booking tool that requires explicit customer confirmation in the agent instructions.
- Mounted the public chat endpoints:
  - `POST /api/public/local-business/chat/sessions`
  - `POST /api/public/local-business/chat/messages`
- Added website route `/book/:tenantId` and the Local Business public booking chat page.
- Added booking interval validation tests and documented the setup and release boundary in the Marketplace API README.
- Added migration `0024_phase11_local_business_notifications_calendar.sql` for durable local-business notification outbox and Google/Outlook calendar sync jobs.
- Wired booking request/approval/rejection/cancellation events into the business-contact email/WhatsApp outbox and confirmed/cancelled events into the tenant calendar-sync queue.
- Extended the existing scheduled provider worker to process local-business notifications and Google/Outlook events with bounded retries, idempotent external event mapping and blocked-job recovery after OAuth connection.
- Added `docs/agents-platform/PHASE_11_LOCAL_BUSINESS_PROVIDER_SETUP.md` covering AI secrets, encryption, Resend, WhatsApp template configuration, Google/Outlook OAuth, staging verification and owner approval.

### Important boundaries / not yet complete
- Migration 0023 is source-only and has not been applied to local, staging or production D1.
- No deployment or live provider connection was performed.
- Email/WhatsApp delivery and Google/Outlook sync are source-wired to the existing provider worker, but require owner-controlled Resend, WhatsApp and Google/Microsoft OAuth configuration and authorised tenant connections before delivery can occur.
- The public AI chat requires owner-controlled AI model secrets and `PROVIDER_TOKEN_ENCRYPTION_KEY`; no secrets were added to source control.
- Booking requests are pending until a workspace manager confirms them. No customer notification is sent by this slice.
- Google Calendar / Outlook sync, WhatsApp / email notifications, recurring business hours, service duration/price rules, staff shift management and customer self-service rescheduling/cancellation are not yet integrated.
- Automated tests currently cover interval validation only. Database migration, endpoint, tenant-isolation, concurrent-capacity, public-chat tool and end-to-end tests must be added/run in the consolidated verification stage.
- The Local Business Agent must be assigned, activated and tenant-enabled with human handoff enabled before public chat sessions can be created.

### Current truthful status
**Local Business booking foundation and public AI chat source code added; item 6 remains IN PROGRESS.** Do not mark it complete or production-ready until the migration, owner-controlled secrets, provider connections (if required), comprehensive testing and staging approval are completed.


### Verification update (2026-12-29)
- GitHub Actions workflow `BISHORA Agent Platform CI` passed on implementation commit `d8579c2a025828470e4bec927700b0c50cbf0139`.
- Successful stages: website typecheck/build, agent-runtime typecheck/tests, Marketplace API typecheck/tests, and Clinic API typecheck/tests.
- Follow-up commits after that passing run update documentation only; no production migration or deployment was performed.
- The passing CI is not a substitute for D1 migration execution, provider credential setup, live provider verification or comprehensive local-business end-to-end tests.


### Follow-up hardening — 2026-12-29
- Corrected migration 0023 so public AI-chat booking requests may be stored without a signed-in customer user; staff actor identity remains recorded separately in the audit event.
- Added route-level tests for tenant permission denial, staff restrictions on slot creation and booking approval, malformed date-range rejection, and unsupported booking states.
- Public chat request bodies are now bounded to 12 KB and parsed as strict UTF-8 JSON.
- Public chat message quota is reserved atomically in D1 before model execution, preventing concurrent requests from exceeding the 40-message session cap.
- Local booking notifications now enqueue separately for business contacts and customer contacts when the customer contact is a valid email address or phone number. Customer confirmation/rejection/cancellation notifications are no longer routed only to the business contact.
- Existing scheduled provider processing in `processRestaurantIntegrations` already drains the local-business notification outbox and Google/Outlook calendar-sync queue; the Marketplace scheduled handler invokes this worker every five minutes.
- The new changes are committed on the feature branch only. Their CI run is still being checked; no migration has been applied and no live provider has been connected.
