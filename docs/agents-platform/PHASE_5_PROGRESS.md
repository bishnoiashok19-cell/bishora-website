# Phase 5 — BISHORA Admin Dashboard Progress

Status: STARTED — platform admin control-plane foundation in progress. No tests, typechecks, builds, migrations or deployment have been run.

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

## Current status

- Phase 5 checklist and implementation sequence recorded.
- Implementation has started; no Phase 5 checklist item is marked complete yet.
