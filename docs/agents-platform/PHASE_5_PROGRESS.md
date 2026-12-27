# Phase 5 — BISHORA Admin Dashboard Progress

Status: IN PROGRESS — backend control-plane foundations and an initial Admin Dashboard UI have been added. No tests, typechecks, builds, migrations or deployment have been run.

## Canonical Phase 5 checklist (exactly as approved)

1. Platform super admin
2. All customers और tenants
3. All agents management
4. Agent publish/pause controls
5. Customer subscription management
6. Usage और API cost monitoring
7. Error logs और audit logs
8. Support और customer management

## Implementation sequence

### Work package 5.1 — Privileged platform identity
- Separate platform-admin identity from customer workspace roles.
- No customer role, tenant header or client-side flag may grant platform access.
- Provision platform admins through a controlled server/database operation; no public self-promotion endpoint.
- Define distinct roles and permissions for super admin, agent manager, billing operator, support operator and read-only auditor.
- Record privileged actions in a platform-level audit trail.

### Work package 5.2 — Tenant/customer directory
- Paginated tenant directory with business type, lifecycle state and creation date.
- Search by business name/contact email with safe field selection.
- Tenant detail view must not expose secrets or unnecessary customer/patient content.
- Support actions must be explicit, permission-gated and audited.

### Work package 5.3 — Agent catalog and lifecycle
- Central catalog with stable slug, vertical, display name, version, visibility and lifecycle state.
- Publish/pause controls with confirmation, role checks and audit.
- Pausing marketplace visibility must not silently delete customer data or alter an existing tenant's assignment.

### Work package 5.4 — Subscription management
- Subscription and plan records with status, dates, entitlements and provider reference.
- No real charge, refund, plan purchase or payment-provider integration until commercial/provider approval.
- Manual changes require billing permission, reason and audit event.

### Work package 5.5 — Usage and API cost monitoring
- Aggregate existing usage ledger by period, tenant, agent and provider.
- Distinguish recorded provider cost from estimates; never fabricate missing cost data.
- Add quota/cost controls only after pricing and provider cost rules are approved.

### Work package 5.6 — Error/audit observability
- Structured, redacted operational events; no tokens, secrets, patient details or raw message content.
- Filter by severity, service, time and correlation identifier.
- Platform audit records are append-only from application routes.

### Work package 5.7 — Support operations
- Support ticket lifecycle, assignment, priority and internal notes.
- Customer-facing data remains tenant-scoped; platform staff access is separately permissioned and audited.
- No impersonation or unrestricted customer-account access.

## Security and implementation rules

- All changes only on `feat/bishora-agent-app`; never touch `main`.
- Platform admin is a separate control plane, not a customer workspace role.
- Server-side authorization is mandatory on every admin endpoint; frontend route guards are usability only.
- No public endpoint may create/promote a platform admin.
- No destructive tenant action, real billing action, production deployment or paid integration without explicit approval.
- Use synthetic data only for development.
- Do not run tests/typechecks/builds/migrations until the consolidated verification pass after all phases, per owner instruction.
- Do not mark any item tested or production-ready without actual verification.

## Work implemented so far (code added; not tested)

### Platform admin identity and authorization
- Added platform_admins with separate platform roles and active/suspended/revoked states.
- Added Firebase ID token signature verification (RS256, issuer/audience/expiry checks) for platform routes.
- Platform access is looked up by verified Firebase UID and matching email in the server-side platform_admins table.
- Customer workspace roles and tenant headers do not grant platform access.
- No public platform-admin self-registration or promotion route exists.

### Admin API foundation
- GET /api/platform/admin/session — current platform-admin identity and permissions.
- GET /api/platform/admin/overview — tenant, published-agent, subscription and recorded usage summary.
- GET /api/platform/admin/tenants — paginated/searchable tenant directory.
- GET /api/platform/admin/agents — catalog listing.
- POST /api/platform/admin/agents — create a new catalogue entry as draft.
- PATCH /api/platform/admin/agents/:slug — role-protected draft/publish/pause/archive visibility change with mandatory reason and audit event.
- POST /api/platform/admin/agents/:slug/assignments — assign a published agent to a tenant with audit.
- GET /api/platform/admin/subscriptions and /plans — subscription and active plan listings.
- POST /api/platform/admin/subscriptions and PATCH /:id — audited manual subscription records/status changes; no payment is collected.
- GET /api/platform/admin/usage — recorded ledger aggregation by tenant, agent and provider.
- GET /api/platform/admin/audit — platform admin audit events.
- GET /api/platform/admin/support — support ticket listing.
- POST /api/platform/admin/support and PATCH /:id — create/update support ticket, with audit.

### Admin Dashboard UI
- Added `/platform-admin` route and Firebase sign-in screen.
- Server-side session verification gates the workspace; UI navigation is filtered by returned permissions.
- Overview, customer search/list, agent catalogue/create/publish/pause/archive/assign, subscription create/status change, usage, audit/error events and support ticket create/update screens.
- UI actions call protected APIs; no client-side role grants access.

### Database foundation
- Added migration 0003_platform_admin.sql for platform admins, agent catalog, plans, subscriptions, platform audit events, support tickets/notes and redacted operational event metadata.
- Seeded known agent slugs as unpublished drafts only; no agent is automatically published.
- Platform admin accounts must be provisioned out-of-band after Firebase UID verification. Migration intentionally does not create a default super-admin.

### Additional implementation added in this pass (code added; not tested)
- Tenant detail API returns business profile, members, purchased agents and subscription summary; audited tenant lifecycle state changes support active/suspended/closed.
- Support ticket internal-note API is added; notes are private to platform admins and each note creation is audited.
- Agent semantic-version registry API supports version history and release creation; current catalogue version is updated with an audit event.
- Plan editing API supports plan name, amount, active state and JSON entitlements with permission checks and an audit reason.
- Per-tenant monthly usage budget storage and audited budget update/read APIs are added. These are configuration records only; no spend calculation or automatic blocking is claimed.
- Migration 0004 adds tenant lifecycle fields, agent version history and usage budget storage.
- Admin UI now opens tenant detail and provides lifecycle controls, and allows platform staff to add internal support notes.

### Still incomplete within Phase 5
- Tenant detail page is currently a raw structured detail panel; polished management UX and member-level operations remain.
- Execute the secure initial super-admin provisioning procedure in the controlled D1 environment (runbook is documented; actual provisioning waits for verified Firebase UID and explicit approval).
- Support ticket assignment UI remains basic; internal-note API and UI action are now implemented.
- Subscription entitlement enforcement into customer agent access remains incomplete; plan editing API exists, but no payment integration.
- Operational error-event ingestion pipeline and severity/time filters remain incomplete; current dashboard can display only events already present in the operational-events table.
- Agent version create/history API exists; release compatibility policy, rollback and bulk assignment management remain incomplete.
- Provider-reported cost ingestion, spend drill-down, budget threshold calculations and alerts remain incomplete.
- End-to-end RBAC, security, tenant-isolation and UI verification during the final consolidated test pass.
- Firebase project/API URL configuration and out-of-band first super-admin provisioning.

No Phase 5 checklist item is marked fully complete yet.
