# BISHORA Agent Runtime

Provider-neutral runtime primitives for the BISHORA multi-tenant agent platform.

## Current scope

- Typed agent, principal, session, model and tool contracts.
- In-memory registries for agent and tool definitions.
- Role, tenant, tool allowlist and input validation checks before tool execution.
- Explicit confirmation gate for tools marked `external_side_effect`.
- Bounded model/tool deadlines with AbortSignal propagation.
- Explicit runtime configuration and fail-closed feature flags.

This package is a foundation, not a production-ready agent service. It does not implement an identity-provider-specific login/SSO flow, production tenant CRUD APIs, a model SDK, a knowledge base, billing, messaging or a deployed production audit sink. The session, identity, RBAC and D1 adapter modules are foundations and must be integrated with the selected identity provider and private routes.

## Local developer setup

Requirements: Node.js 20.19+ and npm.

From the repository root:

```bash
npm install
cd apps/agent-runtime
npm run typecheck
```

The repository-wide frontend checks are separate. The runtime has a Vitest suite; run `npm run check` here. The consolidated GitHub Actions workflow also checks the website and Clinic API.

## Host integration contract

1. Authenticate requests outside this package and construct the principal only
   from verified server-side identity and an active membership lookup.
2. Never accept tenant ID, role or doctor ID from browser request data as an
   authorization source.
3. Construct an immutable session with a verified tenant ID matching the
   principal's tenant ID.
4. Supply a model adapter that uses server-side credentials, honors
   `AbortSignal`, applies provider-specific output limits and maps provider
   failures to safe errors.
5. Supply tools whose implementations re-check tenant scope in the domain
   repository. Tool schemas are validators, not authorization.
6. Make every consequential mutation idempotent, audited and confirmed by the
   domain service before returning success.
7. Keep feature flags disabled until the corresponding host service, tests,
   monitoring and operational controls are ready.

## Timeout and cancellation behavior

The runtime enforces a deadline even if an adapter ignores cancellation, so
the caller receives a bounded failure. Adapters and tools must still honor the
provided `AbortSignal` to stop underlying network/database work and avoid
orphaned operations. A timeout is not proof that a side effect did not occur;
write operations must use idempotency keys and reconcile final state before
retrying.

## Safety boundaries

- Never expose provider keys in browser bundles or source control.
- Do not pass untrusted model output directly into SQL, shell, code execution
  or arbitrary network requests.
- Keep tenant data and retrieval strictly isolated.
- Do not claim an external action succeeded without authoritative domain
  confirmation.
- Clinic agents must not diagnose, prescribe or replace emergency care.
- Development and automated tests must use synthetic customer/patient data.
