# Phase 9 — Security & Privacy Review

**Status:** implementation in progress; NOT security-certified or production-ready  
**Branch:** `feat/bishora-agent-app`  
**Scope:** source review only. Consolidated tests for all 12 phases remain deferred as requested.

## Executive summary

This review records the controls found in source and the additional source change made during this pass. A source implementation or a passing unit test is not equivalent to a verified production control. Do not enable real patient traffic, apply remote migrations, or deploy the Clinic API until the consolidated verification and environment review are complete.

## Work completed in source during this pass

1. **Authorization guard correction and denial auditing:** source inspection found that 28 role-check lines had an unbraced `if` followed by an unconditional `return fail(...)`. This meant authorized staff were also denied access. Commit `ad3a1da686942cd7853d4cc6cfc19527967539f7` wrapped each audit-and-deny pair in the intended condition. Authorized roles can now proceed past those guards; unauthorized roles still append a tenant-scoped `access.denied` event before returning 403. This is a source correction only and has not been tested.
2. **Rate-limit implementation extended:** `src/security-controls.ts` contains D1-backed fixed-window limits, stores only a SHA-256 hash of the Cloudflare client IP plus a route bucket, returns 429 with `Retry-After`, and fails closed with 503 if the limiter store is unavailable. Migration `0013_clinic_api_rate_limits.sql` creates the counter table. Commit `06d62c2585b7b13e0abb1a098a441c06c325b182` adds a 120-requests-per-minute IP bucket for provider webhook ingress as defence in depth; signed webhook verification and replay protection remain required.
3. **Rate-limit tests extended but not run:** `test/phase9-security-controls.test.ts` covers preflight bypass, unrelated routes, allowed requests, 429 behaviour, fail-closed behaviour, raw-IP non-persistence and the provider-webhook 429 limit. Tests have NOT been run in this pass.
4. **Existing retention worker reviewed:** the scheduled handler deletes expired clinic chat sessions according to each tenant's `chat_retention_days` and removes stale chat/API rate-limit counters. It also dispatches due messages. This is not a complete patient-data retention/deletion lifecycle.
5. **Existing consent controls reviewed:** channel consent can be recorded and revoked; outbound messages require a current purpose-matched consent record. Templates and delivery records are tenant-scoped.
6. **Existing authentication and access-scope controls reviewed:** clinic routes derive staff identity from verified Firebase claims; role checks and tenant-scoped SQL are present; doctor patient/record access is restricted to patients with appointments assigned to the linked doctor.
7. **Existing patient-record controls reviewed:** private R2 record upload, listing, download and deletion routes exist with tenant/doctor checks, content-type/signature checks and audit events. File signature checks are not malware scanning.

## Nineteen Phase 9 work items — evidence and remaining work

| # | Work item | Source status | Remaining before it can be called complete |
|---:|---|---|---|
| 1 | Threat model and security review | Review notes recorded here; 28 denial paths now audited | Review every endpoint, trust boundary, abuse case and mitigation; verify with tests and independent review |
| 2 | Consent and privacy lifecycle | Consent capture/revoke and outbound consent gates exist | User-facing privacy notice, versioned consent text, proof of consent, withdrawal propagation and end-to-end verification |
| 3 | Data minimization and retention | Chat-session retention cleanup exists | Define retention for appointments, patient records, logs, exports and backups; implement approved schedules and deletion evidence |
| 4 | Data export and account deletion | Patient-record deletion exists | Authenticated patient/tenant export, identity verification, safe deletion workflow, R2 cleanup, legal retention/hold rules and tests |
| 5 | Encryption and secret rotation | Cloudflare-managed storage encryption may apply at provider layer; secrets are environment bindings | Confirm provider guarantees/settings; add application-level encryption only with approved key management; document rotation and recovery; scan repository/history for secrets |
| 6 | Access-denial audit events | 28 clinic-management role-denial branches corrected to audit only when the role condition fails; source-only | Test every role/resource; cover other handlers and unauthenticated attempts; verify audit migration and audit-failure behaviour |
| 7 | Backup and restore | No verified backup/restore workflow | Configure D1/R2 backup/export destination, schedule, retention, access policy, restore procedure and a successful isolated restore drill |
| 8 | Rate limiting | D1 limiter plus provider-webhook ingress bucket and source test added; not run | Run tests; verify migration; add load/concurrency tests; review all route quotas and trusted edge IP behaviour |
| 9 | API validation | Bounded JSON parsing and multiple field checks exist | Inventory every route/body/query/header; add schema-level validation and negative tests for all inputs |
| 10 | Final security audit | Not completed | Run full suite, dependency/security scans, migration tests, authorization matrix, abuse tests and independent review |
| 11 | Server-side authentication | Firebase token verification and opaque session authentication code exist | Reconcile the two auth paths, validate every endpoint, session lifecycle, revocation and production configuration |
| 12 | Tenant data isolation | Tenant-scoped queries and composite tenant relationships exist in many paths | Audit every query, R2 object key, cache and webhook; cross-tenant negative tests |
| 13 | Doctor-level data restrictions | Doctor appointment and patient-record scoping exists | Test read/write/download/delete and indirect lookup cases across tenants and doctors |
| 14 | All API input validation | Partial validation exists | Complete route inventory, strict schemas, bounds, enum checks, content-type checks and fuzz/negative tests |
| 15 | API keys and secrets | Secrets are represented as Worker environment bindings; no secret values should be committed | Configure production secrets outside Git, verify access scope, rotate credentials and scan Git history |
| 16 | Customer consent management | Consent records and revoke route exist | Add UI capture and proof, enforce withdrawal in every queue/worker/provider path, test replay and stale-consent cases |
| 17 | Data export and account deletion | Record-level delete exists | Implement complete data-subject export/deletion with safeguards and verified cascading cleanup |
| 18 | Database encryption | Provider-side D1 encryption is a platform control, not verified here | Confirm current Cloudflare D1 encryption guarantees; decide if field-level encryption is required; implement key lifecycle if approved |
| 19 | Backup recovery verification | Not done | Needs configured production-like D1/R2 resources and a restore drill; never test by overwriting production |

