# Phase 8 — SaaS Business System Progress

Status: IN PROGRESS — billing database foundation and tenant-authenticated billing API source have been added. No payment provider is connected; no real charges, invoices or renewals are processed. No tests, typechecks, builds, migrations or deployments have been run.

## Canonical Phase 8 checklist

Preserve the owner's eight task names and order:

1. Free trial
2. Monthly/yearly subscription
3. Plan limits and quotas
4. Payment gateway
5. Invoices and payment history
6. Subscription renewal
7. Failed payment handling
8. Upgrade/downgrade controls

## Implemented in source (not verified)

### Database migration

Added `apps/marketplace-api/migrations/0005_saas_billing.sql`:
- Adds trial end, billing period, cancellation-at-period-end, scheduled next-plan and grace-period fields to platform subscriptions.
- Adds a partial unique index to prevent multiple current subscriptions per tenant.
- Adds tenant-scoped invoices and payment attempts with idempotency keys.
- Adds plan-change request history.
- Adds provider webhook event idempotency storage.
- Seeds a zero-cost Free plan with a 14-day trial allowance and starter entitlements.
- Migration is source only and has not been applied.

### Customer Workspace billing UI

Updated `src/pages/CustomerDashboard.tsx` under Usage & Billing:
- Loads tenant billing overview and active plan catalogue.
- Displays current subscription, plan, status and trial/period dates.
- Owner/admin controls to start a free trial, request a plan change and schedule/undo cancellation.
- Displays persisted invoice and payment-attempt history when records exist.
- Clearly indicates that online checkout is not enabled until a provider is configured.
- UI source is not yet verified and depends on migration 0005 being applied.

### Tenant billing API

Added `apps/marketplace-api/src/billing.ts` and mounted it from `apps/marketplace-api/src/index.ts`.

Routes:
- `GET /api/customer/billing/plans` — active plan catalogue and entitlements.
- `GET /api/customer/billing/overview` — current subscription, invoice history, payment attempts and plan-change requests.
- `POST /api/customer/billing/trial` — owner/admin-only, single-use workspace trial; defaults to the Free plan and enforces one current subscription.
- `POST /api/customer/billing/checkout` — intentionally fails closed with `PAYMENT_GATEWAY_NOT_CONFIGURED`; no fake checkout or payment is created.
- `POST /api/customer/billing/change-plan` — records an audited upgrade/downgrade request. Upgrade waits for payment confirmation; downgrade is scheduled for period end but is not yet automatically applied.
- `POST /api/customer/billing/cancel` — records or reverses cancellation-at-period-end; access is not altered by an unverified request.

Security:
- Reuses Firebase ID-token signature/issuer/audience/expiry/email verification checks.
- Resolves active tenant membership server-side from the selected workspace.
- Only business_owner/workspace_admin can start trials, request plan changes, checkout or cancel.
- Billing reads are tenant-scoped; write actions are audited.
- No card data is collected or stored by BISHORA.

## Plan limits and quota enforcement (source only)

A first server-side quota slice has now been added on `feat/bishora-agent-app`:

- Customer knowledge uploads enforce the effective plan's `knowledgeDocuments` limit before storing a file.
- Team invitations enforce the `teamMembers` limit using active memberships plus unexpired pending invitations.
- Platform-admin agent assignments enforce the effective plan's `agents` limit and do not double-count an already assigned agent.
- Effective entitlements come from the tenant's current trialing/active/past-due subscription; if no current subscription exists, the active Free plan is used as the baseline.
- Rejections return `PLAN_LIMIT_REACHED`; no overage charge or automatic upgrade is attempted.

This is source implementation only. Monthly message/request quota enforcement is not yet connected to an atomic runtime reservation path, and channel-specific quotas/overage policy remain open. No tests, typechecks, builds or migrations were run.

## Owner-facing Phase 8 status (7 items from the approved screenshot)

The seven-item view below is the current progress summary. "Partial" means source exists but the complete live workflow is not yet verified.

