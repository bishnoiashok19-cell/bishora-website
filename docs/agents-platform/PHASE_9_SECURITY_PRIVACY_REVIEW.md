# Phase 9 — Security & Privacy Review

**Repository:** `bishnoiashok19-cell/bishora-website`  
**Working branch:** `feat/bishora-agent-app`  
**Reviewed source update:** `511aa6700d08604aeb883a7f0fa9894a5fb4aa69` (Phase 9 implementation runbook; source commits immediately precede it)  
**Review date:** 2026-12-28  
**Scope:** Source-level review only. No migrations, tests, builds, deployment, or production data operations were run.

## Important status rule

“Present in source” is not the same as “verified”. A Phase 9 item may be marked complete only after implementation, automated tests, migration verification, and security review have passed. This document records observed source state and the remaining work; it does not certify the platform as secure.

## Executive assessment

The feature branch already contains several useful controls: server-side session validation, active membership checks, tenant-scoped queries, doctor scoping, role permissions, signed provider webhook checks, hashed session tokens, hashed recipient identifiers, consent-gated outbound messaging, clinic chat/API rate limits, request validation, safe generic error responses, security response headers, and scheduled chat-retention cleanup.

However, the reviewed source does not establish a complete Phase 9 security/privacy implementation. The largest gaps are a formal threat model and security audit, customer data export/deletion workflows, encryption/key-rotation policy, complete denial-event auditing, verified backup/restore, and consistent rate limiting/API validation across every API surface.


## Latest source hardening update — 2026-12-28

The following changes were committed to `feat/bishora-agent-app` after the initial source review:

