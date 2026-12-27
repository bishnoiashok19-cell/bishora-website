import type { D1Database } from "@cloudflare/workers-types";
import type { MembershipRepository, TenantMembership } from "../../agent-runtime/src/identity.js";
import type { AuditEvent, AuditSink } from "../../agent-runtime/src/audit.js";
import type { SessionRecord, SessionRepository } from "../../agent-runtime/src/session.js";

type UserRow = { id: string };
type MembershipRow = {
  id: string; tenant_id: string; user_id: string; role: TenantMembership["role"];
  status: TenantMembership["status"]; doctor_id: string | null;
};
type SessionRow = {
  id: string; tenant_id: string; membership_id: string; token_hash: string;
  expires_at: string; revoked_at: string | null;
};

/** D1-backed adapters. The caller must pass only provider-verified subjects. */
export function createClinicIdentityStore(db: D1Database): {
  memberships: MembershipRepository;
  sessions: SessionRepository;
  audit: AuditSink;
} {
  const memberships: MembershipRepository = {
    async findByProviderSubject(provider, subject) {
      return db.prepare(
        "SELECT id FROM users WHERE identity_provider = ? AND identity_subject = ? AND status = 'active' LIMIT 1",
      ).bind(provider, subject).first<UserRow>().then((row) => row ? { userId: row.id } : null);
    },
    async findActiveMembership(userId, tenantId) {
      const row = await db.prepare(
        `SELECT m.id, m.tenant_id, m.user_id, m.role, m.status, m.doctor_id
         FROM tenant_memberships m
         JOIN tenants t ON t.id = m.tenant_id AND t.status = 'active'
         JOIN users u ON u.id = m.user_id AND u.status = 'active'
         LEFT JOIN doctors d ON d.tenant_id = m.tenant_id AND d.id = m.doctor_id AND d.active = 1
         WHERE m.user_id = ? AND m.tenant_id = ? AND m.status = 'active'
           AND (m.role != 'doctor' OR d.id IS NOT NULL)
         LIMIT 1`,
      ).bind(userId, tenantId).first<MembershipRow>();
      if (!row) return null;
      return {
        membershipId: row.id, tenantId: row.tenant_id, userId: row.user_id,
        role: row.role, status: row.status, doctorId: row.doctor_id,
      };
    },
  };

  const sessions: SessionRepository = {
    async insert(record: SessionRecord) {
      await db.prepare(
        `INSERT INTO auth_sessions
         (id, tenant_id, membership_id, token_hash, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(record.sessionId, record.tenantId, record.membershipId,
        record.tokenHash, record.expiresAt, record.revokedAt).run();
    },
    async findByTokenHash(tokenHash) {
      const row = await db.prepare(
        `SELECT id, tenant_id, membership_id, token_hash, expires_at, revoked_at
         FROM auth_sessions WHERE token_hash = ? LIMIT 1`,
      ).bind(tokenHash).first<SessionRow>();
      return row ? {
        sessionId: row.id, tenantId: row.tenant_id, membershipId: row.membership_id,
        tokenHash: row.token_hash, expiresAt: row.expires_at, revokedAt: row.revoked_at,
      } : null;
    },
    async revoke(sessionId, revokedAt) {
      await db.prepare(
        "UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
      ).bind(revokedAt, sessionId).run();
    },
  };

  const audit: AuditSink = {
    async append(event: AuditEvent) {
      await db.prepare(
        `INSERT INTO audit_events
         (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
          request_id, outcome, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        event.id, event.tenantId, event.actorId, event.actorType, event.action,
        event.resourceType, event.resourceId, event.correlationId, event.outcome,
        JSON.stringify(event.metadata ?? {}), event.occurredAt,
      ).run();
    },
  };

  return { memberships, sessions, audit };
}
