# BISHORA Agents — Product Blueprint

**Status:** Phase 0 — foundation and product definition  
**Product:** BISHORA Agents  
**First vertical:** Clinic AI Agent  
**Principle:** Build our own product and code. The supplied third-party clinic demo is a product reference only; no source code or proprietary assets are assumed.

## Product vision

Turn Bishora from a digital-services website into a multi-tenant AI-agent platform. Business owners discover agents, test a safe demo, request or configure a personal agent, and manage it through a customer workspace.

## Customer journey

1. Discover an agent in the public Agents catalogue.
2. Open its capability page and try a clearly-labelled sandbox demo.
3. Request a personal agent / trial.
4. Complete business onboarding and approve integrations.
5. Receive an isolated workspace with role-based access.
6. Configure knowledge, business hours, services, staff and automation rules.
7. Monitor conversations, bookings, handoffs and usage.

## Platform areas

- **Public marketplace:** agent catalogue, vertical pages, demo entry points, enquiry/activation CTA.
- **Demo runtime:** isolated fictional data; no real messaging, patient records or external actions.
- **Agent runtime:** model adapter, prompt/policy assembly, tool registry, conversation state, audit events and human handoff.
- **Business application:** tenant workspace, contacts, appointments, staff, services, settings and reports.
- **Integrations:** WhatsApp Business Platform, email, calendar and payment providers behind explicit adapters.
- **Control plane:** tenant provisioning, plans, usage limits, integration status, support and platform administration.

## First product: Clinic AI Agent

### Patient-facing capabilities
- Answer clinic FAQs from clinic-approved information.
- Explain services, doctors, consultation fees and operating hours.
- Collect appointment requests and check availability.
- Create, reschedule and cancel bookings only after confirmation.
- Escalate urgent, uncertain or sensitive requests to clinic staff.
- Send booking confirmations and reminders through configured channels.

### Clinic operations
- Admin, doctor and receptionist roles.
- Doctor schedules, services, appointment slots and leave.
- Patient directory with minimum necessary information.
- Appointment calendar and status workflow.
- Conversation inbox and human handoff.
- Audit trail for booking changes and outbound messages.
- Basic operational reports.

### Safety boundaries
- The agent is not a doctor and must not diagnose, prescribe or recommend treatment.
- Emergency symptoms must trigger a clear instruction to seek urgent local medical help and alert clinic staff where configured.
- Do not expose one clinic's records to another tenant.
- Require explicit confirmation before booking changes or sending consequential messages.
- Demo uses fictional records only.

## Technical direction

The current public website is a static React + Vite + TypeScript SPA. Keep the marketing site deployable as a static frontend. Add the Agents experience as a route/module, while the authenticated product API and background jobs live in a separate backend service.

Recommended staged architecture:
- Frontend: existing React + TypeScript app.
- API: TypeScript service with schema validation and authenticated endpoints.
- Database: PostgreSQL with tenant-scoped records and migrations.
- Auth: managed authentication with role-based access; never trust client-supplied tenant IDs.
- Agent orchestration: provider-neutral model adapter plus allow-listed tools.
- Jobs: durable queue for reminders and scheduled tasks.
- Integrations: provider adapters with webhook signature verification.
- Observability: structured logs, audit events, usage metering and error monitoring.

Provider selection is deliberately not locked until pricing, free-tier limits, data location, secrets handling and production requirements are verified.

## Delivery phases

### Phase 0 — foundation (current)
- Create isolated development branch.
- Document product boundaries, data model and first vertical scope.
- Preserve the existing production site and default branch.

### Phase 1 — public marketplace foundation
- Add Agents navigation and catalogue route.
- Add clinic agent detail page and safe scripted demo.
- Add enquiry / trial request flow (no claims of live AI integration yet).

### Phase 2 — clinic application foundation
- Define database migrations, tenant model, users and roles.
- Build clinic settings, doctors, services and schedules.
- Implement deterministic appointment availability and conflict prevention.

### Phase 3 — AI and messaging
- Add model provider adapter and guarded tool calling.
- Add knowledge base ingestion and retrieval.
- Add WhatsApp integration only after business account credentials and template approvals.
- Add reminders via durable scheduled jobs.

### Phase 4 — customer onboarding and launch
- Tenant provisioning, billing/plan limits, support and admin console.
- Security review, test coverage, backup/restore and production deployment.
- Pilot with a consenting clinic before public sale.

## Non-goals for the first release

- Autonomous medical diagnosis or prescribing.
- Real patient data in public demos.
- Unapproved WhatsApp automation or unofficial WhatsApp Web bots.
- Claiming integrations, reminders or AI actions work before they are connected and tested.
- Deploying changes directly to the production branch without review.

## Definition of done for the first public demo

- Agents page is accessible on mobile and desktop.
- Clinic agent capabilities and limitations are clear.
- Demo uses fictional data and cannot contact real people.
- Trial enquiry validates input and has a clear next step.
- Existing site routes and build remain healthy.
