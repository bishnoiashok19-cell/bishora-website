# Phase 9 — Consolidated Security Implementation Tracker

Repository: bishnoiashok19-cell/bishora-website  
Branch: feat/bishora-agent-app  
Updated: 2026-12-28  
Status: IN PROGRESS — source changes recorded; tests and operational verification deferred.

## Rules
- This tracker combines the 19-item Phase 9 checklist and overlapping workstreams into nine implementation packages.
- Source present is not the same as verified. No item is marked test-passed.
- Consolidated OpenCode tests are deferred until the owner has laptop access and explicitly requests testing.
- No production deployment, remote migration, live provider call, production backup/restore, or real-patient-data operation is authorized.

## Nine consolidated work packages

| # | Package | Related items | Current source status | Remaining work / acceptance evidence |
|---:|---|---|---|---|
| 1 | API input validation and bounded request parsing | 9, 14 | Improved: clinic management and public booking already use bounded streamed JSON; public chat now has an 8 KiB streamed cap, JSON content-type check, fatal UTF-8 parsing, object-only body and message-only allowlist. | Apply route-specific schemas to every route; validate nested values, dates, identifiers and unknown fields; test chunked oversized bodies, malformed UTF-8, wrong types and boundaries. |
| 2 | Server authentication and session checks | 11 | Existing Firebase RS256/JWKS verification, issuer/audience/expiry/email checks, active staff membership lookup and chat-session token hashing are present. | Review every private route and session lifecycle; verify revoked/expired/wrong-audience tokens, inactive staff, key refresh and fail-closed behavior. No tests run. |
| 3 | Tenant isolation and doctor-level access scope | 12, 13 | Source uses tenant-scoped staff lookup and tenant predicates in reviewed queries; doctor identity is stored on staff membership. | Audit every read/write/download/delete, joins, R2 object key and background job; ensure doctor queries always constrain assigned doctor; add cross-tenant and cross-doctor negative tests. |
| 4 | Consent withdrawal and queued-message enforcement | 2, 16 | Consent records support channel/purpose flags and revocation; outbox worker re-checks consent before dispatch and cancels disallowed queued work. | Confirm all queue entry points and every channel/purpose; add withdrawal/dispatch race handling and evidence/version lifecycle; test queued suppression and consent changes. |
| 5 | Retention cleanup and audit event coverage | 3, 6 | Scheduled cleanup exists for visitor chat and rate-limit counters; clinic-management denial branches were corrected to conditionally audit denied access. | Obtain owner-approved retention periods for every data class; cover sessions, invitations, delivery logs, exports and backups; review audit coverage, failure behavior and immutability. |
| 6 | Security headers, safe errors and webhook safeguards | 1, 6, 8 | Clinic API applies baseline security headers and generic error handling; webhook signature/replay protections exist. Webhook body reading now has a streamed 256 KiB cap before parsing. | Review every worker/route and headers/CORS/CSRF; validate full webhook event schemas, malformed nested arrays and provider signatures; test signature, replay, oversized and duplicate events. |
| 7 | Secret scanning preparation and rotation runbook | 5, 15 | Provider credentials are environment bindings; secret inventory/rotation guidance is documented in the Phase 9 runbook. | Run repository-history and artifact scans; owner must provision/rotate/revoke real Cloudflare/provider secrets; record rotation evidence. Never add real secret values to Git. |
| 8 | Backup/restore safe procedure and configuration template | 7, 19 | Safe isolated restore runbook exists; no real backup or restore has been performed. | Inventory actual D1/R2 resources; owner approves RPO/RTO and retention; configure provider backups; restore to isolated non-production resources and record integrity/recovery evidence. Do not restore over production. |
| 9 | Consolidated implementation tracker and final security review | 10 plus all above | This tracker combines the 19 checklist items into nine packages and records evidence boundaries. | Final audit remains pending until implementation stabilizes, owner environment access is available and consolidated tests across all 12 phases pass. |

## 19-item checklist cross-reference

| Original # | Original work item | Package | Status |
|---:|---|---:|---|
| 1 | Threat Model & Security Review | 9 | Review documentation exists; full route review and verification pending |
| 2 | Consent & Privacy Lifecycle | 4 | Partial |
| 3 | Data Minimization & Retention | 5 | Partial |
| 4 | Data Export & Deletion API | 9 | Not implemented as a complete workflow |
| 5 | Encryption & Secret Rotation | 7 | Partial; operational rotation pending |
| 6 | Access-Denial Audit Events | 5 | Source present in reviewed guards; full coverage/verification pending |
| 7 | Backup & Restore | 8 | Runbook only; real configuration/restore pending |
| 8 | Rate Limiting | 6 | Source present in selected routes; full coverage/verification pending |
| 9 | API Validation | 1 | Partial; public chat hardening added |
| 10 | Final Security Audit | 9 | Pending |
| 11 | Server-side Authentication | 2 | Source present; full route/session verification pending |
| 12 | Tenant Data Isolation | 3 | Source present in reviewed queries; full audit pending |
| 13 | Doctor-level Data Restrictions | 3 | Source present in reviewed flows; full audit pending |
| 14 | All API Input Validation | 1 | Partial; full route schemas pending |
| 15 | API Keys & Secrets Security | 7 | Partial; scans/rotation pending |
| 16 | Customer Consent Management | 4 | Partial; lifecycle and evidence pending |
| 17 | Complete Data Export & Account Deletion | 9 | Not implemented as complete workflow |
| 18 | Database Encryption | 7 | Provider guarantees/configuration not independently verified |
| 19 | Backup Recovery Verification | 8 | Pending isolated restore drill |

## Source changes recorded in this work session
- Public clinic chat: replaced unbounded JSON parsing with streamed 8 KiB body cap, JSON media-type check, strict UTF-8 decode, JSON object check and allowlist for the single message field.
- Provider webhooks: replaced unbounded text reading with streamed 256 KiB body cap and strict UTF-8 decode before signature verification and JSON parsing.
- Corrected the webhook Content-Length digit validation and WhatsApp recipient digit normalization.
- Added this consolidated tracker and the safe backup/restore configuration template.

## Explicitly not done
- No tests, typecheck, build or migration run.
- No Cloudflare production secrets were read, changed or rotated.
- No live D1/R2 backup or restore was run.
- No complete export/account-deletion API was implemented; legal retention and identity-verification decisions remain required.
- No deployment and no changes to main.

## Phase 9 completion gate
Phase 9 may be called complete only after source implementation is complete, owner-controlled Cloudflare configuration and secret rotation are evidenced, export/deletion policy and retention exceptions are approved and implemented, isolated D1/R2 backup recovery is demonstrated, consolidated tests across all 12 phases pass, and final findings are closed or formally accepted.

Until then the honest status remains IN PROGRESS.
