# BISHORA Agent App — Platform Architecture

Status: Planning and implementation blueprint. This document does not claim production-ready functionality.

## Product definition

BISHORA Agent App is a multi-tenant SaaS platform where businesses can discover, trial, configure, purchase and operate specialized AI agents. The first vertical is clinics. The platform must support additional verticals without duplicating authentication, billing, agent orchestration, tenant isolation or observability.

## Product surfaces

1. Public marketplace: agent categories, product pages, capability descriptions, demo requests and trial entry points.
2. Tenant workspace: each customer business manages its own agents, knowledge, integrations, users and usage.
3. Role-specific workspaces: clinic admin and doctor experiences are the first role-specific workspaces.
4. Platform operations: BISHORA operator tools for tenant provisioning, plan management, support and platform health. This is a separate privileged control plane and must not be confused with a customer clinic admin.
5. Agent runtime: server-side orchestration of model calls, tools, knowledge retrieval, policy checks and human handoff.
6. Integration layer: provider adapters for identity, model providers, messaging, calendar and payments.

## Core architectural principles

- Multi-tenancy is enforced in backend data access, not by frontend filtering.
- Tenant and role context comes only from verified identity and active membership.
- Every agent execution has an explicit tenant, agent, user/session, policy and correlation context.
- Model providers are accessed through a provider-neutral adapter; provider keys remain server-side.
- Tools are allowlisted, schema-validated and permission-checked before execution.
- High-impact actions (booking, cancellation, outbound messaging, payment changes) require deterministic validation and, where appropriate, explicit human confirmation.
- Conversation history and business knowledge are tenant-scoped. Never mix retrieval across tenants.
- Patient/customer PII is minimized, access-controlled, retained only under a defined policy and excluded from logs/analytics by default.
- All customer-facing AI output is clearly identified as AI-assisted where appropriate; the agent must not invent availability, prices, medical facts or completed actions.
- Provider failures, model timeouts and tool errors must fail safely with clear user-facing fallbacks.
- Public marketing pages must distinguish planned capabilities from features actually live.

## Logical components

### Web application
- Public marketplace and product pages.
- Authenticated tenant workspace.
- Role-aware navigation and route guards for usability only; API remains the security boundary.
- Responsive lightweight UI compatible with low-powered devices.

### API gateway / application API
- Identity verification and session handling.
- Tenant membership resolution and RBAC.
- Tenant-scoped domain services.
- Rate limits, request validation, idempotency and abuse controls.
- Consistent error responses and request correlation IDs.

### Agent runtime
- Agent registry and versioned configuration.
- Model adapter interface.
- Prompt and policy assembly from trusted server-side configuration.
- Tool registry with JSON schemas, permission declarations and execution timeouts.
- Retrieval interface for tenant-scoped knowledge.
- Conversation/session persistence with retention controls.
- Human handoff and escalation.
- Evaluation traces that redact sensitive content.

### Domain modules
- Clinic: doctors, services, slots, appointments, patient contact and clinic settings.
- Future verticals: sales, real estate, restaurants, ecommerce and general services. Each must define its own domain schema and tool permissions.

### Data and infrastructure
- D1 initially for modest relational workloads, with explicit review of scale, backup, export and migration constraints before production.
- Object storage for approved files and knowledge assets, with tenant-scoped access.
- Queue/scheduled jobs for reminders and asynchronous tasks only after retry, deduplication and consent rules are designed.
- Secrets stored in platform secret management, never in source control or client bundles.
- Structured observability with PII redaction.

## Agent execution lifecycle

1. Authenticate caller or validate a scoped public demo session.
2. Resolve tenant, agent and permitted capability set.
3. Apply rate limits and input-size limits.
4. Load only tenant-authorized agent configuration and knowledge.
5. Build a bounded model request using server-side policy and context.
6. If a tool is requested, validate schema, permission, tenant scope and action risk.
7. Execute deterministic business logic; never trust model output as proof an action succeeded.
8. Confirm tool result from the domain service.
9. Persist only permitted conversation and audit metadata.
10. Return response with safe fallback on model/tool errors.

## Initial Clinic Agent capability boundaries

Phase 1:
- Public clinic information, active services and doctor discovery.
- Appointment slot discovery.
- Appointment booking with idempotency and database-level conflict protection.
- Staff authentication, clinic admin and doctor access after identity provider selection and security implementation.

Not yet available:
- Production login, dashboard, AI conversation runtime, WhatsApp/SMS/email, reminders, calendar sync, payments, rescheduling/cancellation API, clinical record management or production deployment.

The agent must not diagnose, prescribe, triage emergencies as a replacement for care, or claim a booking is complete without a successful booking API response. Emergency-related messages should direct users to local emergency services/clinic-approved escalation instructions.

## Security and privacy requirements

- Authentication provider decision must be documented before production login.
- MFA for privileged clinic administrators is strongly preferred.
- Tenant membership revocation must take effect promptly.
- Doctor records must be bound to a doctor membership server-side.
- Cross-tenant access must be denied and tested.
- Audit events must not contain patient names, phone numbers, medical notes, tokens or secrets.
- Private responses must be no-store.
- CSRF protection is required if cookie sessions are used.
- Rate limiting, abuse controls, data retention, deletion/export, backup/restore and incident response are release gates.
- Never use real patient data in development fixtures.

## Commercial model — decision pending

Potential packaging dimensions (not prices):
- Setup/onboarding fee.
- Monthly platform subscription by business/agent.
- Usage allowance and transparent overage for model/messaging costs.
- Optional integration/setup services.
- Trial with bounded messages, no real outbound actions and clear expiry.

Do not publish pricing or promise integrations until provider costs and operational support costs are measured.

## Implementation phases

A. Platform foundations: product blueprint, API contracts, tenant model, identity provider decision.
B. Security foundation: identity verification, memberships, RBAC, audit events and authorization tests.
C. Clinic operations: secure admin/doctor APIs, dashboard workflows and appointment management.
D. Agent runtime: provider adapter, policy engine, tool registry, knowledge retrieval, handoff and evaluations.
E. Clinic channel: web chat first; official WhatsApp Business Platform only after opt-in, templates, provider costs and webhook security are approved.
F. SaaS operations: tenant onboarding, plans, usage metering, billing, support and platform operations.
G. Additional verticals: add one vertical at a time using the shared runtime and isolated domain modules.

## Release gates

No production launch until:
- Full automated tests and typecheck pass on the complete repository.
- Authentication and tenant authorization are independently reviewed.
- Secrets, backups, monitoring, rate limits and incident handling are configured.
- Privacy notices, consent, retention and deletion flows are approved.
- Staging end-to-end tests pass with synthetic data.
- Costs for model, hosting, storage and messaging are understood.
- User explicitly approves merge and deployment.

## Decisions intentionally deferred

- Identity provider.
- Model provider and fallback strategy.
- Dashboard hosting/session topology.
- Messaging provider and WhatsApp onboarding.
- Billing provider and pricing.
- Production data region/retention commitments.
- Whether clinic receptionists are included in initial RBAC.
