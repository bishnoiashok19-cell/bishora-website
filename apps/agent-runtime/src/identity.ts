/**
 * Provider-neutral identity and authorization contracts.
 *
 * A host adapter must verify the identity provider's token/session before it
 * can construct VerifiedIdentity. Never construct this object from request JSON.
 */

export type TenantRole = "clinic_admin" | "doctor" | "receptionist" | "business_owner" | "staff";
export type MembershipStatus = "invited" | "active" | "suspended" | "revoked";

export interface VerifiedIdentity {
  readonly provider: string;
  readonly subject: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly authenticatedAt: string;
  readonly expiresAt: string;
}

export interface TenantMembership {
  readonly membershipId: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly role: TenantRole;
  readonly status: MembershipStatus;
  readonly doctorId: string | null;
}

export interface AuthenticatedPrincipal {
  readonly userId: string;
  readonly tenantId: string;
  readonly membershipId: string;
  readonly role: TenantRole;
  readonly doctorId: string | null;
  readonly authenticated: true;
}

export interface IdentityVerifier {
  verify(request: Request): Promise<VerifiedIdentity | null>;
}

export interface MembershipRepository {
  findByProviderSubject(provider: string, subject: string): Promise<{ userId: string } | null>;
  findActiveMembership(userId: string, tenantId: string): Promise<TenantMembership | null>;
}

export class AuthenticationError extends Error {
  constructor(readonly status: 401 | 403, message: string) {
    super(message);
    this.name = "AuthenticationError";
  }
}

/** Resolve tenant context only from verified identity plus stored membership. */
export async function resolvePrincipal(
  identity: VerifiedIdentity | null,
  tenantId: string,
  memberships: MembershipRepository,
  now = Date.now(),
): Promise<AuthenticatedPrincipal> {
  if (!identity) throw new AuthenticationError(401, "Authentication is required.");
  if (!identity.provider.trim() || !identity.subject.trim() || !tenantId.trim()) {
    throw new AuthenticationError(401, "Verified identity is incomplete.");
  }
  const expiresAt = Date.parse(identity.expiresAt);
  const authenticatedAt = Date.parse(identity.authenticatedAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now ||
      !Number.isFinite(authenticatedAt) || authenticatedAt > now + 60_000) {
    throw new AuthenticationError(401, "Identity session is invalid or expired.");
  }

  const user = await memberships.findByProviderSubject(identity.provider, identity.subject);
  if (!user) throw new AuthenticationError(403, "No active membership exists for this account.");
  const membership = await memberships.findActiveMembership(user.userId, tenantId);
  if (!membership || membership.status !== "active") {
    throw new AuthenticationError(403, "No active membership exists for this tenant.");
  }
  if (membership.tenantId !== tenantId || membership.userId !== user.userId) {
    throw new AuthenticationError(403, "Membership context is invalid.");
  }
  if (membership.role === "doctor" && !membership.doctorId) {
    throw new AuthenticationError(403, "Doctor membership is not linked to a doctor record.");
  }
  if (membership.role !== "doctor" && membership.doctorId !== null) {
    throw new AuthenticationError(403, "Non-doctor membership cannot be bound to a doctor record.");
  }

  return Object.freeze({
    userId: user.userId,
    tenantId: membership.tenantId,
    membershipId: membership.membershipId,
    role: membership.role,
    doctorId: membership.doctorId,
    authenticated: true,
  });
}

export type ClinicPermission =
  | "clinic:read" | "clinic:write"
  | "doctors:read" | "doctors:write"
  | "services:read" | "services:write"
  | "appointments:read:any" | "appointments:read:assigned"
  | "appointments:write:any" | "appointments:write:assigned"
  | "memberships:manage" | "audit:read";

const ROLE_PERMISSIONS: Readonly<Record<TenantRole, readonly ClinicPermission[]>> = {
  clinic_admin: [
    "clinic:read", "clinic:write", "doctors:read", "doctors:write",
    "services:read", "services:write", "appointments:read:any",
    "appointments:write:any", "memberships:manage", "audit:read",
  ],
  doctor: [
    "clinic:read", "doctors:read", "services:read",
    "appointments:read:assigned", "appointments:write:assigned",
  ],
  receptionist: [
    "clinic:read", "doctors:read", "doctors:write", "services:read",
    "appointments:read:any", "appointments:write:any",
  ],
  business_owner: ["clinic:read", "clinic:write", "services:read", "services:write"],
  staff: ["clinic:read", "doctors:read", "services:read"],
};

export function hasPermission(principal: AuthenticatedPrincipal, permission: ClinicPermission): boolean {
  return ROLE_PERMISSIONS[principal.role].includes(permission);
}

export function requirePermission(principal: AuthenticatedPrincipal, permission: ClinicPermission): void {
  if (!hasPermission(principal, permission)) {
    throw new AuthenticationError(403, "You do not have permission to perform this action.");
  }
}

/** Return only a tenant/doctor scope derived from the authenticated principal. */
export function appointmentScope(
  principal: AuthenticatedPrincipal,
  mode: "read" | "write",
): { readonly tenantId: string; readonly doctorId?: string } {
  if (principal.role === "doctor") {
    requirePermission(principal, mode === "read" ? "appointments:read:assigned" : "appointments:write:assigned");
    if (!principal.doctorId) throw new AuthenticationError(403, "Doctor scope is missing.");
    return Object.freeze({ tenantId: principal.tenantId, doctorId: principal.doctorId });
  }
  requirePermission(principal, mode === "read" ? "appointments:read:any" : "appointments:write:any");
  return Object.freeze({ tenantId: principal.tenantId });
}

/** Validate that a requested tenant is exactly the authenticated tenant. */
export function assertTenantScope(principal: AuthenticatedPrincipal, requestedTenantId: string): void {
  if (!requestedTenantId || requestedTenantId !== principal.tenantId) {
    throw new AuthenticationError(403, "Tenant access is not permitted.");
  }
}
