# Phase 2 — Agent Runtime Engine Progress

Master checklist source: BISHORA Agents Platform Master Roadmap. Original ten task names and order are preserved.
Working branch: `feat/bishora-agent-app`
Testing policy: test source files have been authored/updated but have NOT been executed. Consolidated verification remains scheduled after all phases, as requested.

## Original 10-task checklist

- [x] 1. AI Model Provider integration layer — provider-neutral model contracts, registry, server-side provider factory and integrated AgentTurnService are present. Host API route and authenticated production wiring remain.
- [x] 2. OpenAI/Gemini जैसे providers के adapters — OpenAI Chat Completions and Gemini generateContent adapters support text, usage and structured function calls. Live credentials/provider verification remain.
- [x] 3. Model selection और configuration — tenant allowlists, model/token bounds, D1 tenant policy and effective-date pricing repositories are present. Admin configuration UI, audit workflow and atomic spend reservations remain.
- [x] 4. Prompt management system — versioned prompt registry, safe context assembly and D1 prompt reader are present. Prompt authoring UI, approval and rollout workflow remain.
- [x] 5. Tool calling और permission system — bounded provider-neutral tool-call loop supports up to four rounds/eight calls; agent allowlist, principal role, tenant checks, input validators and external-action confirmation callback are enforced. Tool catalogue/admin UI and full user confirmation UX remain.
- [x] 6. Conversation memory — tenant-scoped memory service and D1 repository are integrated into AgentTurnService. Retention automation, encryption/key lifecycle and user history controls remain.
- [x] 7. Knowledge Base / document retrieval — tenant-scoped D1 documents, bounded chunking and title-weighted keyword retrieval are integrated. PDF/DOC parsing, OCR, embeddings/vector retrieval, ranking evaluation and upload UI remain.
- [x] 8. Token usage और cost tracking — provider token usage, safe cost estimation, D1 usage totals, tenant budgets and preflight blocking are present. Atomic concurrent reservations, alerts, invoicing and customer billing remain.
- [x] 9. Agent logs और failure recovery — tenant-scoped allowlisted event metadata, run start/success/failure events and bounded transient retry helper are present. Central dashboard, alerting, dead-letter queue and workflow replay remain.
- [x] 10. Human handoff system — tenant-scoped lifecycle, D1 queue, staff assignment and priority support are present. Staff notifications, SLA timers, escalation and dashboard remain.

## Phase 2 implementation files

- `apps/agent-runtime/src/providers.ts` — provider registry.
- `apps/agent-runtime/src/provider-adapters.ts` — OpenAI/Gemini text and function-call adapters.
- `apps/agent-runtime/src/provider-registry-factory.ts` — server-only secret-injected provider factory.
- `apps/agent-runtime/src/model-selection.ts` — tenant model allowlist and selection validation.
- `apps/agent-runtime/src/prompts.ts` — versioned prompt registry and safe context assembly.
- `apps/agent-runtime/src/conversation-memory.ts` — tenant conversation memory service.
- `apps/agent-runtime/src/knowledge-base.ts` — document chunking and tenant-scoped retrieval service.
- `apps/agent-runtime/src/usage-metering.ts` — token usage and safe cost accounting.
- `apps/agent-runtime/src/budget-guard.ts` — fail-closed tenant budget preflight.
- `apps/agent-runtime/src/agent-observability.ts` — allowlisted event logging and bounded retry helper.
- `apps/agent-runtime/src/human-handoff.ts` — handoff lifecycle.
- `apps/agent-runtime/src/agent-turn-service.ts` — integrated tenant-scoped turn composition.
- `apps/clinic-api/migrations/0004_agent_runtime_persistence.sql` — D1 tables for memory, chunks, usage, events, handoffs, prompts, model policies, pricing and tenant budgets.
- `apps/clinic-api/src/agent-runtime-store.ts` — D1 repositories, including ranked knowledge search and handoff queue/assignment.
- `apps/agent-runtime/test/phase2-runtime.test.ts` — authored provider, model, prompt, tool-call, memory, chunking, budget, usage, retry and handoff tests.
- `apps/clinic-api/test/clinic-api.test.ts` — D1 integration coverage authored for runtime persistence.

## Current status

All 10 original Phase 2 checklist items now have their requested implementation in the shared runtime: provider adapters, model policy, prompts, structured tool loop, memory, knowledge retrieval, usage/cost accounting, event/retry handling and human handoff. Phase 2 implementation is complete on this branch. Verification is intentionally deferred until the owner's consolidated final test run. This does not mean production-ready: authenticated host API wiring, live provider checks, atomic budget reservations, vector search, file parsing and staff notifications remain separate integration/operations work. No live provider request, production D1 migration or deployment has occurred.

## Follow-up items for final verification and later platform integration

1. Run consolidated TypeScript checks, unit tests, D1 migrations and integration tests on the development workstation.
2. Fix every compile/test/migration failure discovered.
3. Wire the service to authenticated host API routes and verified tenant sessions.
4. Configure provider API secrets server-side and perform controlled live provider verification.
5. Add atomic spend reservations and budget alerts.
6. Complete file ingestion (PDF/DOC), vector retrieval and relevance evaluation.
7. Complete handoff notifications, staff UI and SLA handling.
8. Review data retention/encryption and clinic privacy requirements before any real patient data.
9. Keep production feature flags off and do not deploy until explicit approval.

No change has been made to `main`; all work remains on `feat/bishora-agent-app`.
