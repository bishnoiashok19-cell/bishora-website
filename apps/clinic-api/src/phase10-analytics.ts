import type { AuthenticatedPrincipal } from "../../agent-runtime/src/identity.js";
import { requirePermission } from "../../agent-runtime/src/identity.js";

type Period = { start: string; end: string };
type CountRow = { total: number };
type AgentPerformanceRow = {
  agentId: string; runs: number; completed: number; failed: number;
  averageDurationMs: number | null; p95DurationMs: number | null;
};
type UsageRow = {
  agentId: string; providerId: string; modelKey: string; requests: number;
  inputTokens: number; outputTokens: number; estimatedCostMicros: number;
};
type HandoffRow = { status: string; total: number };
type AppointmentFunnelRow = { eventType: string; total: number };

function validatePeriod(period: Period): void {
  const start = Date.parse(period.start), end = Date.parse(period.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end - start > 366 * 86400000) {
    throw new Error("ANALYTICS_PERIOD_INVALID");
  }
}

/**
 * Tenant-admin analytics for the clinic D1 domain.
 * Platform-admin analytics lives in marketplace-api; these databases are not joined.
 * The clinic principal is verified by the host adapter before it reaches this function.
 */
export async function getClinicPhase10Analytics(
  db: D1Database,
  principal: AuthenticatedPrincipal,
  period: Period,
) {
  requirePermission(principal, "audit:read");
  if (principal.role !== "clinic_admin") throw new Error("ANALYTICS_ADMIN_REQUIRED");
  validatePeriod(period);
  const tenantId = principal.tenantId;
  const [performance, usage, handoffs, conversations, appointmentFunnel, uniqueVisitors, errors, providerReliability, toolPerformance] = await Promise.all([
    db.prepare(
      `WITH run_rows AS (
         SELECT agent_id,duration_ms,
           ROW_NUMBER() OVER (PARTITION BY agent_id ORDER BY duration_ms) AS row_num,
           COUNT(*) OVER (PARTITION BY agent_id) AS sample_count
         FROM agent_events
         WHERE tenant_id=? AND occurred_at>=? AND occurred_at<?
           AND event_type IN ('run.completed','run.failed') AND duration_ms IS NOT NULL
       ), p95 AS (
         SELECT agent_id,MAX(CASE WHEN row_num=CAST((sample_count*95+99)/100 AS INTEGER) THEN duration_ms END) AS p95DurationMs
         FROM run_rows GROUP BY agent_id
       )
       SELECT e.agent_id AS agentId,COUNT(*) AS runs,
         SUM(CASE WHEN e.event_type='run.completed' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN e.event_type='run.failed' THEN 1 ELSE 0 END) AS failed,
         AVG(e.duration_ms) AS averageDurationMs,p.p95DurationMs
       FROM agent_events e LEFT JOIN p95 p ON p.agent_id=e.agent_id
       WHERE e.tenant_id=? AND e.occurred_at>=? AND e.occurred_at<?
         AND e.event_type IN ('run.completed','run.failed')
       GROUP BY e.agent_id,p.p95DurationMs ORDER BY runs DESC LIMIT 100`,
    ).bind(tenantId, period.start, period.end, tenantId, period.start, period.end).all<AgentPerformanceRow>(),
    db.prepare(
      `SELECT agent_id AS agentId,provider_id AS providerId,model_key AS modelKey,
        COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,
        COALESCE(SUM(output_tokens),0) AS outputTokens,
        COALESCE(SUM(estimated_cost_micros),0) AS estimatedCostMicros
       FROM agent_usage_records
       WHERE tenant_id=? AND occurred_at>=? AND occurred_at<?
       GROUP BY agent_id,provider_id,model_key ORDER BY estimatedCostMicros DESC LIMIT 200`,
    ).bind(tenantId, period.start, period.end).all<UsageRow>(),
    db.prepare(
      "SELECT status,COUNT(*) AS total FROM agent_handoffs WHERE tenant_id=? AND created_at>=? AND created_at<? GROUP BY status",
    ).bind(tenantId, period.start, period.end).all<HandoffRow>(),
    db.prepare(
      "SELECT COUNT(DISTINCT conversation_id) AS total FROM agent_conversation_messages WHERE tenant_id=? AND created_at>=? AND created_at<?",
    ).bind(tenantId, period.start, period.end).first<CountRow>(),
    db.prepare(
      "SELECT event_type AS eventType,COUNT(*) AS total FROM clinic_analytics_events WHERE tenant_id=? AND occurred_at>=? AND occurred_at<? GROUP BY event_type",
    ).bind(tenantId, period.start, period.end).all<AppointmentFunnelRow>(),
    db.prepare(
      "SELECT COUNT(DISTINCT visitor_session_hash) AS total FROM clinic_analytics_events WHERE tenant_id=? AND event_type='appointment_slot_search' AND visitor_session_hash IS NOT NULL AND occurred_at>=? AND occurred_at<?",
    ).bind(tenantId, period.start, period.end).first<CountRow>(),
    db.prepare(
      "SELECT error_code AS errorCode,COUNT(*) AS total,MAX(occurred_at) AS lastSeen FROM agent_events WHERE tenant_id=? AND event_type='run.failed' AND occurred_at>=? AND occurred_at<? GROUP BY error_code ORDER BY total DESC LIMIT 100",
    ).bind(tenantId, period.start, period.end).all<{ errorCode: string | null; total: number; lastSeen: string }>(),
    db.prepare(
      `SELECT json_extract(metadata_json,'$.providerId') AS providerId,
        COUNT(*) AS attempts,
        SUM(CASE WHEN event_type='provider.request.completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN event_type='provider.request.failed' THEN 1 ELSE 0 END) AS failed,
        AVG(duration_ms) AS averageLatencyMs,
        MAX(duration_ms) AS maxLatencyMs
       FROM agent_events
       WHERE tenant_id=? AND occurred_at>=? AND occurred_at<?
         AND event_type IN ('provider.request.completed','provider.request.failed')
       GROUP BY json_extract(metadata_json,'$.providerId')
       ORDER BY attempts DESC LIMIT 50`,
    ).bind(tenantId, period.start, period.end).all<{
      providerId: string | null; attempts: number; completed: number; failed: number;
      averageLatencyMs: number | null; maxLatencyMs: number | null;
    }>(),
    db.prepare(
      `SELECT agent_id AS agentId,json_extract(metadata_json,'$.toolId') AS toolId,
        COUNT(*) AS calls,
        SUM(CASE WHEN event_type='tool.completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN event_type='tool.failed' THEN 1 ELSE 0 END) AS failed,
        AVG(duration_ms) AS averageDurationMs,
        MAX(duration_ms) AS maxDurationMs
       FROM agent_events
       WHERE tenant_id=? AND occurred_at>=? AND occurred_at<?
         AND event_type IN ('tool.completed','tool.failed')
       GROUP BY agent_id,json_extract(metadata_json,'$.toolId')
       ORDER BY calls DESC LIMIT 200`,
    ).bind(tenantId, period.start, period.end).all<{
      agentId: string; toolId: string | null; calls: number; completed: number;
      failed: number; averageDurationMs: number | null; maxDurationMs: number | null;
    }>(),
  ]);
  const eventTypes = new Map(appointmentFunnel.results.map((row) => [row.eventType, row.total]));
  const slotSearches = eventTypes.get("appointment_slot_search") ?? 0;
  const confirmedBookings = eventTypes.get("appointment_booking_confirmed") ?? 0;
  return Object.freeze({
    tenantId,
    periodStart: period.start,
    periodEnd: period.end,
    agentPerformance: performance.results.map((row) => Object.freeze({
      ...row,
      successRate: row.runs ? row.completed / row.runs : null,
      failureRate: row.runs ? row.failed / row.runs : null,
    })),
    providerReliability: providerReliability.results.map((row) => Object.freeze({
      ...row,
      failureRate: row.attempts ? row.failed / row.attempts : null,
    })),
    toolPerformance: toolPerformance.results.map((row) => Object.freeze({
      ...row,
      failureRate: row.calls ? row.failed / row.calls : null,
    })),
    conversations: {
      conversationsWithMessages: conversations?.total ?? 0,
      handoffsByStatus: handoffs.results,
      note: "Handoff status is a resolution proxy; it does not prove user satisfaction or AI resolution.",
    },
    appointmentConversion: {
      slotSearches,
      uniqueVisitors: uniqueVisitors?.total ?? 0,
      confirmedBookings,
      bookingPerSearchRatio: slotSearches ? confirmedBookings / slotSearches : null,
      note: "Unique visitors are short-lived pseudonymous first-party sessions; repeat searches within a 30-minute session count once.",
    },
    modelApiUsage: usage.results,
    customerUsage: {
      requests: usage.results.reduce((sum, row) => sum + row.requests, 0),
      inputTokens: usage.results.reduce((sum, row) => sum + row.inputTokens, 0),
      outputTokens: usage.results.reduce((sum, row) => sum + row.outputTokens, 0),
    },
    costPerTenantAndAgent: usage.results.map((row) => ({
      tenantId, agentId: row.agentId, providerId: row.providerId, modelKey: row.modelKey,
      estimatedCostMicros: row.estimatedCostMicros, costBasis: "versioned_model_pricing_estimate",
    })),
    platformErrors: errors.results,
    coverage: {
      source: "clinic_api_d1",
      p95Latency: "not_computed",
      uniqueAppointmentVisitors: "short_lived_pseudonymous_session_hash",
      providerInvoiceReconciliation: "not_available",
      crossDatabaseMarketplaceOperationalEvents: "not_joined",
    },
  });
}