- Marketplace request parsing now requires JSON content type and enforces a 12 KB limit while consuming the actual request stream. Content-Length is an early rejection hint only, not the sole size control.
- Marketplace admin enquiry GET/PATCH endpoints now have separate D1-backed rate-limit buckets.
- Marketplace responses add `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and HSTS for HTTPS requests.
- Clinic management JSON bodies now have a 64 KB streamed read cap and JSON content-type validation.
- Public clinic appointment booking JSON bodies now have a 16 KB streamed read cap and JSON content-type validation.
- Added `docs/agents-platform/PHASE_9_SECURITY_IMPLEMENTATION_RUNBOOK.md` with a threat model, assets/trust boundaries, STRIDE-style threat register, privacy/retention/export/deletion requirements, secret-rotation and backup/restore procedures, and the consolidated security audit checklist.

These are source/documentation changes only. No test, typecheck, build, migration, restore exercise, deployment, provider operation, or production data operation was run. Therefore the changes are not verified and Phase 9 remains IN PROGRESS.

## Phase 9 — 10 workstreams

### 1. Threat Model & Security Review — REMAINING

**Observed**
- Authentication and membership resolution are server-side.
- Clinic requests derive tenant membership from a server-side session.
- Clinic/doctor data access uses tenant predicates and doctor-level restrictions in several service paths.
- Platform administration has role-to-permission mapping and audit records.

**Required**
- Write an asset and trust-boundary inventory covering patient data, clinic data, sessions, API credentials, billing records, provider webhooks, R2 objects, D1 databases, and platform-admin operations.
- Threat-model spoofing, tampering, repudiation, information disclosure, denial of service, and privilege escalation.
- Review IDOR/BOLA, cross-tenant joins, doctor-scope bypasses, CSRF, CORS, webhook replay, brute force, prompt injection/data leakage, insecure file upload, and secret exposure.
- Record likelihood, impact, mitigations, owner, and residual risk for every finding.
- Confirm all private endpoints fail closed when identity or tenant context is missing.

**Acceptance:** Reviewed threat model, no unresolved critical/high findings, and tests for each security boundary.

### 2. Consent & Privacy Notice — PARTIAL

**Observed**
- Channel-specific email/WhatsApp consent records exist.
- Outbound messages require purpose-matched consent.
- Consent can be revoked.
- WhatsApp marketing templates require an explicit consent policy.

**Required**
- Define a clear privacy notice and consent purpose for each data collection point.
- Capture notice/policy version, timestamp, source, actor, purpose, and evidence.
- Ensure consent is not bundled with unrelated service terms.
- Add consent withdrawal behavior to all relevant channels and prevent further sends after revocation.
- Confirm retention/deletion and processor disclosures match actual behavior.

**Acceptance:** Versioned notice and auditable consent lifecycle, including withdrawal tests.

### 3. Data Minimization & Retention — PARTIAL

**Observed**
- Clinic chat retention has a configurable 1–365 day setting (default 30 days).
- Scheduled cleanup exists for expired visitor chat sessions.
- Some endpoints limit result counts and message lengths.

**Required**
- Inventory personal and sensitive data fields in D1, R2, logs, audit events, provider payloads, and backups.
- Set retention periods for patient records, appointments, chat transcripts, delivery logs, enquiries, sessions, and audit records.
- Remove or redact data no longer needed, without breaking legal/operational retention requirements.
- Avoid logging raw patient details, message bodies, access tokens, or provider secrets.
- Ensure deletion and retention jobs are tenant-safe, idempotent, observable, and retryable.

**Acceptance:** Data inventory, approved retention matrix, and tests proving records expire only under the correct policy.

### 4. Data Export & Deletion — REMAINING

**Observed**
- No complete customer-facing tenant export and account/data deletion workflow was identified in the reviewed route inventory.
- Knowledge-document deletion is a scoped soft-delete path, not a complete tenant data-rights workflow.

**Required**
- Add authenticated tenant export with strict tenant scope and an explicit export manifest.
- Export supported data in a documented machine-readable format; exclude secrets and other tenants' data.
- Add deletion request lifecycle with authorization, confirmation, audit trail, retention/legal-hold exceptions, and status.
- Delete or anonymize dependent records in a safe order, including R2 objects and provider-side data where supported.
- Prevent deletion of another tenant's records and protect platform/system records.
- Make long-running exports/deletions resumable and idempotent.

**Acceptance:** Cross-tenant denial tests, export completeness tests, deletion/cascade tests, and audit evidence.

### 5. Encryption & Secret Rotation — PARTIAL

**Observed**
- HTTPS response handling adds HSTS when requests use HTTPS.
- Opaque session tokens are stored as hashes.
- Channel-consent recipient identifiers are hashed.
- Webhook signatures are verified using configured secrets.
- Provider credentials are represented as environment bindings rather than hard-coded source values in the reviewed worker interfaces.

**Required**
- Confirm encryption at rest for D1, R2, backups, and provider-managed storage; document provider guarantees and any application-layer encryption needed.
- Keep all secrets in the platform secret store; reject placeholder/default values in production.
- Define rotation, overlap, revocation, and emergency-compromise procedures for every API key and webhook secret.
- Add key identifiers/versioning where encrypted application data requires key rotation.
- Review logs, CI configuration, examples, and repository history for accidental secret leakage.

**Acceptance:** Secret inventory and rotation runbook, no plaintext credentials in source, and a rehearsed rotation procedure.

### 6. Access-Denial Audit Events — PARTIAL

**Observed**
- Clinic and platform audit-event tables and append-only clinic audit triggers exist.
- Several successful management operations write audit events.
- Role-based permission checks are present.

**Required**
- Record denied access, failed authentication, tenant mismatch, role/scope denial, consent denial, and suspicious rate-limit events.
- Use safe metadata only; never put patient content, raw tokens, or secrets in audit metadata.
- Include request/correlation ID, actor where known, tenant where safely known, action, resource type, outcome, and timestamp.
- Ensure audit-write failures do not silently turn a denied or sensitive operation into an allowed operation.
- Define access controls and retention for audit records.

**Acceptance:** Tests confirm denied attempts are recorded without leaking sensitive values and audit records cannot be modified/deleted through normal application paths.

### 7. Backup & Restore — REMAINING

**Observed**
- No verified backup/restore implementation or recovery runbook was established by this source review.

**Required**
- Document D1 and R2 backup/export mechanisms, schedule, retention, encryption, access controls, and ownership.
- Define RPO/RTO and disaster-recovery responsibilities.
- Create an isolated restore procedure and verify schema, migrations, tenant boundaries, indexes, and critical records.
- Test point-in-time or snapshot recovery where supported by the chosen Cloudflare plan.
- Never test restore against production data without an approved maintenance and recovery plan.

**Acceptance:** Successful isolated restore exercise with evidence and documented recovery times.

### 8. Rate Limiting — PARTIAL / SOURCE PRESENT

**Observed**
- Clinic API has a D1-backed fixed-window limiter for selected public and authenticated clinic routes.
- Public clinic chat has separate IP/session limits.
- Marketplace API has a D1-backed daily limiter for demo-session and enquiry routes.

**Required**
- Inventory every public, authenticated, admin, billing, webhook, upload, and expensive AI route.
- Apply route-specific limits to login/session creation, password/identity callbacks, admin APIs, exports, uploads, AI requests, and expensive operations.
- Use trusted edge client identity only; do not trust arbitrary forwarded IP headers.
- Add safe limits for authenticated tenant/user and global abuse protection where appropriate.
- Add cleanup/expiry for rate-limit counters and operational monitoring.
- Confirm failure behavior is intentionally fail-closed for protected routes and does not create an outage loop.

**Acceptance:** Concurrency, boundary, spoofed-header, missing-table, and multi-tenant rate-limit tests.

### 9. API Validation — PARTIAL

**Observed**
- Several APIs validate identifiers, enums, phone/email values, text lengths, and request shapes.
- SQL uses prepared statements in the reviewed paths.
- Generic error responses avoid exposing raw database/provider exception details.

**Required**
- Enforce actual streamed request-body size limits, not only Content-Length.
- Validate content type, unknown fields, nested object shapes, numeric ranges, dates/time zones, identifiers, and enum values consistently.
- Reject malformed or oversized JSON before database/provider work.
- Add route-specific schemas and consistent error envelopes.
- Review CORS and CSRF assumptions for every cookie-authenticated mutation.
- Ensure all tenant/resource IDs are checked against the authenticated tenant and role.

**Acceptance:** Negative/fuzz tests for malformed JSON, oversized bodies, invalid types, IDOR, and cross-tenant identifiers.

### 10. Security Audit — REMAINING

**Required**
- Run dependency and secret scanning.
- Run static analysis and type checks.
- Run all automated tests for all 12 phases after implementation is ready, as requested.
- Add targeted Phase 9 security tests: authentication/session expiry/revocation, role permissions, tenant isolation, doctor isolation, CSRF/CORS, webhook signatures/replay, consent withdrawal, export/deletion, rate limits, body limits, audit-denial events, and restore validation.
- Review Cloudflare Worker bindings, D1 migrations, R2 permissions, environment secrets, and production configuration.
- Perform a final manual security review and classify findings by severity.

**Acceptance:** Test/build/typecheck reports, dependency/secret scan reports, closed critical/high findings, and explicit sign-off. Until then, Phase 9 must remain IN PROGRESS.

## Source-level findings to address next

1. The clinic API limiter and public chat limiter exist, but marketplace/admin/billing and all other route classes need a complete route-by-route coverage check.
2. Marketplace request-size validation currently relies on the Content-Length header; enforce a streamed body cap to prevent missing/false length cases.
3. The 28 clinic-management role-denial branches now conditionally record denial events; other authentication/authorization rejection paths and audit persistence behaviour still require review and tests.
4. A complete tenant data export/deletion lifecycle is not established.
5. Backup/restore and secret-rotation procedures require operational configuration and evidence beyond source code.
6. The security posture cannot be certified from source inspection alone; migrations, tests, CI, configuration, and isolated restore exercises remain necessary.

## Safety and repository boundaries

- Work is restricted to `feat/bishora-agent-app`.
- Do not merge into or modify `main`.
- Do not apply production migrations.
- Do not deploy the Worker or website.
- Do not run live payment operations or send real patient messages.
- OpenCode's consolidated testing for all 12 phases is deferred until the user requests it.
- Any code change must be followed by the deferred test suite before being marked verified.

## Phase 9 status at this review

| Workstream | Source status | Verified |
|---|---|---|
| Threat model & security review | Remaining | No |
| Consent & privacy notice | Partial | No |
| Data minimization & retention | Partial | No |
| Data export & deletion | Remaining | No |
| Encryption & secret rotation | Partial | No |
| Access-denial audit events | 28 clinic-management role-denial branches corrected to conditionally audit; other paths and tests remain | No |
| Backup & restore | Remaining | No |
| Rate limiting | Clinic + selected marketplace routes; marketplace admin limits added; full route coverage pending | No |
| API validation | Streamed body caps added to clinic management, public booking and marketplace JSON parsing; schemas/tests pending | No |
| Security audit | Remaining | No |

**Overall:** Phase 9 is IN PROGRESS. No item is certified complete by this source-only review.


## Additional implementation update — 2026-12-28

- Corrected 28 unbraced authorization guards in `apps/clinic-api/src/clinic-management.ts`; authorized roles are no longer unconditionally returned 403 from those branches. Unauthorized roles still trigger the intended tenant-scoped denial audit before the 403 response. Commit: `ad3a1da686942cd7853d4cc6cfc19527967539f7`.
- Added a 120/minute hashed-IP rate-limit bucket for provider webhook ingress and a corresponding test case. Commits: `06d62c2585b7b13e0abb1a098a441c06c325b182`, `2e0a68084eef65a15b23701fb4a9bf6e478ab850`.
- These changes have not been tested or deployed. Consolidated testing of all 12 phases remains deferred.
