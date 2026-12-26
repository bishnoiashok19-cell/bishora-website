# BISHORA Agent App — Build Roadmap and Work Queue

This is the working sequence for the BISHORA Agent App branch. It is intentionally separate from main. All code and docs remain unmerged until reviewed and explicitly approved.

## Branch policy

- Working branch: feat/bishora-agent-app
- Starting point: current feat/bishora-agents-platform work, including Clinic API hardening and auth/RBAC planning.
- Never commit directly to main.
- Do not merge any pull request or deploy production without Ashok's explicit approval.
- OpenCode is reserved for one consolidated local verification pass when the owner returns.

## Existing work carried into this branch

- Public Agents marketplace and Clinic Agent product pages.
- Clinic API using Cloudflare Workers and D1.
- Initial clinic schema, seed and booking API.
- Booking hardening migration and automated API tests from the prior branch.
- Clinic authentication/RBAC architecture plan.
- This branch adds the broader Agent App platform architecture.

## Build sequence and acceptance criteria

### Workstream 1 — Secure clinic identity and access
Dependencies: identity provider decision; see CLINIC_AUTH_RBAC_IMPLEMENTATION_PLAN.md.

Deliverables:
- users, tenant_memberships and audit_events schema.
- Provider-neutral identity verification adapter.
- Central middleware for verified identity and active membership.
- Role policies for clinic_admin and doctor.
- Tenant/doctor scoped repository helpers.
- Tests for missing/invalid identity, wrong role, suspended tenant/membership, cross-tenant access and doctor-to-doctor isolation.

Acceptance:
- No client-supplied tenant, role or doctor ID can grant access.
- Existing public booking API behavior remains unchanged.
- All authorization tests pass.

### Workstream 2 — Clinic operations API
Deliverables:
- Admin read APIs for clinic, doctors, services, appointment lists and operational summaries.
- Doctor read APIs limited to assigned appointments and minimum patient contact fields.
- Mutations for appointment status, schedules, doctor/service management and staff invitations, each with role checks and audit events.
- Reschedule/cancel workflows with idempotency and database constraints.
- Pagination, filtering, rate limits and safe error handling.

Acceptance:
- Every private query includes tenant scope.
- Doctor queries include membership doctor binding.
- No PII in logs or audit metadata.
- Tests cover both allowed and denied access.

### Workstream 3 — Clinic dashboard frontend
Deliverables:
- Login, logout, session expiry and recovery/invite acceptance flows after provider selection.
- Role-aware application shell.
- Admin overview, appointments, doctors, services, availability, staff and audit views.
- Doctor overview, own appointments and permitted appointment actions.
- Empty, loading, error and mobile states.
- Accessibility and noindex treatment for private pages.

Acceptance:
- UI never treats client-side route guards as security.
- No patient data in analytics or browser console.
- Browser E2E tests use synthetic users and data.

### Workstream 4 — Shared Agent Runtime
Deliverables:
- Agent registry with vertical, version, enabled capabilities and tenant configuration.
- Provider-neutral LLM adapter and bounded timeout/retry behavior.
- Policy/context assembler.
- Typed tool registry with schema validation, permissions and risk classification.
- Tenant-scoped knowledge retrieval adapter.
- Conversation/session store with retention and deletion controls.
- Human handoff and safe fallback.
- Evaluation harness for tool correctness, hallucination resistance and tenant isolation.

Acceptance:
- The model cannot directly execute arbitrary SQL, network requests or code.
- Tool actions are deterministic and server-authorized.
- The system only reports success after a domain service confirms success.
- Cross-tenant retrieval tests pass.

### Workstream 5 — Clinic Agent web experience
Deliverables:
- Public demo with synthetic data and bounded capabilities.
- Authenticated clinic-specific agent configuration.
- FAQ/service/doctor discovery and booking flow.
- Booking confirmation from API result only.
- Escalation to staff for uncertain or sensitive cases.
- Clear disclosure that the visitor is interacting with an AI agent.

Acceptance:
- Demo cannot access real tenant/patient data.
- No diagnosis, prescribing or emergency-care substitution.
- No booking claim without a successful API response.

### Workstream 6 — Channels and integrations
Deliverables:
- Official WhatsApp Business Platform adapter, only after business verification and approved credentials.
- Webhook signature verification, replay protection and idempotency.
- Consent and opt-out tracking.
- Message templates and delivery-status handling.
- Email/SMS adapters only after provider and cost review.
- Calendar integration only with explicit tenant authorization.

Acceptance:
- No unofficial WhatsApp Web automation.
- No outbound messages without documented consent/authorized workflow.
- Secrets remain server-side.

### Workstream 7 — SaaS platform operations
Deliverables:
- Tenant onboarding and provisioning.
- Agent enable/disable and version management.
- Plans, entitlements, usage metering and invoices/payment integration.
- Platform support console with separate privileged roles.
- Usage/cost dashboards and tenant-level quotas.
- Backups, export/deletion, incident response and monitoring.

Acceptance:
- Platform operator access is distinct from clinic_admin.
- Usage is attributed to tenant and agent.
- No billing or plan promises before provider costs are verified.

### Workstream 8 — Additional vertical agents
Candidate order after Clinic:
- Sales and lead qualification.
- Real estate inquiry and visit scheduling.
- Restaurant inquiry and reservation.
- Ecommerce support and order status.
- General local-services lead intake.

Each vertical requires its own domain schema, tools, permissions, knowledge model, evaluations and demo fixtures. Reuse the shared runtime; do not copy clinic-specific business logic.

## Consolidated OpenCode verification — later

When the owner returns and OpenCode is available, run one full repository verification on feat/bishora-agent-app:
- inspect git diff and branch ancestry;
- install dependencies using lockfiles;
- run frontend and API typechecks/builds;
- run all unit, integration and D1 migration/seed tests;
- run security tests for tenant/role isolation;
- run browser E2E tests where configured;
- report every pass/failure with actual command output;
- fix issues only on this feature branch;
- commit and push only this feature branch;
- do not merge, rebase main or deploy.

Never report a test as passed unless it was executed.

## Owner decisions needed later

Do not block architecture preparation on these decisions, but do not implement production integrations without them:
1. Identity provider and plan.
2. LLM provider and monthly spend ceiling.
3. WhatsApp Business provider/account and consent model.
4. Billing provider, pricing and trial rules.
5. Production data retention and privacy policy.
6. Clinic onboarding and support process.

## Current state disclaimer

This roadmap is a plan, not evidence that all listed modules exist. The clinic booking API has a tested local foundation; authentication, dashboards, shared AI runtime, channels, billing and production operations remain incomplete until implemented and verified.
