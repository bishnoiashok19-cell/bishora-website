# Phase 4 — Customer Dashboard Progress

Status: IN PROGRESS — implementation has started. No Phase 4 checklist item is marked complete yet.

The canonical checklist is exactly the eight items from the approved Master Roadmap:
1. Customer registration and login
2. Business profile
3. Purchased agents
4. Agent configuration
5. Knowledge Base upload
6. Conversation history
7. Usage and billing overview
8. Team members and permissions

## Work started

- Added `apps/agent-runtime/src/customer-workspace.ts`.
  - Customer session and tenant-scoped domain contracts.
  - Business profile, purchased agent, configuration, knowledge document, conversation, usage/billing and team membership types.
  - Workspace role and permission matrix.
  - Permission and tenant-scope assertion helpers.
  - Business profile input validation.
  - Repository interface accepts a verified session instead of a browser-supplied tenant ID.
- Exported the customer workspace contracts from `apps/agent-runtime/src/index.ts`.

## Honest completion accounting

These are foundational contracts only. They are not a production implementation of authentication, database persistence, file storage, dashboard UI, billing, or invitations.

| Approved checklist item | Current state |
|---|---|
| 1. Customer registration and login | Not implemented. Existing identity contracts are reusable, but no identity provider/session adapter or UI exists. |
| 2. Business profile | Domain contract and input validation added; persistence and UI not implemented. |
| 3. Purchased agents | Domain contract added; entitlement query and UI not implemented. |
| 4. Agent configuration | Domain contract added; secure persistence and UI not implemented. |
| 5. Knowledge Base upload | Document metadata contract added; secure object storage, upload validation, processing and UI not implemented. |
| 6. Conversation history | Conversation summary contract added; tenant-scoped message persistence/query and UI not implemented. |
| 7. Usage and billing overview | Usage summary contract added; metering, reconciliation, billing integration and UI not implemented. |
| 8. Team members and permissions | Membership and role contracts added; invitation/session integration, persistence and UI not implemented. |

## Security requirements for implementation

- Never trust tenant IDs, roles, membership status, purchased-agent entitlements or user IDs sent by the browser.
- Derive tenant and user context from a cryptographically verified session and active membership.
- Enforce tenant filters in every database query and object-storage key/policy.
- Deny access by default; enforce role permissions on the server, not only in UI.
- Do not expose API keys, provider credentials, internal prompts or raw billing secrets.
- Validate upload size, content type and file signature; quarantine and scan files before indexing.
- Do not mix knowledge retrieval or conversation history across tenants.
- Do not report billing totals as invoices until the source of truth and reconciliation rules exist.
- Do not enable team invitations until invitation expiry, single-use tokens, role restrictions and revocation are implemented.

## Testing policy

The user has asked to defer the consolidated OpenCode test run until all phases are implemented. Do not mark code as tested or verified based only on code creation. Keep a final test plan for:
- TypeScript build and lint checks.
- Unit tests for role permissions, expired sessions, tenant mismatch, profile validation and repository authorization.
- Cross-tenant negative tests for every repository operation.
- Auth/session expiry, invitation expiry/replay and revoked membership tests.
- File upload abuse, storage isolation and document-processing failure tests.
- Usage aggregation correctness and billing reconciliation.
- End-to-end customer journeys for all eight checklist items.

## Branch safety

All work must remain on `feat/bishora-agent-app`. Never edit, merge into, rebase, or deploy `main`. No production deployment or paid service activation without explicit approval.
