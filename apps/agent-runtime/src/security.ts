/**
 * BISHORA Agent Runtime — identity and tenant boundary helpers.
 *
 * These helpers validate claims supplied by a trusted authentication adapter.
 * They do not authenticate users, verify JWTs, or establish trust themselves.
 * Never construct AgentPrincipal directly from browser-provided fields.
 */

import type { AgentPrincipal, AgentRole, AgentSession } from "./index.js";

export type AuthenticatedPrincipal = AgentPrincipal & {
  readonly authenticated: true;
  readonly userId: string;
  readonly tenantId: string;
};

export class SecurityBoundaryError extends Error {
  constructor(
    message: string,
    readonly code:
      | "UNAUTHENTICATED"
      | "INVALID_PRINCIPAL"
      | "TENANT_MISMATCH"
      | "ROLE_SCOPE_MISMATCH"
      | "INVALID_DOCTOR_SCOPE",
  ) {
    super(message);
    this.name = "SecurityBoundaryError";
  }
}

const KNOWN_ROLES: readonly AgentRole[] = [
  "platform_operator",
  "clinic_admin",
  "doctor",
  "receptionist",
  "business_owner",
  "staff",
  "public_visitor",
];

/**
 * Accept only an identity object already verified by the host auth adapter.
 * Public visitors must use the separate, explicitly limited demo flow.
 */
export function requireAuthenticatedPrincipal(
  principal: AgentPrincipal,
): AuthenticatedPrincipal {
  if (principal.role === "public_visitor" || principal.authenticated !== true) {
    throw new SecurityBoundaryError("An authenticated account is required.", "UNAUTHENTICATED");
  }
  if (!principal.userId?.trim() || !principal.tenantId?.trim()) {
    throw new SecurityBoundaryError("Authenticated identity is incomplete.", "INVALID_PRINCIPAL");
  }
  if (!KNOWN_ROLES.includes(principal.role)) {
    throw new SecurityBoundaryError("Unknown role.", "INVALID_PRINCIPAL");
  }
  if (principal.role === "doctor" && !principal.doctorId?.trim()) {
    throw new SecurityBoundaryError("Doctor identity must include a doctor scope.", "INVALID_DOCTOR_SCOPE");
  }
  return principal as AuthenticatedPrincipal;
}

/**
 * Enforce tenant equality at every service boundary. A platform operator
 * should use a separately audited control-plane path, not bypass this guard.
 */
export function assertTenantScope(
  session: Pick<AgentSession, "tenantId" | "principal">,
  resourceTenantId: string,
): void {
  if (
    !session.tenantId?.trim() ||
    !session.principal.tenantId?.trim() ||
    session.tenantId !== session.principal.tenantId ||
    session.tenantId !== resourceTenantId
  ) {
    throw new SecurityBoundaryError("Cross-tenant access is not permitted.", "TENANT_MISMATCH");
  }
}

/**
 * Doctor-facing operations must additionally bind records to the doctor's
 * own assigned identity. Admin/reception roles are handled by explicit
 * service-level permissions, not by weakening tenant isolation.
 */
export function assertDoctorScope(
  principal: AgentPrincipal,
  resourceDoctorId: string,
): void {
  if (
    principal.role === "doctor" &&
    (!principal.doctorId || principal.doctorId !== resourceDoctorId)
  ) {
    throw new SecurityBoundaryError("Doctor access is limited to assigned records.", "ROLE_SCOPE_MISMATCH");
  }
}
