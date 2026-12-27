# BISHORA Marketplace API

Private, non-deployed Cloudflare Worker for the Agent Marketplace.

## Endpoints

- `GET /health` — health check.
- `POST /api/public/demo/sessions` — create a synthetic, time-limited demo session for an allowlisted agent.
- `POST /api/public/demo/messages` — run one of the allowlisted synthetic demo intents; session expires and message count is capped.
- `POST /api/public/agent-enquiries` — validate and persist a custom-agent enquiry with explicit consent.

## Safety

- No live model is called by the demo endpoints. Responses use synthetic examples only.
- No patient data, real booking, external message or other side effect is handled.
- Demo tokens are returned once and only SHA-256 hashes are stored.
- IP addresses are never stored; a daily salted hash is used for coarse rate limiting.
- Enquiry endpoint is write-only from the public API. No public read/list endpoint exists.
- D1 should be access-restricted to the Worker. Staff review tooling and authenticated admin endpoints are a separate task.
- Enquiries contain personal data. Before production, confirm privacy notice, lawful basis/consent wording, retention/deletion process, access controls, backup policy and incident response.
- Set the real D1 database ID in `wrangler.toml`; do not deploy until security review and explicit approval.

## Local development

```sh
npm install
npm run db:migrate:local
npm run dev
```

Use synthetic data only.
