import type { D1Database } from "@cloudflare/workers-types";
import type { AuthenticatedPrincipal } from "../../agent-runtime/src/identity.js";
import { AuthenticationError } from "../../agent-runtime/src/identity.js";
import { readSessionCookie, validateSession } from "../../agent-runtime/src/session.js";
import { createClinicIdentityStore } from "./identity-store.js";

type PrincipalRow = {
  user_id: string; tenant_id: string; membership_id: string;
  role: AuthenticatedPrincipal["role"]; doctor_id: string | null;
};

/** Resolve an authenticated principal from an opaque, hashed, server-side session. */
export async function authenticateClinicRequest(
  request: Request,
  db: D1Database,
): Promise<AuthenticatedPrincipal> {
  const token = readSessionCookie(request.headers.get("Cookie"));
  if (!token) throw new AuthenticationError(401, "Authentication is required.");

  const store = createClinicIdentityStore(db);
  let session;
  try {
    session = await validateSession(store.sessions, token);
  } catch {
    throw new AuthenticationError(401, "Session is invalid or expired.");
  }

  const row = await db.prepare(
    `SELECT u.id AS user_id, m.tenant_id, m.id AS membership_id, m.role, m.doctor_id
     FROM tenant_memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN tenants t ON t.id = m.tenant_id AND t.status = 'active'
     LEFT JOIN doctors d ON d.tenant_id = m.tenant_id AND d.id = m.doctor_id AND d.active = 1
     WHERE m.id = ? AND m.tenant_id = ? AND m.status = 'active'
       AND (m.role != 'doctor' OR d.id IS NOT NULL)
     LIMIT 1`,
  ).bind(session.membershipId, session.tenantId).first<PrincipalRow>();

  if (!row) throw new AuthenticationError(401, "Session membership is no longer active.");
  return Object.freeze({
    userId: row.user_id,
    tenantId: row.tenant_id,
    membershipId: row.membership_id,
    role: row.role,
    doctorId: row.doctor_id,
    authenticated: true,
  });
}

/** Cookie-authenticated writes must come from an explicitly allowed web origin. */
export function assertTrustedMutationOrigin(
  request: Request,
  allowedOrigins: readonly string[],
): void {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase())) return;
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins.includes(origin)) {
    throw new AuthenticationError(403, "Request origin is not allowed.");
  }
}
