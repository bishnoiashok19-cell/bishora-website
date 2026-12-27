# BISHORA Agent App — backend service contracts

Status: implementation contract for the feature branch. These are target contracts,
not a statement that endpoints are deployed or available.

## 1. Service boundaries

- **Identity adapter:** verifies login/session credentials and returns a trusted principal.
- **Tenant service:** resolves the tenant from the verified identity or a server-issued public demo token.
- **Agent catalog:** lists published agent products and public demo capabilities.
- **Agent runtime:** executes an enabled agent against a tenant-bound session.
- **Vertical service:** performs business operations (clinic appointments, sales leads, etc.).
- **Audit sink:** appends security and business events without storing sensitive message content.
- **Channel adapters:** web first; WhatsApp only through the official WhatsApp Business Platform.

The browser must never choose its own trusted tenantId, role, doctor scope, allowed tools,
model key, or provider credentials.

## 2. Identity and tenant resolution

Authenticated request:
1. Verify the session/JWT signature, issuer, audience, expiry and revocation state.
2. Load the account and active tenant membership from server-side storage.
3. Resolve role and doctor assignment from server-side membership records.
4. Construct the runtime principal server-side.
5. Reject missing, disabled, or ambiguous memberships.

Public demo request:
1. Issue a short-lived, opaque demo session server-side.
2. Bind it to one published agent and one synthetic demo tenant.
3. Apply strict request, tool, and token quotas.
4. Disable writes, personal-data collection, and cross-tenant lookup.
5. Expire and revoke the session server-side.

A public_visitor is never equivalent to an authenticated tenant member.

## 3. API contract (version 1 target)

### Catalog
- GET /api/v1/agents
  - Public: published agent cards only.
  - Response: items[] with id, vertical, name, summary, demoAvailable.
- GET /api/v1/agents/:agentId
  - Public: published product information and enabled demo capabilities.

### Demo
- POST /api/v1/demo-sessions
  - Input: { agentId }
  - Server binds the session to a synthetic tenant and returns an opaque session token.
- POST /api/v1/agent-sessions/:sessionId/messages
  - Input: { message, idempotencyKey }
  - Enforce body size, origin policy, per-session rate limit, quota and message limits.
  - Response includes messageId, status, reply, and handoffRequired.
  - Never claim a booking or external action succeeded until the vertical service confirms it.

### Tenant workspace
- GET /api/v1/tenant/agents
- GET /api/v1/tenant/agents/:agentId/settings
- PATCH /api/v1/tenant/agents/:agentId/settings
  - Authenticated tenant membership required.
  - Validate every setting against a server-side allowlist.
  - Secrets are write-only and must be stored in a secret manager, never echoed.

### Clinic vertical (target)
- GET /api/v1/clinic/appointments
- POST /api/v1/clinic/appointments
- PATCH /api/v1/clinic/appointments/:appointmentId
- POST /api/v1/clinic/appointments/:appointmentId/cancel
  - Every query and mutation is tenant-scoped.
  - Doctor role additionally filters to the assigned doctor.
  - Use idempotency keys for create/cancel operations.
  - Appointment state transitions must be validated in the service layer.
  - Patient details are returned only to roles permitted by the clinic policy.

## 4. Standard error envelope

Example:
{
  "error": {
    "code": "FORBIDDEN",
    "message": "This action is not available.",
    "requestId": "opaque-correlation-id"
  }
}

Do not expose stack traces, SQL errors, provider errors, secret names, or internal
tenant existence through public error responses.

## 5. Mandatory controls

- Authentication and server-side role resolution for tenant operations.
- Tenant isolation in every repository query and mutation.
- Doctor-level record scope where applicable.
- Input schema validation and output shaping.
- Rate limits for IP, account, tenant, session and expensive model operations.
- Idempotency for state-changing requests.
- CSRF/origin protection for cookie-authenticated browser requests.
- CORS allowlist; no wildcard credentialed CORS.
- Secrets only in server-side secret storage.
- Append-only audit events for access denials and state-changing operations.
- Consent, retention, export and deletion workflows before real patient data.
- No diagnosis, prescription, or emergency triage by the clinic agent.

## 6. Operational states

Agent lifecycle: draft -> configured -> tested -> published -> paused -> retired.

Tenant subscription lifecycle: trial -> active -> past_due -> suspended -> cancelled.

A paused, retired, suspended, or quota-exhausted agent must fail closed. Do not silently
fall back to a different tenant, model, or agent.

## 7. Release gates

Before a real clinic pilot:
- Complete authentication, membership and role enforcement.
- Complete tenant isolation and doctor-scope tests.
- Add rate limiting, idempotency and safe retry behavior.
- Add consent, privacy notice, retention, export and deletion.
- Add audit persistence and operational alerting.
- Verify official WhatsApp templates/consent if WhatsApp is enabled.
- Complete security review and restore-tested backups.
- Use synthetic data for all development and automated tests.
