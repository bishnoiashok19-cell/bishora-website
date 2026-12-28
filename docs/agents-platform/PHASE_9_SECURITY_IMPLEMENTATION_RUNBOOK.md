# Phase 9 — Security & Privacy Implementation Runbook

**Repository:** `bishnoiashok19-cell/bishora-website`  
**Branch:** `feat/bishora-agent-app`  
**Status:** IN PROGRESS — source hardening has been added; operational and consolidated verification is intentionally deferred.  
**Production changes:** None. No production migration, deployment, live provider call, or patient-data operation is authorized by this document.

## Completion standard

A workstream is not complete merely because code or documentation exists. Mark it verified only when its acceptance evidence is attached: migration status, automated tests, configuration evidence, operational rehearsal where relevant, and review sign-off. OpenCode's consolidated testing for all 12 phases remains deferred until Ashok explicitly requests it.

## 1. Threat model and security review

### Assets
- Patient identity and contact details, appointments, clinical documents and chat transcripts.
- Tenant/clinic profiles, staff identities, doctor assignments, schedules and knowledge documents.
- Firebase identity tokens, session identifiers, invitation tokens and API credentials.
- Billing subscriptions, usage counters, invoices, payment-provider events and customer audit history.
- D1 records, R2 patient-record objects, backups, Worker bindings, logs and deployment configuration.

### Trust boundaries
1. Public browser to Cloudflare edge and public clinic/marketplace Workers.
2. Firebase identity provider to clinic API token verification.
3. Authenticated staff session to tenant/doctor-scoped data access.
4. Clinic API to D1/R2 and background scheduled workers.
5. Marketplace API to billing services and internal usage adapter.
6. Workers to email/WhatsApp/payment providers and signed webhook callbacks.
7. CI/repository/developer environment to deployment secrets and production configuration.

### Threat register
| Threat | Primary mitigation required | Evidence required |
|---|---|---|
| Spoofed identity / stolen token | Verify signature, issuer, audience, expiry and active staff membership on the server; revoke/expire sessions | Invalid, expired, revoked and wrong-audience token tests |
| Cross-tenant IDOR/BOLA | Derive tenant from authenticated membership; include tenant predicate in every read/write; never trust client tenant claims alone | Cross-tenant read/write negative tests for every resource |
| Doctor scope escalation | Derive doctor identity from staff record and constrain appointments/patients to assigned doctor | Doctor A cannot read or mutate Doctor B records |
| Request tampering / mass assignment | Strict JSON schemas, field allowlists, length/range checks and prepared SQL | Negative and fuzz tests |
| Denial of service | Edge/D1 rate limits by route, actor and tenant; bounded request bodies; safe failure behavior | Boundary, concurrency, spoofed-header and missing-table tests |
| Webhook forgery/replay | Verify raw-body signatures, timestamp tolerance and event idempotency | Invalid signature, stale timestamp and duplicate event tests |
| Consent bypass | Purpose-specific, channel-specific, versioned consent; withdrawal blocks queued and future sends | Withdrawal and queued-message suppression tests |
| Secret leakage | Secret store only; no secrets in source, logs, sample configs or client bundles; rotation/revocation runbook | Secret scan and controlled rotation rehearsal |
| Data loss / ransomware / operator error | Encrypted D1/R2 backups, least privilege, isolated restore rehearsal | Restore evidence, RPO/RTO record and integrity checks |
| Prompt injection / data leakage | Treat retrieved clinic content and user text as untrusted; tenant-scoped retrieval; no cross-tenant context | Adversarial retrieval and tenant-isolation tests |

### Required review questions
- Does every route authenticate before accessing private data?
- Is tenant identity derived from a verified membership rather than a request parameter?
- Are doctor restrictions applied in every patient/appointment query and mutation?
- Are logs free of patient content, raw tokens, secrets and provider payloads?
- Are all webhook routes signature-verified and replay-safe?
- Are upload paths, object keys and downloads tenant-scoped and authorization-checked?
- Can a rate-limit or audit-table outage fail open? If so, is that route explicitly documented and justified?

