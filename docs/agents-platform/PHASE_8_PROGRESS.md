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

## Remaining implementation

1. Monthly/yearly paid subscription lifecycle and proration rules.
2. Complete plan entitlement/quota enforcement: monthly message/request limits with atomic runtime reservations, channel-specific quotas and any approved overage policy. Knowledge-document, team-member and agent-assignment hard limits are now implemented in source only.
3. Approved Razorpay/other payment gateway adapter, order creation, signature verification and secrets.
4. Invoice generation, tax/GST rules, PDF/email delivery, credit notes/refunds and invoice numbering policy.
5. Renewal scheduler and verified recurring-payment lifecycle.
6. Failed-payment retry schedule, dunning notifications, grace period and suspension/recovery workflow.
7. Apply scheduled downgrades and upgrades only after payment/period conditions; prevent entitlement race conditions.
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

- No tests, typechecks, builds, migrations, provider calls, real payments or deployments have been run.
- The new migration `0005_saas_billing.sql` is not applied. Existing Phase 5–7 migrations/configuration also remain subject to the previously documented consolidated verification.
- Do not mark billing features complete until verified end-to-end with provider sandbox and webhook reconciliation.
- Work only on `feat/bishora-agent-app`; never edit/commit/merge/deploy from `main`.
- Do not expose provider secrets in browser code. Do not store card numbers or CVVs.
- No production payment activation or paid service purchase without Ashok's explicit approval.
