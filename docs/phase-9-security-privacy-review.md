# Phase 9 — Security & Privacy Review (Implementation Record)

**Project:** BISHORA Agents Platform  
**Scope:** Clinic API, Agent Runtime, marketplace/tenant boundary, patient and clinic operational data  
**Branch:** `feat/bishora-agent-app`  
**Status:** Engineering review and source-level controls documented; not a production security certification.

## 1. Security objectives

1. Prevent unauthenticated access to staff and tenant APIs.
2. Prevent cross-tenant and cross-doctor data disclosure or mutation.
3. Minimize patient data collection, exposure, retention and logging.
4. Require verifiable consent before outbound email/WhatsApp delivery.
5. Resist brute force, automated abuse, oversized requests and replayed webhooks.
6. Preserve an auditable record of privileged and denied actions.
7. Ensure backups can be restored without exposing patient information.
8. Keep production secrets out of source control and browser bundles.

## 2. Assets and trust boundaries

| Asset | Sensitivity | Primary boundary |
|---|---|---|
| Patient identity/contact and appointment data | High | Clinic tenant and authorized staff |
| Private patient-record files | Very high | Tenant/doctor authorization and private R2 bucket |
| Staff sessions and identity mappings | High | Server-side session store and verified identity provider |
| Clinic knowledge and chat transcripts | High | Tenant-scoped D1 records |
| WhatsApp/email consent and delivery history | High | Tenant-scoped consent/outbox tables |
| Provider/API credentials | Critical | Cloudflare Worker secrets only |
| Billing and usage records | High | Marketplace tenant and platform-admin permissions |
| Audit events | High | Append-only audit table |

Untrusted inputs include browser requests, public chat messages, uploaded files, provider callbacks, query parameters, webhook payloads and any tenant-supplied content. A tenant ID supplied by a browser must never be treated as proof of authorization.

## 3. Threat model

| Threat | Impact | Required mitigation |
|---|---|---|
| Broken authentication or stolen session | Unauthorized staff access | Verify opaque session server-side, expiry/revocation, active user/membership checks, secure cookie and origin checks |
| Cross-tenant IDOR | Disclosure or mutation of another clinic's data | Derive tenant from authenticated principal; include tenant ID in every data query and foreign-key relationship |
| Doctor accesses another doctor's records | Patient confidentiality breach | Apply doctor-level ownership predicates to every private-record and appointment operation |
| Brute force / API flooding | Service exhaustion and cost | Route-aware rate limits, bounded request bodies, provider/edge protections and monitoring |
| Malformed or oversized JSON | Parser/resource exhaustion | Content-type validation, streamed byte cap, strict field types, length and identifier checks |
| Webhook spoofing or replay | Forged delivery state | Provider-native signature verification, timestamp window, hashed event ID and idempotent event ledger |
| Consent bypass | Unwanted or unlawful messaging | Separate channel/purpose consent, evidence reference, revocation and send-time re-check |
| Secret leakage | Provider/account compromise | Worker secrets, no client exposure, rotation and incident procedure |
| Excessive retention | Long-lived patient-data exposure | Tenant retention policy, scheduled deletion and verified deletion evidence |
| Backup theft or failed restore | Data breach or prolonged outage | Encrypted provider-managed backups, least-privilege access, restore drills and retention controls |
| Audit tampering | Loss of accountability | Append-only audit table; external retention/monitoring still required |
| Malicious file upload | Malware or data exfiltration | Type/signature/size checks are not malware scanning; quarantine and scanning required before real patient uploads |

## 4. Source controls already present

- Staff identity is resolved from an opaque, hashed server-side session and active tenant membership.
- Doctor membership is checked against an active doctor record.
- Clinic API data access is designed around tenant-scoped queries; private appointment and record handlers apply role/doctor restrictions.
- Cookie-authenticated mutations require an explicitly allowed Origin.
- Public booking JSON is streamed with a 16 KiB cap and validates identifiers, phone format and field lengths.
- Public chat uses session tokens, origin checks and session/IP counters.
- Provider webhooks use provider-native signature verification and replay protection.
- Outbound email/WhatsApp enqueue checks tenant-owned templates and purpose-specific consent; dispatch rechecks consent.
- Audit events have database triggers preventing update and deletion.
- Migration 0013 adds D1-backed fixed-window API rate-limit counters. Only a SHA-256 hash of client IP plus route bucket is persisted; a failed limiter returns 503 rather than silently disabling the control.
- API responses add baseline browser security headers. HSTS is applied to HTTPS requests.

## 5. Required controls not yet implemented or verified

These are deliberately not marked complete:

1. **Threat model:** This document records the source-level threat model. Independent review and sign-off are still required.
2. **Consent and privacy lifecycle:** Channel consent evidence/revocation exists for outbound messaging. A complete customer-facing privacy notice, consent capture UX, withdrawal workflow and legal review are still required.
3. **Data minimization and retention:** Chat retention configuration and scheduled cleanup exist in source. Retention coverage for all patient, appointment, audit, file, export and backup data must be specified and verified.
4. **Data export and deletion:** No complete authenticated tenant export/account deletion workflow is claimed here. It must include tenant isolation, authorization, audit, safe file handling and legal retention exceptions.
5. **Encryption and secret rotation:** TLS and platform-managed storage protections must be confirmed in deployment settings. Application-level encryption/key rotation and a documented rotation drill are not verified. Never add real credentials to Git.
6. **Access-denial audit events:** The audit schema supports denied outcomes, but every relevant denial path must be reviewed and covered by tests. Avoid logging patient data, tokens or raw request bodies.
7. **Backup and restore:** No restore drill is claimed. Configure provider backups/export, encryption, retention, least-privilege access and a restore runbook in the correct Cloudflare account.
8. **Rate limiting:** Source implementation exists. Migration 0013, test harness coverage, Cloudflare edge behavior, proxy/IP trust, abuse/load tests and per-route tuning remain to be verified.
9. **API validation:** Booking validation is present. Every clinic, marketplace, webhook, upload, export and admin endpoint still needs a route-by-route schema/authorization review.
10. **Final security audit:** Requires consolidated automated tests across all 12 phases, dependency and secret scans, D1 migration checks, abuse tests, deployment configuration review and independent sign-off.

## 6. Safe verification plan

Run only against local/test resources first:

- Apply migrations to a disposable local D1 database; never apply migrations to remote/production during this phase without explicit approval.
- Typecheck all workspaces and run all automated tests.
- Test unauthenticated, expired, revoked, suspended and cross-tenant sessions.
- Test doctor A cannot read or mutate doctor B's records.
- Test missing/invalid Origin on cookie-authenticated mutations.
- Test malformed JSON, wrong content type, oversized body, invalid IDs and unexpected field types.
- Test rate-limit threshold, window reset, route bucket separation and fail-closed behavior.
- Test webhook invalid signature, stale timestamp, duplicate event and unknown event.
- Test consent absent/revoked/wrong purpose and ensure no provider send occurs.
- Test audit records contain no tokens, raw IP, patient phone, message body or secrets.
- Test retention and deletion with synthetic data only.
- Restore a backup into an isolated database and verify tenant isolation and record integrity.

## 7. Operational gates

- Do not change `main` or the live Bishora website from this branch.
- Do not apply remote D1 migrations or deploy the Worker without explicit owner approval.
- Do not configure real provider credentials or send live messages without explicit approval.
- Do not use real patient data in development, logs, fixtures or security tests.
- Do not claim Phase 9 complete until the consolidated tests and operational checks pass.

## 8. Current honest status

**Source implementation:** Partial.  
**Documentation:** Added in this review.  
**Automated Phase 9 tests:** Added/expanded only where explicitly recorded in commits; not executed in this environment.  
**Typecheck/build:** Not executed in this environment.  
**Remote migration/deployment:** Not performed.  
**Production security certification:** Not performed.

## 9. Owner-requested 19-work-item tracker

The owner tracks Phase 9 as ten headline deliverables plus nine detailed control workstreams. The detailed access-control workstream combines server authentication, tenant isolation and doctor-level restrictions so the count remains exactly nineteen.

| # | Work item | Honest status |
|---:|---|---|
| 1 | Threat Model & Security Review | Source-level review documented; independent review/sign-off pending |
| 2 | Consent & Privacy Lifecycle | Partial source controls exist; full lifecycle pending |
| 3 | Data Minimization & Retention | Chat retention exists; all-data policy and verification pending |
| 4 | Data Export & Deletion API | Not implemented as a complete workflow |
| 5 | Encryption & Secret Rotation | Platform TLS/storage protections need deployment confirmation; rotation drill pending |
| 6 | Access-Denial Audit Events | Audit foundations exist; denial-path coverage pending |
| 7 | Backup & Restore | Operational backup/restore drill pending |
| 8 | Rate Limiting | Source implementation and six test cases committed; execution and edge/load verification pending |
| 9 | API Validation | Partial booking/clinic validation exists; full route inventory and validation pending |
| 10 | Final Security Audit | Pending consolidated tests and operational review |
| 11 | Server-side authentication hardening | Existing Firebase/session checks need full negative-path review and tests |
| 12 | Tenant data isolation | Existing tenant-scoped queries need complete route-by-route verification |
| 13 | Doctor-level data restrictions | Existing doctor filters need complete route-by-route verification |
| 14 | Rate-limit policy hardening | D1 fixed-window implementation exists; trusted-proxy, abuse and load checks pending |
| 15 | API input/schema validation | Existing bounded JSON and booking checks need full endpoint coverage |
| 16 | Secret management | Worker secret inventory, exposure scan and rotation procedure pending |
| 17 | Consent management | Messaging consent records and send-time checks exist; customer UX, withdrawal evidence and policy review pending |
| 18 | Data export/deletion safeguards | Complete export, deletion request, retention exceptions and file cleanup pending |
| 19 | Backup/restore and security audit evidence | Restore drill, evidence pack and final sign-off pending |

### 9.1 Additional source correction committed

A source review found that the Content-Length numeric check in both the public booking handler and clinic-management JSON reader used an over-escaped digit expression. Both checks now use the correct digit-only expression. This permits valid numeric Content-Length headers while rejecting malformed values; the streamed byte limit remains the authoritative body-size guard.

**Commits for this correction:** e6cd0fda69de7917d135ba3cbaf52434fe625e2c and cf6ab78eb4c927414bfc66a016ebeee209b97e25.

This correction has been committed to the feature branch but has not yet been typechecked or exercised by the consolidated test run.