## Why some work cannot be safely finished from source alone

### Cloudflare backup and restore
The current `wrangler.toml` still contains a placeholder D1 `database_id` and placeholder R2 bucket name. A real restore drill requires the owner's actual Cloudflare account resources, backup destination, permissions and an isolated target. Guessing IDs or running a destructive restore is unsafe.

### Production encryption and secret rotation
The repository does not contain production secret values (and must not). Key creation, storage, access policy and rotation require the owner's Cloudflare environment and an approved key-management design. Committing a key or inventing a placeholder that looks live would be unsafe.

### Full patient/tenant export and account deletion
The code has patient-record deletion, but a complete export/deletion lifecycle must define who can request it, how identity is verified, which records are legally retained, how related R2 objects and queued messages are handled, and what happens to backups. A naive cascade delete could destroy records that must be retained or leave orphaned private files.

### Privacy notice and consent proof
Backend consent records exist, but the final legal wording, consent purposes, retention statements, clinic identity and patient-facing UI require owner approval and legal review. Do not invent a legally binding privacy policy.

## Consolidated verification required later

Do not run the tests now; the owner requested a single consolidated OpenCode verification stage for all 12 phases. At that stage, run at minimum:

- TypeScript typecheck and all Vitest suites for the root app, agent runtime and Clinic API.
- Local D1 migrations from an empty database through the latest migration; verify migration order and duplicate migration numbering.
- Tenant isolation matrix: tenant A cannot read, mutate, export or delete tenant B data.
- Role matrix: clinic admin, doctor and receptionist across every clinic endpoint.
- Authentication: missing, malformed, expired, wrong-audience, wrong-issuer, unverified-email and revoked-session cases.
- Consent: missing, revoked, wrong-channel, wrong-purpose, duplicate and queued-before-revocation cases.
- Rate limit: threshold, window rollover, concurrency, missing table and unknown client IP.
- Audit: allowed and denied actions; ensure no tokens, raw IPs, message bodies or patient details are logged.
- Data lifecycle: retention boundary, export completeness, deletion cascade, R2 object cleanup and backup retention.
- Upload security: malformed files, MIME/signature mismatch, oversize uploads, malware quarantine and download authorization.
- Backup: isolated restore, integrity checks and recovery-time/recovery-point measurements.
- Dependency and secret scans; inspect Git history for accidental credentials.
- No production deploy or remote migration until the owner explicitly approves the environment and the full verification passes.

## Environment and safety gates

- Keep all work on `feat/bishora-agent-app`; do not modify `main`.
- Do not apply remote migrations or deploy.
- Do not connect a payment, messaging or AI provider without the owner's approval and configured secrets.
- Use synthetic data only. Do not put real patient data in test fixtures, logs or demo tenants.
- Mark Phase 9 complete only after implementation, consolidated tests, environment checks and security review all pass.


## Additional source changes — 2026-12-28

- Fixed 28 unbraced authorization guards in `apps/clinic-api/src/clinic-management.ts`. Before the fix, the `return fail(...)` executed unconditionally after the audit call, denying authorized clinic staff as well. The fix makes the denial conditional and preserves denial-event recording for unauthorized roles. Commit: `ad3a1da686942cd7853d4cc6cfc19527967539f7`.
- Added a defensive 120/minute IP-based rate-limit bucket for `/api/webhooks/*` while retaining provider signature verification and replay checks. Commit: `06d62c2585b7b13e0abb1a098a441c06c325b182`.
- Added a webhook rate-limit regression test. Commit: `2e0a68084eef65a15b23701fb4a9bf6e478ab850`.
- No test, typecheck, build, migration, backup/restore exercise, deployment or production operation was run. The user requested consolidated testing of all 12 phases later; this restriction remains in force.
