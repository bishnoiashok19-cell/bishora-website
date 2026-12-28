# Phase 11 — Additional Business Agents Implementation Tracker

Status: IN PROGRESS  
Working branch: `feat/bishora-agent-app`  
Safety: no changes to `main`; no production deployment; no production data or migrations.

## Scope from the approved roadmap

Phase 11 contains exactly these six deliverables:

1. Sales Agent
2. Real Estate Agent
3. Restaurant Agent
4. Ecommerce Agent
5. Local Business Agent
6. Custom Business Agent Builder

## Source review and changes in this implementation slice

| Deliverable | Before this slice | Change in this slice | Current truthful status |
|---|---|---|---|
| Sales Agent | Marketplace concept entry existed | No backend workflow claimed | Planned concept |
| Real Estate Agent | Marketplace concept entry existed | No property inventory or booking integration claimed | Planned concept |
| Restaurant Agent | Marketplace concept entry existed | No live reservation/order integration claimed | Planned concept |
| Ecommerce Agent | Marketplace concept entry existed | No store/order API integration claimed | Planned concept |
| Local Business Agent | No dedicated marketplace entry | Added a dedicated marketplace entry and capability/integration scope | Catalog entry added; runtime workflow remains |
| Custom Business Agent Builder | No dedicated marketplace entry | Added a scoped builder entry with discovery, workflow, knowledge, permissions and approval capabilities | Catalog entry added; builder UI/backend remains |

## Runtime contract and implementation update

- Extended `AgentVertical` with `custom_business`.
- Added typed business-agent blueprints for all six roadmap verticals in `apps/agent-runtime/src/business-agents.ts`.
- Each blueprint now defines purpose, intake fields, required knowledge sources, read-only capabilities, approval-gated actions, default roles and activation requirements.
- Added safe vertical instruction assembly that prohibits invented prices/availability/status, cross-tenant disclosure and unapproved external actions.
- Added a strict Custom Agent Builder draft validator with bounded fields, role allowlists, sensitivity classification and rejection of unknown fields, credential-like names and production activation flags.
- Added Phase 11 test cases for six-vertical coverage, approval gates, prompt safety and builder input validation. Tests have been authored but not run.
- Added Local Business Agent and Custom Business Agent Builder to the enquiry form options.
- Updated the Marketplace API enquiry allowlist to accept those two planned slugs without enabling them as live demos.
- Added D1 migration `0010_phase11_custom_agent_drafts.sql` for tenant-scoped, versioned drafts and draft audit records.\n- Added authenticated customer API endpoints to create, list, read, version-update and submit a custom-agent draft for review; all queries are tenant-scoped and role-gated.\n- Added D1 migration `0011_phase11_tenant_agent_toggle.sql` and strict tenant configuration updates for an enable preference and handoff/capability settings. The preference is stored but is not yet enforced by a live agent execution gateway.\n- Added runtime definitions for all six verticals, deliberately disabled with empty tool lists until reviewed integrations and activation exist.\n- The work remains a source-level/backend foundation; no vertical agent is activated or production-connected.

## Remaining implementation work

### Shared platform work
- Define versioned, validated configuration schemas for each vertical.
- Add per-tenant agent assignment and enable/disable controls.
- Define role-aware tool allowlists and explicit confirmation for external side effects.
- Add tenant-scoped knowledge sources, retention and audit requirements.
- Add safe human handoff and operational event contracts.
- Connect authenticated API routes and persistence adapters to the live agent runtime after confirming the host architecture.
- Add unit/integration tests using synthetic data.

### Vertical-specific work
- Sales: lead qualification fields, pipeline stages, CRM handoff and follow-up consent.
- Real Estate: property inventory contract, verified availability, buyer criteria and site-visit request lifecycle.
- Restaurant: menu/availability source, reservation request lifecycle and staff confirmation.
- Ecommerce: verified customer/order lookup, order status, return eligibility and support handoff.
- Local Business: business profile, service catalogue, service area, hours, lead capture and booking handoff.
- Custom Builder: discovery form/schema, workflow designer contract, integration review, permission matrix, draft preview and explicit publish approval.

## Release gates (not completed here)

- No agent may be marked production-ready from a catalog entry alone.
- No live customer data, external messaging, payments, order mutations, property commitments or reservations in demos.
- Provider credentials remain server-side.
- Tenant isolation, RBAC, consent, idempotency, audit and abuse controls must be tested.
- Run the consolidated testing plan for all 12 phases later as directed; do not claim tests passed until executed and recorded.
- Staging pilot and explicit owner approval are required before production activation.

## Commits recorded for this slice

- Marketplace entries for Local Business Agent and Custom Business Agent Builder: see commit history on this branch.
- Runtime `custom_business` vertical type: see commit history on this branch.

## Completion decision

Phase 11 is **not complete**. This slice closes the missing catalogue/type-level foundation for all six roadmap entries, but the five vertical workflows and the custom builder still require implementation, integration, and consolidated verification.
