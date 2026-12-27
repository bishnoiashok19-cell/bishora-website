# Phase 5 — BISHORA Admin Dashboard Progress

Status: IN PROGRESS — platform admin control-plane backend foundation added. No tests, typechecks, builds, migrations or deployment have been run.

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
- PATCH /api/platform/admin/agents/:slug — role-protected draft/publish/pause/archive visibility change with mandatory reason and audit event.
- GET /api/platform/admin/subscriptions — read-only subscription listing.
- GET /api/platform/admin/usage — recorded ledger aggregation by tenant, agent and provider.
- GET /api/platform/admin/audit — platform admin audit events.
- GET /api/platform/admin/support — support ticket listing.

### Database foundation
- Added migration 0003_platform_admin.sql for platform admins, agent catalog, plans, subscriptions, platform audit events, support tickets/notes and redacted operational event metadata.
- Seeded known agent slugs as unpublished drafts only; no agent is automatically published.
- Platform admin accounts must be provisioned out-of-band after Firebase UID verification. Migration intentionally does not create a default super-admin.

### Still incomplete within Phase 5
- Admin Dashboard frontend and navigation.
- Secure initial super-admin provisioning procedure and operational runbook.
- Tenant detail/support ticket create-update-assignment workflows.
- Subscription create/update and entitlement enforcement (read-only list exists only).
- Operational error-event ingestion pipeline and severity/time filters.
- Agent assignment/version management and publish/pause UI confirmation.
- Provider cost ingestion, model/API spend drill-down and budget alerts.
- End-to-end RBAC, security, tenant-isolation and UI verification during the final consolidated test pass.

No Phase 5 checklist item is marked fully complete yet.
