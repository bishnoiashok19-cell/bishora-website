# BISHORA Clinic Agent — Authentication & RBAC Implementation Plan

Status: Architecture preparation only. No authentication is implemented by this document.

## Goals

Prepare the Clinic Agent for separate Clinic Admin and Doctor portals while preserving the existing public patient-booking API. Security must be enforced in the Worker API, never only in the frontend.

## Current verified baseline

- Clinic API is a Cloudflare Worker using D1.
- Public clinic discovery, doctors, services, slots and appointment booking exist.
- Booking hardening and local D1 tests are in place.
- Authentication, staff identity, memberships, private dashboard APIs and audit events are not yet implemented.
- Existing tenant-scoped database constraints and booking triggers are useful foundations, but SQLite/D1 does not provide row-level security.

## Proposed request architecture

1. A trusted identity provider authenticates users.
2. The browser receives a short-lived identity token or secure session according to the selected provider's recommended flow.
3. The Worker verifies identity server-side (signature, issuer, audience, expiry and applicable revocation/session state).
4. The Worker resolves the verified subject to an active tenant membership.
5. The Worker creates an immutable request context containing user ID, tenant ID, role, and (for doctors) the bound doctor ID.
6. Route policy checks permissions before calling tenant-scoped repository functions.
7. Repository functions require tenant context as an explicit argument and never accept a tenant ID as an authorization source from request JSON/query parameters.
8. Consequential mutations and their audit event are written atomically where supported by D1 batch/transaction semantics.

## Identity-provider decision — intentionally open

Do not select or hardcode an identity provider until a short comparison confirms:
- OIDC compatibility and Worker-side token verification support.
- MFA availability for Clinic Admin accounts.
- Invite-only staff onboarding and account recovery.
- Token/session revocation and role-change behavior.
- Data residency, privacy terms and processor obligations relevant to Indian clinic customers.
- Free-tier limits, production pricing and expected per-clinic cost.
- Secret management and local test support.

Never build a fake production login, trust unsigned JWT payloads, accept a client-supplied role/tenant, or commit credentials.

## Data model proposal

### users
- id (stable internal ID)
- identity_provider (provider key)
- identity_subject (provider subject; unique with provider)
- email_normalized (nullable where provider does not supply email)
- display_name (minimal profile data)
- status (active, suspended)
- created_at, updated_at

### tenant_memberships
- id
- tenant_id
- user_id
- role constrained to clinic_admin or doctor (receptionist can be added in a later migration)
- status constrained to invited, active, suspended, revoked
- doctor_id nullable; required for doctor role and forbidden for clinic_admin
- created_at, updated_at
- unique (tenant_id, user_id)
- composite doctor binding to doctors(tenant_id, id), backed by a matching unique key

### audit_events
- id
- tenant_id
- actor_user_id
- actor_role
- action
- entity_type
- entity_id
- request_id
- metadata_json (allowlisted operational metadata only; never patient name, phone, clinical notes, access tokens or secrets)
- created_at

Use indexes for tenant/time, actor/time and entity lookup. Audit rows should be append-only through application policy; do not expose audit writes to clients.

## Authorization rules

| Capability | Clinic Admin | Doctor |
|---|---|---|
| Clinic profile | Read/write own tenant | Limited read |
| Doctors/services | Manage own tenant | Read own relevant data |
| Appointments | All own-tenant appointments | Only appointments assigned to membership doctor_id |
| Patient contact | Minimum operational fields in own tenant | Minimum fields for own appointments only |
| Appointment status | Own tenant, permitted workflow | Own appointments, limited statuses |
| Memberships/invitations | Manage own tenant staff | No |
| Audit events | Read own tenant audit events | No |
| Platform settings | No | No |

Platform-level administration is a separate control plane and is not included in this Clinic Admin role.

## Mandatory API behavior

- 401 for missing or invalid authentication.
- 403 for authenticated users with insufficient role.
- 404 for cross-tenant or out-of-scope resources to avoid existence disclosure.
- Suspended tenant, user or membership must not access private data.
- Resolve tenant and role from verified identity plus active membership only.
- Doctor access must always include both authenticated tenant_id and authenticated membership doctor_id in the SQL predicate.
- Do not trust client-supplied tenantId, role, doctorId or clinicSlug for authorization.
- Use role-specific response serializers and minimum necessary patient data.
- Private responses: Cache-Control: no-store and X-Content-Type-Options: nosniff.
- Dashboard routes must be noindex and excluded from analytics that could receive patient data.
- If cookie sessions are chosen, implement Secure, HttpOnly, SameSite cookies, CSRF tokens and Origin checks. If bearer tokens are chosen, use short lifetimes and avoid persistent browser storage where practical.

## Implementation sequence

1. Decide identity provider and dashboard hosting/session topology.
2. Add users, tenant_memberships and audit_events migration plus fictional fixtures.
3. Implement provider adapter interface and verified identity middleware.
4. Implement membership resolution and centralized authorization policies.
5. Add authorization tests before private business endpoints.
6. Add read-only Clinic Admin and Doctor endpoints with tenant-scoped repositories and role-specific serializers.
7. Add audited mutations (appointments, schedules, doctors, services and memberships).
8. Add rate limiting, privacy/consent, retention, deletion and operational monitoring.
9. Build a separate lightweight dashboard app/shell with login, logout, recovery, role-aware navigation, noindex and analytics exclusion.
10. Complete API and browser E2E tests, security review, backup/restore and staging verification before production exposure.

## Required security test matrix

- Missing token/session -> 401.
- Invalid signature, issuer, audience, expiry or revoked session -> 401.
- Valid identity with no membership -> 403 or non-disclosing 404 according to route policy.
- Wrong role -> 403.
- Suspended user, membership or tenant -> denied.
- Admin accessing another tenant -> 404.
- Doctor accessing another tenant -> 404.
- Doctor accessing another doctor's appointment/patient -> 404.
- Client-supplied tenant, role or doctor ID cannot widen access.
- Membership role change/revocation takes effect promptly.
- Audit event is created for consequential mutation and contains no patient PII.
- Failed mutation does not leave a success audit event; mutation and audit write are atomic.
- Private responses are no-store and do not leak stack traces or database errors.

## Open decisions / required owner approval

- Identity provider and production plan.
- Dashboard host: same-site route/subdomain or separate app.
- Session strategy: secure cookie session or short-lived bearer token.
- Clinic onboarding and staff invitation workflow.
- Patient-data retention, deletion and consent policy.
- Whether receptionist role is required in the first release.

## Explicit non-goals for this preparation phase

- No production authentication or login has been implemented.
- No real user or patient records are included.
- No provider credentials or secrets are stored.
- No remote Cloudflare resources are provisioned.
- No dashboard frontend is implemented.
- No deployment, merge or production exposure is authorized.
