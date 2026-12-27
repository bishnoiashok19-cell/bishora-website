/**
 * BISHORA Agent Runtime — audit event contract.
 *
 * Persist audit records through an append-only adapter. Never place patient
 * messages, phone numbers, names, appointment notes, tokens, or model prompts
 * in audit metadata.
 */

export type AuditActorType = "user" | "agent" | "system" | "platform_operator";

export type AuditAction =
  | "agent.session.started"
  | "agent.session.completed"
  | "agent.session.failed"
  | "tool.execution.started"
  | "tool.execution.completed"
  | "tool.execution.denied"
  | "tool.execution.timed_out"
  | "appointment.created"
  | "appointment.updated"
  | "appointment.cancelled"
  | "access.denied"
  | "consent.recorded"
  | "data.exported"
  | "data.deletion.requested";

export interface AuditEvent {
  readonly id: string;
  readonly occurredAt: string;
  readonly tenantId: string;
  readonly actorType: AuditActorType;
  readonly actorId: string | null;
  readonly action: AuditAction;
  readonly resourceType: string;
  readonly resourceId: string | null;
  readonly correlationId: string;
  readonly outcome: "success" | "denied" | "failure";
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface AuditSink {
  append(event: AuditEvent): Promise<void>;
}

const FORBIDDEN_METADATA_KEYS = new Set([
  "name", "patientname", "phone", "mobile", "email", "address",
  "dob", "dateofbirth", "diagnosis", "symptoms", "notes",
  "prompt", "message", "transcript", "token", "authorization",
  "password", "secret", "apikey",
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Reject sensitive metadata instead of silently recording it. */
export function assertAuditMetadataSafe(
  metadata: Readonly<Record<string, string | number | boolean | null>> | undefined,
): void {
  if (!metadata) return;
  for (const key of Object.keys(metadata)) {
    if (FORBIDDEN_METADATA_KEYS.has(normalizeKey(key))) {
      throw new Error(`Sensitive audit metadata key is not allowed: ${key}`);
    }
  }
}

export async function writeAuditEvent(
  sink: AuditSink,
  event: AuditEvent,
): Promise<void> {
  if (!event.tenantId.trim() || !event.correlationId.trim()) {
    throw new Error("Tenant and correlation identifiers are required for audit events.");
  }
  if (!Number.isFinite(Date.parse(event.occurredAt))) {
    throw new Error("Audit event timestamp must be a valid ISO date.");
  }
  assertAuditMetadataSafe(event.metadata);
  await sink.append(Object.freeze({ ...event }));
}