| # | Owner task | Status | What is present / what remains |
|---|---|---|---|
| 1 | Monthly/yearly subscription lifecycle | PARTIAL | Plan records carry monthly/yearly intervals; Free trial, cancellation-at-period-end and plan-change requests exist. Paid checkout, proration, provider-confirmed period transitions and a complete paid lifecycle remain. |
| 2 | Monthly messages quota enforcement | PARTIAL | Knowledge-document, team-member and agent-assignment limits plus an atomic monthly-message reservation/settlement API and D1 ledger now exist in source. Agent Runtime is not yet connected to the Marketplace API, and the integration is unverified. |
| 3 | Payment Gateway integration | BLOCKED — OWNER INPUT | Checkout intentionally fails closed. A provider choice, merchant onboarding/KYC, credentials and webhook secret are required. No real charge is attempted. |
| 4 | Invoice generation and history | PARTIAL | Invoice/payment tables and tenant-scoped history API/UI exist. Actual invoice issuance, invoice numbering policy, tax/GST rules, PDF/email delivery, refunds and credit notes remain. |
| 5 | Automatic renewal | NOT COMPLETE | No recurring payment mandate or renewal scheduler is connected. The new hourly lifecycle job does not charge or renew subscriptions. |
| 6 | Failed-payment retry and recovery | NOT COMPLETE | Payment-attempt schema can store outcomes, but verified provider webhooks, retry schedule, dunning, grace-period recovery and suspension flow are not connected. |
| 7 | Automatic upgrade/downgrade application | PARTIAL | Upgrade/downgrade requests are recorded. Downgrades have a scheduled period-boundary application path anchored to the previous period end; upgrades remain pending verified payment confirmation. |

### New source implementation — scheduled lifecycle housekeeping