## 2. Consent and privacy notice

Current source has channel-specific email/WhatsApp consent records, purpose flags, evidence references and revocation. The source review has not established a complete customer-facing notice lifecycle or policy-version evidence.

Required implementation/evidence:
- Publish a plain-language privacy notice identifying the controller, purposes, categories, processors, retention, rights, contact channel and complaint route.
- Store notice version, consent version, purpose, channel, capture timestamp, source, actor and evidence reference.
- Keep service delivery consent separate from optional marketing consent.
- Re-check consent immediately before queueing and immediately before dispatch.
- Withdrawal must suppress queued messages not yet sent and prevent new messages.
- Maintain a lawful basis/retention exception register reviewed by the business and qualified counsel.

Do not treat staff-entered evidence as proof of direct customer opt-in unless the source and evidence have been independently checked.

## 3. Data minimization and retention

The clinic worker currently includes configurable visitor-chat retention and scheduled cleanup. This is not a complete retention policy for all data stores.

Proposed retention matrix — business/legal owner must approve before activation:

| Data class | Proposed handling | Required control |
|---|---|---|
| Visitor chat/transcripts | Tenant-configured expiry; default currently 30 days | Scheduled idempotent deletion and tenant-safe tests |
| Appointment and patient records | Retain only for documented clinical/legal/business period | Approved schedule; do not delete based only on generic chat TTL |
| Enquiries and lead contact data | Retain until purpose ends, then delete/anonymize under approved period | Customer request and retention exception support |
| Sessions and invitations | Short expiry; remove expired/revoked records | Scheduled cleanup and replay tests |
| Delivery logs | Keep delivery state and minimal metadata; exclude message bodies and credentials | Access restriction and expiry |
| Security audit events | Retain under approved security/accountability schedule | Append-only access and restricted admin access |
| Backups | Retain encrypted snapshots for a defined rolling period | Backup expiry and deletion propagation policy |
| Rate-limit counters | Short operational window only | Scheduled cleanup; no raw IP storage |

Never use this proposed matrix as a substitute for jurisdiction-specific clinical record retention requirements. Obtain approval before changing patient-record retention.

## 4. Data export and deletion

A complete tenant export/deletion workflow has not been established by the reviewed source. Do not advertise this feature as available until implemented and tested.

Required workflow:
1. Authenticate the requester and verify tenant ownership/administrator role.
2. Create a request record with request ID, scope, requester, timestamp and status.
3. Apply legal-hold and statutory-retention checks before deletion.
4. Produce a tenant-only export manifest with schema/version, record counts and checksums; exclude secrets, session tokens and other tenants' records.
5. Store export temporarily in private storage with short expiry and one-time authorized download.
6. For deletion, enumerate dependent D1 rows and R2 objects, delete in safe dependency order, and make retries idempotent.
7. Anonymize or retain records only where a documented legal/operational exception applies.
8. Record completion evidence without copying patient content into the audit event.

Acceptance evidence: complete export/deletion tests, cross-tenant denial tests, partial-failure/retry tests and audit evidence. No production deletion should be tested.

## 5. Encryption and secret rotation

Observed source protections include hashed session tokens and recipient identifiers, signature verification for provider webhooks, and environment-bound provider credentials. Provider-managed encryption at rest and application-level key management have not been independently verified.

Required controls:
- Keep API keys, webhook secrets, Firebase credentials and payment credentials in Cloudflare secret bindings or the provider's secret manager. Never commit real values.
- Reject placeholder values in production configuration and fail startup/requests safely when required secrets are missing.
- Maintain a secret inventory with owner, scope, creation date, last rotation date, expiry and revocation procedure.
- Rotate with overlap: provision new secret, update provider and Worker, verify signatures/traffic, revoke old secret, then remove old value.
- Document emergency compromise: revoke, rotate, invalidate affected sessions, inspect audit logs, notify affected parties where required.
- Confirm D1/R2/backups encryption guarantees from current provider documentation and account configuration. Do not claim application-layer encryption unless implemented and key-managed.
- Scan repository history, CI logs, build artifacts and frontend bundles for secrets.

