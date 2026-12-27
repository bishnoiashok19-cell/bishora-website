# Phase 4 — Customer Dashboard Progress

Status: IMPLEMENTATION FOUNDATION BUILT — configuration and consolidated tests pending. This document preserves the approved eight-item checklist and its exact order.

## Canonical Phase 4 checklist (unchanged)

1. Customer registration and login
2. Business profile
3. Purchased agents
4. Agent configuration
5. Knowledge Base upload
6. Conversation history
7. Usage and billing overview
8. Team members and permissions

## Work completed in this implementation pass

### Frontend
- Added `src/pages/CustomerDashboard.tsx` with customer sign-up/login, email verification instruction, business onboarding, and seven workspace navigation areas: Overview, Business Profile, Purchased Agents, Knowledge Base, Conversation History, Usage & Billing, Team & Permissions.
- Added `/workspace` route in `src/App.tsx`.
- Frontend uses Firebase Authentication REST endpoints; password is sent to Firebase and is not stored by BISHORA. Firebase ID token is held in page memory only (refresh requires sign-in again).
- Workspace UI calls the authenticated Marketplace API; no demo/fake customer records are inserted into the UI.

### Backend and data
- Added `apps/marketplace-api/migrations/0002_customer_workspace.sql`:
  - tenants, users, memberships
  - purchased/assigned agents and per-agent configuration
  - knowledge document metadata and tenant-scoped object keys
  - conversation summaries and usage ledger
  - team invitations and audit events
  - tenant foreign keys, role/status constraints and tenant indexes
- Added `apps/marketplace-api/src/customer-workspace.ts`:
  - Firebase ID token signature verification (RS256, Google Secure Token JWK), issuer/audience/expiry checks
  - verified-email requirement for onboarding and invitation acceptance
  - server-derived user and active tenant membership context
  - role/permission checks for every customer route
  - onboarding and tenant-owned profile read/update
  - purchased-agent listing and assigned-agent-only configuration
  - tenant-private R2 file upload (PDF/TXT/MD/DOCX, max 10 MB) and document listing
  - tenant-scoped conversation and usage read models
  - team listing, invitation creation/acceptance and role updates
  - audit events for profile, agent configuration, document and team changes
- Mounted the customer API in `apps/marketplace-api/src/index.ts`; CORS permits Authorization and tenant headers and PATCH requests.
- Updated `apps/marketplace-api/wrangler.toml` with Firebase project and private R2 binding placeholders.
- Added `.env.customer-workspace.example` and updated Marketplace API setup documentation.

## Additional Phase 4 completion work added

- Customer Workspace now supports multiple tenant memberships with an explicit workspace chooser instead of silently selecting the first tenant.
- Team permissions can be changed from the dashboard for active non-owner members.
- Team invitation acceptance is exposed in the dashboard; backend enforces verified invited email, expiry, token hash and one-time acceptance.
- These additions are implementation-only; they have not been executed or verified in a browser/API test.

## Eight-item implementation status (not test status)

| # | Approved task | Implementation status | Remaining dependency / boundary |
|---|---|---|---|
| 1 | Customer registration and login | Frontend sign-up/login and Firebase token verification implemented | Firebase project, Email/Password provider, API key and project ID must be configured; live auth not exercised |
| 2 | Business profile | Onboarding, D1 persistence, tenant-scoped read/update and validation implemented | D1 migration must be applied; live DB not configured |
| 3 | Purchased agents | Tenant-scoped assigned-agent list implemented; Clinic AI Agent is assigned only to clinic/healthcare onboarding | Real purchase/entitlement checkout and BISHORA-side assignment controls are not part of this customer dashboard |
| 4 | Agent configuration | Assigned-agent-only config read/write and human-handoff toggle implemented | Runtime tool/capability activation and full configuration schema integration remain |
| 5 | Knowledge Base upload | Tenant-private R2 upload and metadata listing implemented with file type/size limits | R2 bucket must be created/bound; malware scanning, text extraction, indexing, embeddings and retrieval remain separate processing services |
| 6 | Conversation history | Tenant-scoped conversation list endpoint and UI implemented | Agent runtime must write conversation summaries/messages into the read model; no live traffic connected yet |
| 7 | Usage and billing overview | Tenant-scoped usage ledger aggregation and estimate UI implemented | Runtime metering ingestion and commercial billing/payment integration remain; UI labels figures as estimates, not invoices |
| 8 | Team members and permissions | Server-side role matrix, member list, invitation create/accept and role update implemented | Invitation email delivery is not connected; token delivery must be handled securely outside the app until a mail provider is configured |

## Required deployment configuration (not performed)

1. Configure Firebase Authentication Email/Password and email verification.
2. Replace `FIREBASE_PROJECT_ID` placeholder in Worker vars with the real Firebase project ID.
3. Replace D1 database ID and apply migrations 0001 and 0002.
4. Create the R2 bucket `bishora-customer-knowledge` and confirm the binding.
5. Configure website variables `VITE_MARKETPLACE_API_URL` and `VITE_FIREBASE_API_KEY`.
6. Confirm allowed origins and restrict Firebase Web API key to intended domains/APIs.
7. Add retention, deletion, privacy notice, support and incident response operations before real customer data is accepted.

## Deferred consolidated OpenCode testing

No tests, typechecks, builds, migrations or live auth flows were run in this pass, per user instruction to test all phases together later. Do not describe this implementation as tested or production-ready.

Final consolidated testing must include:
- root app typecheck/build and marketplace API typecheck/tests
- apply D1 migrations locally and verify foreign keys/indexes
- Firebase token tests: invalid signature, wrong issuer/audience, expired token, unverified email
- cross-tenant negative tests for every profile, agent, knowledge, conversation, usage and team route
- role matrix tests for owner/admin/manager/staff/viewer and expired/revoked memberships
- invitation expiry, wrong-email, replay, revoked and concurrent-accept tests
- R2 upload type/size limits, tenant key isolation and orphan cleanup
- UI end-to-end tests for all eight checklist items
- verify empty conversation/usage states and ensure no fake data is shown

## Branch and safety controls

- All implementation remains on `feat/bishora-agent-app`.
- Never edit, merge, rebase or deploy `main`.
- No production deployment, paid provider activation or real customer/patient data use without explicit approval.
- Do not mark a task tested/verified until the consolidated test run is actually performed and results are recorded.


## Phase 4 completion decision

**Status: implementation substantially complete; Phase 4 is NOT fully closed yet.**

The eight approved checklist areas now have frontend/backend implementation. The phase cannot be marked fully complete until the required external configuration and integrations are available and the consolidated tests pass. In particular, Firebase project settings, D1 database ID/migrations, R2 bucket, email delivery, knowledge processing, runtime conversation/usage ingestion and real billing are not live-connected. Some of these are cross-phase or commercial dependencies, but they remain visible here so no one mistakes scaffolding for a live service.

Do not mark Phase 4 as complete/production-ready until:
1. All required staging configuration is supplied and connected.
2. All eight workflows are exercised end-to-end with synthetic accounts and tenant data.
3. Security tests pass for tenant isolation, roles, token verification and invitation replay.
4. The user reviews and approves the staging result before production.
