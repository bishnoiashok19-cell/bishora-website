import {
  assertCustomerWorkspacePermission,
  assertTenantScope,
  validateBusinessProfileInput,
  type AgentConfiguration,
  type BusinessProfile,
  type ConversationSummary,
  type CustomerSession,
  type CustomerWorkspaceRepository,
  type KnowledgeDocument,
  type PurchasedAgent,
  type UsageBillingSummary,
  type WorkspaceMembership,
  type CustomerWorkspaceRole,
} from "./customer-workspace.js";

function assertTenantRows<T extends { readonly tenantId: string }>(
  session: CustomerSession,
  rows: readonly T[],
): readonly T[] {
  for (const row of rows) assertTenantScope(session, row.tenantId);
  return rows;
}

function assertTenantRow<T extends { readonly tenantId: string }>(
  session: CustomerSession,
  row: T | null,
): T | null {
  if (row) assertTenantScope(session, row.tenantId);
  return row;
}

/**
 * Authorization facade for customer workspace use-cases.
 * Mount only behind an adapter that has already verified the session token
 * and resolved its active tenant membership.
 */
export class CustomerWorkspaceService {
  constructor(private readonly repository: CustomerWorkspaceRepository) {}

  async getBusinessProfile(session: CustomerSession): Promise<BusinessProfile | null> {
    assertCustomerWorkspacePermission(session, "profile:read");
    return assertTenantRow(session, await this.repository.getBusinessProfile(session));
  }

  async updateBusinessProfile(
    session: CustomerSession,
    input: Pick<BusinessProfile, "businessName" | "businessType" | "contactEmail" | "contactPhone" | "timezone" | "locale">,
  ): Promise<BusinessProfile> {
    assertCustomerWorkspacePermission(session, "profile:write");
    validateBusinessProfileInput(input);
    return assertTenantScope(session, (await this.repository.updateBusinessProfile(session, input)).tenantId),
      await this.repository.updateBusinessProfile(session, input);
  }

  async listPurchasedAgents(session: CustomerSession): Promise<readonly PurchasedAgent[]> {
    assertCustomerWorkspacePermission(session, "agents:read");
    return assertTenantRows(session, await this.repository.listPurchasedAgents(session));
  }

  async getAgentConfiguration(session: CustomerSession, agentId: string): Promise<AgentConfiguration | null> {
    assertCustomerWorkspacePermission(session, "agents:read");
    if (!agentId.trim()) throw new Error("AGENT_ID_REQUIRED");
    return assertTenantRow(session, await this.repository.getAgentConfiguration(session, agentId));
  }

  async saveAgentConfiguration(
    session: CustomerSession,
    agentId: string,
    input: Omit<AgentConfiguration, "tenantId" | "agentId" | "updatedAt" | "updatedBy">,
  ): Promise<AgentConfiguration> {
    assertCustomerWorkspacePermission(session, "agents:configure");
    if (!agentId.trim()) throw new Error("AGENT_ID_REQUIRED");
    const saved = await this.repository.saveAgentConfiguration(session, agentId, input);
    assertTenantScope(session, saved.tenantId);
    if (saved.agentId !== agentId) throw new Error("AGENT_CONFIGURATION_ID_MISMATCH");
    return saved;
  }

  async listKnowledgeDocuments(session: CustomerSession): Promise<readonly KnowledgeDocument[]> {
    assertCustomerWorkspacePermission(session, "knowledge:read");
    return assertTenantRows(session, await this.repository.listKnowledgeDocuments(session));
  }

  async listConversations(session: CustomerSession, limit = 50): Promise<readonly ConversationSummary[]> {
    assertCustomerWorkspacePermission(session, "conversations:read");
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("CONVERSATION_LIMIT_INVALID");
    return assertTenantRows(session, await this.repository.listConversations(session, limit));
  }

  async getUsageSummary(
    session: CustomerSession,
    periodStart: string,
    periodEnd: string,
  ): Promise<UsageBillingSummary | null> {
    assertCustomerWorkspacePermission(session, "usage:read");
    const start = Date.parse(periodStart);
    const end = Date.parse(periodEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new Error("USAGE_PERIOD_INVALID");
    }
    return assertTenantRow(session, await this.repository.getUsageSummary(session, periodStart, periodEnd));
  }

  async listTeamMembers(session: CustomerSession): Promise<readonly WorkspaceMembership[]> {
    assertCustomerWorkspacePermission(session, "team:read");
    return assertTenantRows(session, await this.repository.listTeamMembers(session));
  }

  async inviteTeamMember(
    session: CustomerSession,
    email: string,
    role: CustomerWorkspaceRole,
  ): Promise<WorkspaceMembership> {
    assertCustomerWorkspacePermission(session, "team:manage");
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 180) {
      throw new Error("TEAM_MEMBER_EMAIL_INVALID");
    }
    if (role === "business_owner") throw new Error("BUSINESS_OWNER_ROLE_CANNOT_BE_INVITED");
    const invited = await this.repository.inviteTeamMember(session, normalizedEmail, role);
    assertTenantScope(session, invited.tenantId);
    if (invited.role !== role || invited.email.toLowerCase() !== normalizedEmail) {
      throw new Error("TEAM_INVITATION_RESULT_MISMATCH");
    }
    return invited;
  }

  async updateTeamMemberRole(
    session: CustomerSession,
    membershipId: string,
    role: CustomerWorkspaceRole,
  ): Promise<WorkspaceMembership> {
    assertCustomerWorkspacePermission(session, "team:manage");
    if (!membershipId.trim()) throw new Error("MEMBERSHIP_ID_REQUIRED");
    if (role === "business_owner") throw new Error("BUSINESS_OWNER_ROLE_CANNOT_BE_ASSIGNED");
    const updated = await this.repository.updateTeamMemberRole(session, membershipId, role);
    assertTenantScope(session, updated.tenantId);
    if (updated.id !== membershipId || updated.role !== role) throw new Error("MEMBERSHIP_UPDATE_RESULT_MISMATCH");
    return updated;
  }
}
