# Phase 3 — Agent Marketplace Progress

Master checklist: BISHORA Agents Platform Master Roadmap, Phase 3. The seven task names and order below are preserved exactly.
Working branch: `feat/bishora-agent-app`
Verification policy: no local typecheck, build, browser test or automated test has been executed in this phase. Consolidated verification remains deferred until all phases are implemented, as requested.

## Original 7-task checklist

- [x] 1. `/agents` marketplace — replaced the placeholder page with a searchable agent catalogue, clear product status, category filters and custom-agent entry point.
- [x] 2. Agent categories — added a shared category catalogue and filters for Healthcare, Sales & Marketing, Real Estate, Restaurants, E-commerce and Custom.
- [x] 3. Agent detail pages — added reusable `/agents/:slug` detail routes with use cases, capabilities, intended integrations, status and custom quote CTA. Existing `/agents/clinic` route is preserved.
- [~] 4. Demo और trial system — Clinic page has a scripted interaction preview with explicit non-live disclosure and a controlled-pilot enquiry. No live model, real trial provisioning, tenant sandbox or trial expiry/usage enforcement exists yet.
- [x] 5. Agent comparison — catalogue allows selecting up to three concepts and compares category, target user, status, demo availability and capabilities.
- [~] 6. Pricing plans — pricing approach is disclosed as custom-scoped setup, integration, usage and support components; no fixed packages/prices are invented. Customer-specific quote generation, plan entitlements, subscription billing and usage-based invoice flow remain.
- [~] 7. Request a Custom Agent — custom-agent and clinic-pilot enquiry options now preselect in the existing validated contact form, which prepares WhatsApp/email messages. Enquiry is not yet persisted to a secure backend or CRM and no proposal workflow exists.

## Files changed

- `src/data/agentMarketplace.ts` — typed catalogue and category data.
- `src/pages/Agents.tsx` — marketplace, search, filters, comparison and custom enquiry entry.
- `src/pages/AgentDetail.tsx` — reusable detail pages, scripted preview, pricing explanation and enquiry CTA.
- `src/App.tsx` — lazy-loaded dynamic agent detail route.
- `src/components/ContactForm.tsx` — custom agent and clinic pilot enquiry types.
- `src/pages/Contact.tsx` — query-based preselection for custom agent/pilot enquiries.

## Current implementation boundaries

- Only Clinic AI Agent has a scripted preview; it is not a live AI demo and cannot access patient records or create bookings.
- Other catalogue entries are labelled as planned concepts, not available products.
- Pricing remains custom and transparent; no unsupported price or subscription promise is shown.
- Contact form completion prepares a WhatsApp/email message for the visitor to send. It does not mean BISHORA has received the enquiry.
- No user accounts, tenant provisioning, trial backend, payment gateway or production deployment has been added.

## Remaining work before Phase 3 sign-off

1. Implement isolated demo/trial sessions with synthetic data, feature limits, expiry and abuse controls.
2. Build a secure custom-agent enquiry intake endpoint and internal lead review/proposal workflow.
3. Finalise configurable plan/entitlement definitions without hard-coding one package for every client.
4. Connect plan entitlements to tenant provisioning, usage metering and billing only after provider and pricing decisions.
5. Run consolidated TypeScript, build, route, accessibility and interaction tests later; fix every failure before sign-off.

No changes to `main`, no merge and no production deployment.
