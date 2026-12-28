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

## Phase 2 runtime capabilities (implementation foundation)

- Provider registry and server-side REST adapters for OpenAI Chat Completions and Gemini generateContent.
- Tenant allowlisted model selection with model output-token bounds.
- Versioned prompt templates and bounded context assembly. Business facts are explicitly labelled untrusted reference data.
- Tenant-scoped conversation-memory interfaces and D1 persistence.
- Tenant-scoped knowledge document ingestion and keyword retrieval. This is a baseline retrieval implementation, not embeddings/vector search.
- Token usage/cost estimation and D1 metering records.
- Tenant-scoped operational event logging and bounded transient retry helper.
- Human handoff lifecycle with tenant-scoped D1 persistence.

### Integration and deployment boundaries

- Provider adapters require server-side API secrets and have not been connected to a deployed secret store.
- Model pricing is supplied by trusted configuration; pricing values must be reviewed and refreshed before billing use.
- Keyword retrieval is not semantic/vector retrieval and needs relevance evaluation before production use.
- Prompt templates, conversation records, knowledge records, usage and events have D1 schema/adapters, but no production database migration has been run.
- Human handoff persistence exists; staff notifications, assignment UI and SLA escalation are not implemented.
- Tool calling remains a guarded domain tool registry; model-native tool-call orchestration and multi-step loop are not implemented yet.
- Do not enable runtime feature flags in production until the host API routes, identity integration, tests, observability and billing safeguards are complete.

## Integrated turn execution

`AgentTurnService` composes the tenant model policy, provider registry, prompt version, conversation memory, optional knowledge retrieval, spend guard, usage metering, event log and human handoff for a single turn. The host must create a verified `AgentSession` after authentication and inject server-side repositories and secrets.

### Tool execution

- OpenAI function calling and Gemini function declarations map into a provider-neutral tool-call contract.
- Runtime executes at most four tool-call rounds and eight total tool calls per turn.
- Tools are filtered by the agent's allowlist and principal role, then checked again by the registry.
- External side-effect tools remain blocked unless the host supplies a confirmation callback that verifies explicit user approval for that exact session and tool.
- Tool execution is disabled by default in runtime configuration.

### Knowledge retrieval

Documents are split into bounded overlapping chunks and stored under a tenant/document composite key. Retrieval uses tenant-scoped keyword matching with title-weighted ranking. This is not semantic/vector search; file parsing, OCR, embeddings, vector storage and relevance evaluation are still required for a production-grade knowledge pipeline.

### Spend controls and handoff

- Paid model execution is blocked unless a tenant budget and effective-date model pricing record exist.
- Usage totals and token costs are stored by tenant. Budget preflight is a guard, not an atomic reservation; concurrent requests can briefly exceed a hard limit until reservation accounting is implemented.
- `marketplace-quota.ts` now provides a private Cloudflare service-binding adapter for the Marketplace reservation/settlement endpoints. `AgentTurnService` accepts an optional `MessageQuotaPort`: it reserves before model execution, commits after a successful model response, and best-effort releases when execution fails.
- This is an injectable runtime integration slice, not a live connection. The actual Worker host still needs a private service binding, server-only `BILLING_INTERNAL_TOKEN`, and adapter injection into the `AgentTurnService` composition root. Runtime token/cost records still land in the Clinic API D1 ledger, separate from Marketplace subscription entitlements and customer billing views. Do not treat quotas or customer billing usage as end-to-end until host wiring, migration and integration tests pass.
- Human handoff records support tenant-scoped queue listing, staff assignment and priority. Notifications, SLA timers and staff UI remain outside this runtime package.

## Phase 11 business vertical foundations

`business-agents.ts` defines typed blueprints for Sales, Real Estate, Restaurant, E-commerce, Local Services and Custom Business agents. Each blueprint specifies bounded intake fields, tenant-approved knowledge requirements, read-only capabilities, approval-gated actions, default roles and activation requirements.

`buildVerticalInstruction` assembles a safety-bounded vertical instruction. It explicitly prohibits invented prices, availability, property/menu/order status and booking confirmation; cross-tenant disclosure; and unapproved external side effects.

`validateCustomAgentDraft` validates a custom agent draft against an allow-listed schema. It bounds list sizes and text lengths, validates allowed roles and data sensitivity, rejects unknown fields (including tenant/tool/publication settings), and rejects credential-like or sensitive-record field names. It creates a draft only; it does not persist, publish, activate or execute tools.

The Marketplace enquiry form and API now accept the Local Business Agent and Custom Business Agent Builder slugs. These remain planned catalogue/enquiry types, not live demos.

### Phase 11 limits

- No production-ready Sales/Real Estate/Restaurant/E-commerce/Local Services workflow is claimed.
- Domain APIs, repositories, authenticated tenant assignment, persisted configuration versions, knowledge integrations, CRM/store/property/reservation connectors, staff UI and external messaging still require implementation.
- The custom builder is currently a source-level validation foundation, not a visual workflow editor or deploy pipeline.
- Phase 11 test cases are authored but have not been executed. No typecheck, build, migration or deployment is claimed.


## Phase 11 — tenant draft and runtime registration foundation

- `createBusinessAgentDefinitions()` exposes all six business verticals as disabled runtime definitions with no tools. This is intentional: no provider integration or external action can run merely because a blueprint exists.
- Customer workspace APIs now support tenant-scoped custom-agent draft create/list/read/update and review-request operations. Firebase-authenticated membership and `agents:read` / `agents:configure` permissions are required; owner/admin role is required to request review.
- Drafts are stored with tenant ownership, version numbers, bounded JSON schema, and audit records. Optimistic version checks prevent silent overwrites. Unknown fields and credential/sensitive-record-like descriptions are rejected.
- Customer agent configuration now stores a tenant enable preference and validates bounded capability/handoff updates. The preference is not yet wired into a production execution gateway, so it must not be treated as a live activation switch.
- D1 migrations `0010_phase11_custom_agent_drafts.sql` and `0011_phase11_tenant_agent_toggle.sql` must be applied to an isolated test database and verified before any environment uses these endpoints.

Still not implemented: provider-specific CRM/property/reservation/store adapters, tenant runtime provisioning, platform review UI/approval, staff dashboard/handoff workflows, live messaging, and production activation. Tests are authored but have not been run; no typecheck/build/migration has been executed in this work.

## Not yet production-ready

No provider secrets, live model calls, production D1 migration, external action confirmation UI, atomic budget reservation, vector retrieval, notification channel or production deployment has been configured. The authored tests have not been run yet. Keep all runtime feature flags disabled in production until consolidated testing, authenticated host routes and operational controls are complete.
