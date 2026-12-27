/**
 * Customer Workspace domain contracts for Phase 4.
 *
 * These are backend-facing contracts, not a production auth/database adapter.
 * Implementations must derive tenantId from a verified session and must never
 * trust a tenantId supplied by a browser request as authorization.
 */

export type CustomerWorkspaceRole = "business_owner" | "workspace_admin" | "manager" | "staff" | "viewer";
export type WorkspaceMembershipStatus = "invited" | "active" | "suspended" | "revoked";

export interface CustomerSession {
  readonly userId: string;
  readonly tenantId: string;
  readonly membershipId: string;
  readonly role: CustomerWorkspaceRole;
  readonly authenticated: true;
  readonly expiresAt: string;
}

export interface BusinessProfile {
  readonly tenantId: string;
  readonly businessName: string;
  readonly businessType: string;
  readonly contactEmail: string;
  readonly contactPhone?: string;
  readonly timezone: string;
  readonly locale: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkspaceMembership {
  readonly id: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly email: string;
  readonly displayName?: string;
  readonly role: CustomerWorkspaceRole;
  readonly status: WorkspaceMembershipStatus;
  readonly invitedAt?: string;
  readonly joinedAt?: string;
}

export interface PurchasedAgent {
  readonly tenantId: string;
  readonly agentId: string;
  readonly agentVersion: string;
  readonly displayName: string;
  readonly status: "active" | "paused" | "pending_setup" | "suspended";
  readonly assignedAt: string;
  readonly configurationVersion: number;
}

export interface AgentConfiguration {
  readonly tenantId: string;
  readonly agentId: string;
  readonly enabledCapabilities: readonly string[];
  readonly enabledToolIds: readonly string[];
  readonly approvedKnowledgeCollectionIds: readonly string[];
  readonly humanHandoffEnabled: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export interface KnowledgeDocument {
  readonly id: string;
  readonly tenantId: string;
  readonly collectionId: string;
  readonly fileName: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly status: "pending" | "processing" | "ready" | "failed" | "deleted";
  readonly uploadedAt: string;
  readonly uploadedBy: string;
}

export interface ConversationSummary {
  readonly id: string;
  readonly tenantId: string;
  readonly agentId: string;
  readonly channel: "web" | "whatsapp" | "api";
  readonly status: "open" | "handed_off" | "closed";
  readonly startedAt: string;
  readonly lastMessageAt: string;
  readonly participantLabel?: string;
}

export interface UsageBillingSummary {
  readonly tenantId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly requests: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly estimatedCostMinor: number;
  readonly currency: string;
  readonly includedLimit: number | null;
  readonly measuredAt: string;
}

export type WorkspacePermission =
  | "profile:read" | "profile:write"
  | "agents:read" | "agents:configure"
  | "knowledge:read" | "knowledge:write"
  | "conversations:read"
  | "usage:read"
  | "team:read" | "team:manage";

const ROLE_PERMISSIONS: Readonly<Record<CustomerWorkspaceRole, readonly WorkspacePermission[]>> = {
  business_owner: [
    "profile:read", "profile:write", "agents:read", "agents:configure",
    "knowledge:read", "knowledge:write", "conversations:read", "usage:read",
    "team:read", "team:manage",
  ],
  workspace_admin: [
    "profile:read", "profile:write", "agents:read", "agents:configure",
    "knowledge:read", "knowledge:write", "conversations:read", "usage:read",
    "team:read", "team:manage",
  ],
  manager: [
    "profile:read", "agents:read", "agents:configure", "knowledge:read",
    "knowledge:write", "conversations:read", "usage:read", "team:read",
  ],
  staff: ["profile:read", "agents:read", "knowledge:read", "conversations:read"],
  viewer: ["profile:read", "agents:read", "usage:read", "team:read"],
};

export function customerWorkspaceHasPermission(
  session: CustomerSession,
  permission: WorkspacePermission,
): boolean {
  return session.authenticated === true &&
    Date.parse(session.expiresAt) > Date.now() &&
    ROLE_PERMISSIONS[session.role].includes(permission);
}

export function assertCustomerWorkspacePermission(
  session: CustomerSession,
  permission: WorkspacePermission,
): void {
  if (!customerWorkspaceHasPermission(session, permission)) {
    throw new Error("CUSTOMER_WORKSPACE_FORBIDDEN");
  }
}

export function assertTenantScope(session: CustomerSession, resourceTenantId: string): void {
  if (!session.authenticated || Date.parse(session.expiresAt) <= Date.now()) {
    throw new Error("CUSTOMER_WORKSPACE_UNAUTHENTICATED");
  }
  if (!resourceTenantId || session.tenantId !== resourceTenantId) {
    throw new Error("CUSTOMER_WORKSPACE_TENANT_MISMATCH");
  }
}

/**
 * Repository methods intentionally accept a verified session rather than a
 * raw tenant ID. Implementations must still enforce tenant filters in every
 * database query and storage path.
 */
export interface CustomerWorkspaceRepository {
  getBusinessProfile(session: CustomerSession): Promise<BusinessProfile | null>;
  updateBusinessProfile(
    session: CustomerSession,
    input: Pick<BusinessProfile, "businessName" | "businessType" | "contactEmail" | "contactPhone" | "timezone" | "locale">,
  ): Promise<BusinessProfile>;
  listPurchasedAgents(session: CustomerSession): Promise<readonly PurchasedAgent[]>;
  getAgentConfiguration(session: CustomerSession, agentId: string): Promise<AgentConfiguration | null>;
  saveAgentConfiguration(
    session: CustomerSession,
    agentId: string,
    input: Omit<AgentConfiguration, "tenantId" | "agentId" | "updatedAt" | "updatedBy">,
  ): Promise<AgentConfiguration>;
  listKnowledgeDocuments(session: CustomerSession): Promise<readonly KnowledgeDocument[]>;
  listConversations(session: CustomerSession, limit: number): Promise<readonly ConversationSummary[]>;
  getUsageSummary(session: CustomerSession, periodStart: string, periodEnd: string): Promise<UsageBillingSummary | null>;
  listTeamMembers(session: CustomerSession): Promise<readonly WorkspaceMembership[]>;
  inviteTeamMember(session: CustomerSession, email: string, role: CustomerWorkspaceRole): Promise<WorkspaceMembership>;
  updateTeamMemberRole(session: CustomerSession, membershipId: string, role: CustomerWorkspaceRole): Promise<WorkspaceMembership>;
}

/** Validate a bounded, display-safe business profile update before persistence. */
export function validateBusinessProfileInput(input: {
  businessName: string;
  businessType: string;
  contactEmail: string;
  contactPhone?: string;
  timezone: string;
  locale: string;
}): void {
  if (input.businessName.trim().length < 2 || input.businessName.length > 140) {
    throw new Error("BUSINESS_NAME_INVALID");
  }
  if (!input.businessType.trim() || input.businessType.length > 80) {
    throw new Error("BUSINESS_TYPE_INVALID");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail) || input.contactEmail.length > 180) {
    throw new Error("BUSINESS_EMAIL_INVALID");
  }
  if (input.contactPhone && input.contactPhone.length > 30) {
    throw new Error("BUSINESS_PHONE_INVALID");
  }
  if (!input.timezone.trim() || input.timezone.length > 80 || !input.locale.trim() || input.locale.length > 20) {
    throw new Error("BUSINESS_LOCALE_OR_TIMEZONE_INVALID");
  }
}
