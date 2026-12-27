# Phase 1 — Platform Foundation Progress

Working branch: `feat/bishora-agent-app`

Rule: a task is marked complete only after its implementation and required verification have both passed. A source file existing is not proof that it compiles or is safe for production.

## Checklist

- [x] Product blueprint and platform architecture documents are present.
- [x] Separate-branch workflow is documented; no production merge/deploy is authorized.
- [~] Runtime types, agent registry, tool registry and execution lifecycle are implemented; compilation and tests are pending.
- [~] Error model, input validation, tool allowlist/role checks and external-action confirmation are implemented; test coverage is pending.
- [~] Model and tool deadlines now abort through AbortSignal and enforce a bounded caller response; adapters must honor the signal to stop underlying work. Timeout/idempotency tests are pending.
- [~] Explicit runtime configuration and fail-closed feature flags are implemented; validation tests are pending.
- [x] Runtime developer setup and host integration contract are documented.

Legend:
- `[x]` verified/documented foundation is present.
- `[~]` implementation is present but not yet verified by the consolidated OpenCode run.
- `[ ]` not started.

## Files added or changed in this phase

- `apps/agent-runtime/src/index.ts` — runtime timeout/cancellation hardening and provider/tool cancellation contract.
- `apps/agent-runtime/src/config.ts` — validated limits and fail-closed feature flags.
- `apps/agent-runtime/README.md` — local setup, host integration and safety requirements.
- `docs/agents-platform/PHASE_1_PROGRESS.md` — this checklist.

## Verification still required

The owner requested one consolidated OpenCode verification pass later. Do not mark the pending items complete before that pass. It must include:

1. Runtime TypeScript typecheck with the existing strict compiler settings.
2. Unit tests for duplicate agent/tool registration and enabled-agent filtering.
3. Authorization tests for tenant mismatch, role mismatch and tool allowlist enforcement.
4. Input validator rejection and external-action confirmation tests.
5. Timeout tests proving callers receive a bounded failure even when a mock adapter ignores AbortSignal.
6. Cancellation tests proving cooperative adapters receive an aborted signal.
7. Configuration tests for defaults, valid overrides, invalid bounds and fail-closed feature flags.
8. Regression checks that existing clinic booking behavior and public website build remain unchanged.

## Explicitly not part of Phase 1

- Selecting a production identity provider.
- Connecting Firebase Authentication or provisioning cloud resources.
- Enabling live OpenAI calls or adding API credentials.
- Production database setup, real tenant onboarding or real patient data.
- WhatsApp, billing, deployment, merge or production launch.

Those require later phases and, where relevant, explicit owner approval.