## 6. Access-denial audit events

Existing clinic/customer audit tables record selected successful operations. Consistent denial-event coverage remains unverified.

Required event shape:
- event ID, timestamp, request/correlation ID, action, resource type, outcome/reason code;
- actor and tenant IDs only when safely established;
- source route and minimal trusted client context;
- no raw tokens, patient details, message bodies, credentials or arbitrary request payloads.

Required denial classes: failed authentication, inactive membership, tenant mismatch, doctor-scope mismatch, role denial, consent denial, rate limit, invalid signature and rejected export/deletion request.

Sensitive operations must not proceed if mandatory audit persistence fails. For public unauthenticated requests, use a separate security event sink or privacy-safe aggregate rather than inventing tenant/actor IDs. Restrict audit reads and protect records from ordinary update/delete paths.

## 7. Backup and restore

Source code alone cannot prove backups exist or can be restored. This workstream requires account-level configuration and an isolated operational rehearsal.

Runbook:
1. Inventory every D1 database and R2 bucket, owner, environment, region, bindings and critical dependencies.
2. Confirm supported snapshot/export schedule, retention, encryption and access controls in the active Cloudflare account.
3. Define approved RPO/RTO with the business owner; assign incident commander and restore operator.
4. Export or snapshot D1 and required R2 objects using the supported provider procedure; record immutable snapshot IDs and checksums.
5. Restore into an isolated non-production database/bucket with production access disabled.
6. Apply/verify migrations and indexes, then validate row counts, object counts, tenant boundaries and critical workflows using synthetic data.
7. Record start/end time, restore point, failures, data-loss window and measured recovery time.
8. Keep evidence and securely expire test copies.

Never restore over production or use real patient records in a test restore without an approved change and privacy plan.

## 8. Rate limiting

Existing source includes a D1-backed clinic API fixed-window limiter, public chat controls and marketplace demo/enquiry limits. This update also adds marketplace admin read/write limits. Coverage still needs route-by-route verification.

New source hardening:
- Marketplace JSON parser enforces a 12 KB streamed-body cap and JSON content type; it no longer relies only on Content-Length.
- Marketplace admin enquiry GET/PATCH routes have separate daily D1-backed limits.
- Clinic management JSON parser enforces a 64 KB streamed-body cap.
- Public appointment booking parser enforces a 16 KB streamed-body cap.
- Public clinic chat now enforces an 8 KB streamed-body cap, JSON media type, fatal UTF-8 decoding, object shape and a single allowed message field.
- Provider webhook bodies are streamed with a 256 KB cap and fatal UTF-8 decoding before signature verification and JSON parsing. Meta webhook nested arrays are type-checked and bounded before iteration.
- Marketplace responses now add frame, referrer, permissions and HTTPS HSTS headers.

Remaining:
- Inventory and cover all login, admin, billing, export, upload, AI, webhook and expensive routes.
- Use Cloudflare-provided client identity only; do not trust arbitrary forwarded headers.
- Provider webhook routes now have an additional 120/minute hashed-IP D1 bucket as defence in depth; signature verification and replay protection are still mandatory.
- Add tenant/user quotas where authenticated identity is available.
- Review shared-IP effects, counter cleanup, alerting and fail-closed behavior.
- Tune limits from legitimate traffic baselines before production launch.

## 9. API validation

Source hardening added bounded streamed JSON reads for marketplace admin/public APIs, clinic management and public booking. Existing route code has field-level checks and prepared SQL in reviewed paths.

Still required:
- Route-specific schemas and unknown-field rejection.
- Content-type, nested shape, numeric range, date/timezone and identifier validation across every route.
- Consistent 400/413 error envelopes that distinguish malformed, oversized and unsupported content.
- CSRF review for cookie-authenticated mutations and strict CORS origin review.
- Tenant/resource ownership checks for every route.
- Fuzz and negative tests for malformed UTF-8/JSON, chunked oversized bodies, invalid types, IDOR and cross-tenant identifiers.

## 10. Security audit