- Added an hourly Cloudflare Worker scheduled event on the existing feature branch.
- Added an idempotent billing lifecycle processor that expires trials after their configured end, honours cancellation-at-period-end, and applies an already-requested downgrade only after its effective period boundary.
- Month/year period calculation clamps dates to the last valid day of the target month (for example, January 31 to February's final day).
- The processor first checks for the Phase 8 billing schema. If migration 0005 is not applied, it safely reports schema-not-ready and performs no billing writes.
- This job never creates a charge, never marks a payment as captured, and never auto-renews a paid subscription.

**Verification boundary:** source commits only. No migration was applied, no cron was deployed/activated in Cloudflare, and no tests/typecheck/build were run. The feature is not considered production-verified.

## Remaining implementation

1. Complete monthly/yearly paid subscription lifecycle and proration rules; the hourly job currently handles only trial expiry, scheduled cancellation and approved downgrades.
2. Complete plan entitlement/quota enforcement: monthly message/request limits with atomic runtime reservations, channel-specific quotas and any approved overage policy. Knowledge-document, team-member and agent-assignment hard limits are now implemented in source only.
3. Approved Razorpay/other payment gateway adapter, order creation, signature verification and secrets.
4. Invoice generation, tax/GST rules, PDF/email delivery, credit notes/refunds and invoice numbering policy.
5. Renewal scheduler and verified recurring-payment lifecycle.
6. Failed-payment retry schedule, dunning notifications, grace period and suspension/recovery workflow.
7. Complete upgrade application after verified payment confirmation; harden scheduled downgrade concurrency/idempotency and add lifecycle tests.
8. Customer Workspace billing UI and platform-admin plan/subscription management polish.
9. Verified payment webhook routes, replay protection, reconciliation and audit trail.
10. Consolidated tests, typecheck, build, local migration verification and security review after all phase implementation is ready.

## Owner inputs required before live payments

- Explicit approval of the payment provider (Razorpay is only a candidate, not connected).
- Merchant account onboarding/KYC, verified business details and settlement bank configuration.
- Provider API credentials and webhook secret, entered only through secure secret management—not chat or committed files.
- Approved pricing, billing intervals, trial policy, cancellation/refund terms and tax/GST treatment.
- Approval of any paid provider fees and production activation.

## Verification and operational restrictions

- No tests, typechecks, builds, migrations, provider calls, real payments or deployments have been run. The new hourly lifecycle code is source-only and is not activated until a deployment with migration 0005 is approved.
- The new migration `0005_saas_billing.sql` is not applied. Existing Phase 5–7 migrations/configuration also remain subject to the previously documented consolidated verification.
- Do not mark billing features complete until verified end-to-end with provider sandbox and webhook reconciliation.
- Work only on `feat/bishora-agent-app`; never edit/commit/merge/deploy from `main`.
- Do not expose provider secrets in browser code. Do not store card numbers or CVVs.
- No production payment activation or paid service purchase without Ashok's explicit approval.


## Additional Phase 8 hardening — trial concurrency and period tests

- Added migration `0006_trial_uniqueness.sql` with a partial unique index enforcing one trial-bearing subscription per tenant at the database boundary. This protects the single-use trial rule when two trial-start requests race.
- Updated the trial-start API to translate a concurrent duplicate-trial insert into the existing `TRIAL_ALREADY_USED` response instead of returning an unhandled database error.
- Added unit tests for monthly/yearly period boundaries, including January 31 to February, leap-day yearly rollover, and UTC year-boundary stability.
- These are source changes only. The new migration has not been applied, and the tests/typecheck/build have not been run. Do not mark this work production-verified until the consolidated verification phase.

## Current owner-facing count

For the seven items in the owner's latest Phase 8 progress screenshot:
- Fully verified end-to-end: **0 of 7**.
- Partially implemented in source: **5 of 7** (subscription lifecycle, plan limits/quotas, invoice/history foundation, and upgrade/downgrade controls).
- Not complete / externally blocked: **2 of 7** (automatic paid renewal and failed-payment recovery); payment gateway is separately blocked on owner approval and provider onboarding.
- The source-only hardening above improves trial uniqueness and billing-period date coverage; it does not change those completion counts.


## Additional implementation — atomic monthly message quota

- Added `0007_atomic_message_quotas.sql`: tenant/month counters and an idempotent reservation ledger.
- Added trusted internal endpoints:
  - `POST /api/internal/billing/usage/reserve` reserves one message atomically against the current plan's `monthlyMessages` entitlement.
  - `POST /api/internal/billing/usage/settle` commits a successful message or releases a failed attempt.
- Internal endpoints require a server-only `BILLING_INTERNAL_TOKEN` Bearer secret (minimum 32 characters); they are not browser APIs. Missing/invalid plan quotas fail closed.
- Added Marketplace API typecheck and billing-test steps to the isolated-branch GitHub Actions workflow.
- Corrected scheduled downgrade period calculation so a delayed hourly run advances from the previous period end instead of shifting the customer's renewal date to the time the cron happened to run.

**Still not end-to-end:** Agent Runtime currently writes token/cost usage to its own Clinic API D1 ledger, while plan entitlements and message reservations live in Marketplace API D1. The trusted reservation API exists, but the runtime service binding/caller and settlement integration are not connected. Runtime token/cost ledger synchronization into the customer billing view is also pending. Do not mark the monthly message quota complete yet.

**Operational setup still required:** set `BILLING_INTERNAL_TOKEN` as a Cloudflare Worker secret (never in Wrangler vars or source), then connect the runtime host to the Marketplace API through a private service binding. Migration 0007 is source only and has not been applied.

## Work that remains externally dependent

- Payment Gateway integration, recurring charges, provider-confirmed renewal and failed-payment retry/recovery require Ashok's approved provider, merchant onboarding/KYC, pricing/refund/tax decisions, and provider credentials/webhook secret configured outside source control.
- Invoice issuance must wait for verified billing events and approved invoice numbering/tax/GST policy. Invoice tables and history remain a foundation, not issued customer invoices.
- Upgrade activation remains blocked on verified payment confirmation; the downgrade scheduler is source-implemented but still requires verification.


## Verification performed for this implementation pass

- Exercised the new migration's table/index structure and the reserve/settle SQL sequence in an isolated local SQLite in-memory harness using synthetic tenant data.
- Confirmed first reservation succeeds, same request ID is idempotent, quota exhaustion is denied, successful settlement increments used count once, and duplicate settlement does not increment again.
- This is a SQL logic smoke test only, not a Cloudflare D1 migration run or Worker integration test. No repository npm tests, TypeScript checks, website build, live migration, production deployment or payment-provider test has been run.


## Additional implementation — runtime quota adapter (source only)

- Added `apps/agent-runtime/src/marketplace-quota.ts`, a server-side adapter that calls the Marketplace internal reserve/settle routes through a Cloudflare service binding. It sends only tenant, agent and a generated idempotency key; the internal token is supplied by the host and never embedded in source.
- Extended `AgentTurnService` with an optional quota port. When injected, it reserves one monthly message before model execution, commits the reservation after a successful model response, and best-effort releases it if model execution fails. A quota rejection prevents the model call.
- Existing runtime callers remain source-compatible because the quota port is optional. This is deliberately not considered connected until the actual Worker composition root injects the adapter.
- Remaining wiring: add a private `MARKETPLACE_API` service binding to the real runtime host, read `BILLING_INTERNAL_TOKEN` from Worker secrets, instantiate `MarketplaceMessageQuotaClient`, inject it into `AgentTurnService`, and test quota exhaustion, provider failure/release, duplicate request and successful commit through the Worker boundary.
- No host binding, secret, D1 migration, repository test, typecheck, build or deployment was performed in this pass. Monthly message quota remains **PARTIAL**, not complete.


## Additional implementation — quota dashboard visibility and adapter tests (source only)

- Customer billing overview now reads the current UTC month's message usage row and returns `usedMessages`, `reservedMessages`, `monthlyLimit`, `remainingMessages`, `periodStart` and `updatedAt`. The limit is derived from the subscription's effective plan entitlements. If no usage row exists yet, the API returns a zero-used view with the current plan limit.
- Added `apps/agent-runtime/test/marketplace-quota.test.ts` covering private service-binding request routing/auth header, valid reservation response parsing, quota-denial fail-closed behavior, commit/release settlement, weak-secret rejection and settlement error propagation.
- These are source/test additions only. They have not been executed. The runtime Worker host still needs the private service binding and secret injection, and the customer dashboard now renders the new `usage` object. Live values still require the private Runtime-to-Marketplace service binding, host secret injection and migration 0007.


## Runtime host boundary discovered during integration review

- The repository's current clinic Worker host is `apps/clinic-api/src/ai-chat.ts`. It invokes the lower-level `runAgent` directly; it does not instantiate `AgentTurnService` or the new `MarketplaceMessageQuotaClient`.
- Clinic API tenant records live in a separate D1 database (`bishora-clinic-db`) from Marketplace customer tenants (`bishora-marketplace-db`). No explicit, verified clinic-tenant-to-marketplace-tenant mapping is present in the inspected schema.
- Therefore, adding a Marketplace service binding to the clinic Worker and passing its local `tenantId` through would risk charging/enforcing quota against the wrong tenant or failing unpredictably. This host binding is intentionally not guessed or enabled.
- The reusable AgentTurnService quota integration, Marketplace usage API and customer dashboard display are implemented in source. The remaining blocker is an explicit trusted tenant mapping plus a designated SaaS runtime composition root. Once that mapping/host is defined, wire the private binding and secret there; do not expose the token to browser code.


## Phase 8 current snapshot — 28 December 2026

The original eight owner checklist items remain in their original order. Current source-level classification:

| # | Original item | Current status |
|---|---|---|
| 1 | Free trial | IMPLEMENTED IN SOURCE — verification pending |
| 2 | Monthly/yearly subscription | PARTIAL — paid lifecycle/provider confirmation pending |
| 3 | Plan limits and quotas | PARTIAL — document/team/agent limits, atomic message ledger API, runtime adapter, billing overview API and dashboard display exist in source; runtime host mapping/binding is not connected |
| 4 | Payment gateway | BLOCKED — owner provider approval, merchant onboarding and secrets required |
| 5 | Invoices and payment history | PARTIAL — history API/UI and schema exist; real invoice issuance/tax policy/provider settlement remain |
| 6 | Subscription renewal | NOT COMPLETE — no paid recurring charge/mandate |
| 7 | Failed payment handling | NOT COMPLETE — no provider-confirmed failure/retry/dunning/recovery |
| 8 | Upgrade/downgrade controls | PARTIAL — request and scheduled downgrade source path exist; paid upgrade awaits verified payment |

**Counts:** 0/8 verified end-to-end; 5/8 implemented or partially implemented in source; 2/8 not complete; 1/8 blocked on owner/payment-provider input. Do not interpret source implementation as production completion.

**Latest implementation additions in this pass:** private Marketplace quota adapter; reserve/commit/release hooks in AgentTurnService; adapter unit-test source; monthly quota usage in billing overview; customer dashboard message quota panel; Marketplace README and Phase 8 progress documentation. A separate review confirmed that Clinic API has its own D1 tenant IDs and directly calls `runAgent`; there is no verified mapping to Marketplace customer tenants, so no guessed service binding was added.

**Verification policy:** automated tests, typechecks, builds and migrations remain pending for the consolidated verification stage. No Cloudflare secret, D1 migration, provider credential, real payment, merge to `main`, or deployment was performed. The isolated feature branch remains the only branch modified.
