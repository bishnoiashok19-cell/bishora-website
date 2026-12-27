# Phase 2 — Agent Runtime Engine Progress

Master checklist source: BISHORA Agents Platform Master Roadmap. Keep the original ten task names and order unchanged.
Working branch: `feat/bishora-agent-app`
Testing policy: no local or production test run is claimed. Consolidated verification will be performed after all phases, as requested.

## Original 10-task checklist

- [~] 1. AI Model Provider integration layer — provider-neutral ModelProvider contract and provider registry exist; adapters and runtime selection are implemented as foundations. Host execution wiring remains.
- [~] 2. OpenAI/Gemini जैसे providers के adapters — REST adapters implemented for OpenAI Chat Completions and Gemini generateContent. No API keys or live calls configured; no live provider verification.
- [~] 3. Model selection और configuration — tenant allowlist resolver, model enablement and output-token bounds implemented. Tenant model policy and effective-date pricing tables/repositories are now present; admin UI, policy change audit and pricing maintenance workflow remain.
- [~] 4. Prompt management system — versioned prompt registry and context assembly implemented. Versioned prompts now have a D1 read repository; authoring/version rollout UI and approval workflow remain.
- [~] 5. Tool calling और permission system — role/tenant/tool allowlist, input validation, external action confirmation and cancellation foundation exists from Phase 1. Provider-native tool-call parsing and multi-step orchestration remain.
- [~] 6. Conversation memory — tenant-scoped conversation service and D1 repository implemented. Retention automation, encryption/key lifecycle and user-facing history controls remain.
- [~] 7. Knowledge Base / document retrieval — tenant-scoped document service, D1 persistence and keyword retrieval implemented. File parsing, chunking, embeddings/vector retrieval, ranking evaluation and upload UI remain.
- [~] 8. Token usage और cost tracking — usage records, cost estimator and tenant totals implemented. Trusted current pricing catalogue, budget enforcement, alerts and customer billing integration remain.
- [~] 9. Agent logs और failure recovery — tenant-scoped event logging and bounded transient retry helper implemented. Central dashboards, alerting, dead-letter queue and idempotent workflow recovery remain.
- [~] 10. Human handoff system — tenant-scoped handoff lifecycle and D1 persistence implemented. Staff assignment, notifications, queue UI, SLA timers and escalation remain.

## Files added

- `apps/agent-runtime/src/providers.ts` — provider registry.
- `apps/agent-runtime/src/provider-adapters.ts` — OpenAI and Gemini REST adapters.
- `apps/agent-runtime/src/model-selection.ts` — tenant model allowlist and selection validation.
- `apps/agent-runtime/src/prompts.ts` — versioned prompt registry and context assembly.
- `apps/agent-runtime/src/conversation-memory.ts` — conversation memory service contract.
- `apps/agent-runtime/src/knowledge-base.ts` — tenant-scoped knowledge service.
- `apps/agent-runtime/src/usage-metering.ts` — token usage and estimated cost accounting.
- `apps/agent-runtime/src/agent-observability.ts` — event logging and bounded transient retry.
- `apps/agent-runtime/src/human-handoff.ts` — handoff lifecycle.
- `apps/clinic-api/migrations/0004_agent_runtime_persistence.sql` — runtime persistence schema.
- `apps/clinic-api/src/agent-runtime-store.ts` — D1 repositories for memory, knowledge, usage, events, handoffs, tenant model policy, effective-date pricing and versioned prompts.
- `apps/agent-runtime/test/phase2-runtime.test.ts` — provider, model, prompt, memory, knowledge, usage, retry and handoff tests.
- `apps/clinic-api/test/clinic-api.test.ts` — D1 persistence integration coverage added.

## Current status

Implementation foundations exist for all 10 checklist items. None are marked fully complete because integration, operational controls and consolidated verification remain. Test files have been authored but not executed, in accordance with the owner's request to test all phases together after development.

## Explicit limitations

- No provider API key configured; no OpenAI/Gemini live request made. Adapter headers protect server credentials from caller-supplied header overrides.
- No production D1 database migration or deployment.
- No vector database/embedding pipeline; retrieval is keyword-based baseline only.
- No staff handoff notifications or assignment dashboard.
- No provider-native tool-call orchestration loop.
- No cost budget enforcement, alerting or billing.
- No main-branch merge and no production launch.