The final audit is deliberately pending. It must be performed after source implementation is stable and before launch.

Required consolidated checks (OpenCode, all 12 phases, when Ashok authorizes):
- install/lockfile integrity, dependency vulnerability scan and secret scan;
- typecheck, unit/integration tests, build and migration dry-run/local verification;
- authentication, session expiry/revocation, role and doctor-scope tests;
- tenant isolation and IDOR/BOLA negative tests;
- CSRF/CORS, webhook signature/replay and consent-withdrawal tests;
- export/deletion, retention and rate-limit boundary/concurrency tests;
- streamed request-body cap tests with missing/misleading Content-Length;
- audit-denial and audit immutability tests;
- isolated D1/R2 backup restore rehearsal;
- Cloudflare bindings, D1/R2 permissions, secrets and production configuration review;
- severity-ranked findings with owner, fix, retest evidence and sign-off.

## Consolidated tracker and backup configuration template

- Nine-package tracker: docs/security/PHASE_9_CONSOLIDATED_IMPLEMENTATION_TRACKER.md
- Safe placeholder-only backup/restore template: docs/security/phase-9-backup-restore-config.example.yaml
- The YAML is a planning template, not an active Cloudflare backup configuration. It intentionally contains no real resource IDs or credentials. Owner approval and isolated restore evidence are still required.

## Repository safety boundaries

- Only `feat/bishora-agent-app` may be changed for this work.
- Do not modify or merge into `main`.
- Do not run production migrations or deploy.
- Do not make live payments, send real patient messages or access real patient data for tests.
- Do not claim production security certification from source review.
- Do not run OpenCode's consolidated 12-phase test suite until Ashok explicitly requests it.

## Current honest status

| # | Workstream | Source status after this update | Verified |
|---:|---|---|---|
| 1 | Threat model & security review | Detailed threat model/runbook documented; code review and tests pending | No |
| 2 | Consent & privacy notice | Existing purpose/channel consent + revocation; notice version lifecycle remains | No |
| 3 | Data minimization & retention | Chat cleanup exists; full approved retention matrix remains | No |
| 4 | Data export & deletion | Workflow specified; implementation remains | No |
| 5 | Encryption & secret rotation | Existing hashes/signature checks; provider config and rotation evidence remain | No |
| 6 | Access-denial audit events | 28 clinic-management role-denial branches now conditionally audit and deny; other handlers and verification remain | No |
| 7 | Backup & restore | Operational runbook specified; account configuration and restore exercise remain | No |
| 8 | Rate limiting | Clinic and selected marketplace limits; provider-webhook ingress bucket added; full route coverage and verification remain | No |
| 9 | API validation | Streamed body caps added in three API parsers; full schemas and negative tests remain | No |
| 10 | Security audit | Checklist specified; consolidated testing and sign-off remain | No |

**Overall: Phase 9 remains IN PROGRESS.** This update improves source-level request validation and marketplace rate limiting and documents the remaining implementation and operational work. It does not mark any item verified or Phase 9 complete.


## Source update log — 2026-12-28

- `ad3a1da686942cd7853d4cc6cfc19527967539f7`: corrected 28 unbraced clinic role guards that otherwise returned 403 unconditionally. Denied requests still attempt to write a tenant-scoped denial audit event; permitted requests now continue to their route handler.
- `06d62c2585b7b13e0abb1a098a441c06c325b182`: added a D1-backed hashed-IP rate-limit policy for provider webhook ingress (120 requests per 60-second window).
- `2e0a68084eef65a15b23701fb4a9bf6e478ab850`: added a source test for webhook rate limiting. It has not been executed.
- No migrations, tests, typechecks, builds, backups/restores, deployments, provider calls or real-patient-data operations were performed.


## 2026-12-28 follow-up source hardening

- Corrected the webhook Content-Length digit validation expression.
- Bounded Meta webhook entry/change/status arrays and ignored malformed nested records instead of iterating unchecked values.
- Corrected WhatsApp recipient digit normalization before provider send.
- Tests and typecheck remain intentionally deferred; these changes are source-reviewed only.
