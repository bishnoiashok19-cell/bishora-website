# BISHORA Platform Admin — Initial Provisioning Runbook

This is an operator-only procedure. There is intentionally no public signup, bootstrap route, or client-side role switch for platform administrators.

## Preconditions

1. Confirm you control the Firebase project configured for the Marketplace API.
2. Create the intended operator account through the approved Firebase Authentication process.
3. Require email verification and confirm the exact Firebase UID and normalized email from the trusted Firebase console/Admin SDK.
4. Confirm the target D1 database is the intended non-production database until the final release is approved.
5. Never paste Firebase passwords, service-account private keys, API keys, or ID tokens into this repository or a browser.

## Provision the first super-admin

Use the Cloudflare D1 console or an authenticated operator-only migration session. Replace the placeholders with the verified values; do not commit the resulting values to source control.

```sql
INSERT INTO platform_admins (id, firebase_uid, email, role, status)
VALUES (
  'adm_REPLACE_WITH_RANDOM_UNIQUE_ID',
  'REPLACE_WITH_VERIFIED_FIREBASE_UID',
  'verified-admin@example.com',
  'platform_super_admin',
  'active'
);
```

Use a cryptographically random, unique internal ID. Verify that the inserted UID and email match the Firebase identity exactly. The API additionally requires a valid Firebase ID token and a matching active UID/email row.

## Subsequent operator accounts

Assign only the minimum role required:
- `agent_manager`
- `billing_operator`
- `support_operator`
- `read_only_auditor`

Do not grant `platform_super_admin` for routine support or operations.

## Suspension / revocation

Use an audited operator change procedure. Update `status` to `suspended` or `revoked` and preserve the record for audit. Do not delete the row as a routine offboarding action.

## Release gates

- Apply migrations `0003_platform_admin.sql` and `0004_platform_admin_operations.sql` only to a controlled environment after explicit approval. Migration 0004 adds tenant lifecycle state, agent version history and per-tenant usage budgets.
- Confirm Firebase project ID and API URL configuration.
- Run the consolidated authentication, RBAC, tenant-isolation, admin-action and audit tests after all phases are ready.
- Do not expose the admin interface as production-ready until those checks pass.
- Never run provisioning against production or activate paid services without explicit owner approval.
