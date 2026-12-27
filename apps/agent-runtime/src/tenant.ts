/**
 * Tenant-safe repository contracts.
 *
 * All private data operations require a server-derived TenantScope. Never
 * accept a raw tenant ID from browser payloads as authorization.
 */
import type { AuthenticatedPrincipal } from "./identity.js";
import { AuthenticationError, appointmentScope, assertTenantScope } from "./identity.js";

export interface TenantScope {
  readonly tenantId: string;
  readonly actorUserId: string;
  readonly actorRole: AuthenticatedPrincipal["role"];
  readonly doctorId?: string;
}

export function createTenantScope(principal: AuthenticatedPrincipal): TenantScope {
  if (!principal.authenticated || !principal.userId || !principal.tenantId) {
    throw new AuthenticationError(401, "An authenticated tenant principal is required.");
  }
  return Object.freeze({
    tenantId: principal.tenantId,
    actorUserId: principal.userId,
    actorRole: principal.role,
    ...(principal.doctorId ? { doctorId: principal.doctorId } : {}),
  });
}

export function assertScopeMatchesPrincipal(
  principal: AuthenticatedPrincipal,
  scope: TenantScope,
): void {
  assertTenantScope(principal, scope.tenantId);
  if (scope.actorUserId !== principal.userId || scope.actorRole !== principal.role) {
    throw new AuthenticationError(403, "Repository scope does not match the authenticated principal.");
  }
  if (principal.role === "doctor" && scope.doctorId !== principal.doctorId) {
    throw new AuthenticationError(403, "Doctor repository scope does not match membership.");
  }
}

/** SQL predicates are generated only from a trusted scope, never request input. */
export function appointmentWhere(scope: TenantScope): {
  readonly sql: string;
  readonly bindings: readonly string[];
} {
  if (scope.doctorId) {
    return Object.freeze({
      sql: "tenant_id = ? AND doctor_id = ?",
      bindings: Object.freeze([scope.tenantId, scope.doctorId]),
    });
  }
  return Object.freeze({
    sql: "tenant_id = ?",
    bindings: Object.freeze([scope.tenantId]),
  });
}

export function scopeForAppointmentAccess(
  principal: AuthenticatedPrincipal,
  mode: "read" | "write",
): TenantScope {
  const appointment = appointmentScope(principal, mode);
  return Object.freeze({
    tenantId: appointment.tenantId,
    actorUserId: principal.userId,
    actorRole: principal.role,
    ...(appointment.doctorId ? { doctorId: appointment.doctorId } : {}),
  });
}
