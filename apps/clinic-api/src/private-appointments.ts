import type { D1Database } from "@cloudflare/workers-types";
import type { AuthenticatedPrincipal } from "../../agent-runtime/src/identity.js";
import { scopeForAppointmentAccess } from "../../agent-runtime/src/tenant.js";

export interface PrivateAppointment {
  readonly id: string;
  readonly status: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly doctorId: string;
  readonly serviceName: string;
  readonly patientName: string;
  readonly patientPhone?: string;
}

type AppointmentRow = {
  id: string; status: string; starts_at: string; ends_at: string;
  doctor_id: string; service_name: string; patient_name: string; patient_phone: string;
};

/** List appointments using a server-derived tenant and (for doctors) doctor scope. */
export async function listPrivateAppointments(
  db: D1Database,
  principal: AuthenticatedPrincipal,
  limit = 50,
): Promise<readonly PrivateAppointment[]> {
  const scope = scopeForAppointmentAccess(principal, "read");
  const safeLimit = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50;
  const doctorClause = scope.doctorId ? " AND a.doctor_id = ?" : "";
  const bindings = scope.doctorId
    ? [scope.tenantId, scope.doctorId, safeLimit]
    : [scope.tenantId, safeLimit];
  const includePhone = principal.role !== "doctor";
  const rows = await db.prepare(
    `SELECT a.id, a.status, s.starts_at, s.ends_at, a.doctor_id,
            sv.name AS service_name, p.name AS patient_name, p.phone AS patient_phone
     FROM appointments a
     JOIN appointment_slots s ON s.tenant_id = a.tenant_id AND s.id = a.slot_id
     JOIN services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
     JOIN patients p ON p.tenant_id = a.tenant_id AND p.id = a.patient_id
     WHERE a.tenant_id = ?${doctorClause}
     ORDER BY s.starts_at DESC LIMIT ?`,
  ).bind(...bindings).all<AppointmentRow>();

  return rows.results.map((row) => Object.freeze({
    id: row.id,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    doctorId: row.doctor_id,
    serviceName: row.service_name,
    patientName: row.patient_name,
    ...(includePhone ? { patientPhone: row.patient_phone } : {}),
  }));
}

/** A cross-tenant or out-of-doctor-scope appointment is deliberately indistinguishable from missing. */
export async function getPrivateAppointment(
  db: D1Database,
  principal: AuthenticatedPrincipal,
  appointmentId: string,
): Promise<PrivateAppointment | null> {
  if (!appointmentId.trim()) return null;
  const scope = scopeForAppointmentAccess(principal, "read");
  const doctorClause = scope.doctorId ? " AND a.doctor_id = ?" : "";
  const bindings = scope.doctorId
    ? [scope.tenantId, scope.doctorId, appointmentId]
    : [scope.tenantId, appointmentId];
  const row = await db.prepare(
    `SELECT a.id, a.status, s.starts_at, s.ends_at, a.doctor_id,
            sv.name AS service_name, p.name AS patient_name, p.phone AS patient_phone
     FROM appointments a
     JOIN appointment_slots s ON s.tenant_id = a.tenant_id AND s.id = a.slot_id
     JOIN services sv ON sv.tenant_id = a.tenant_id AND sv.id = a.service_id
     JOIN patients p ON p.tenant_id = a.tenant_id AND p.id = a.patient_id
     WHERE a.tenant_id = ?${doctorClause} AND a.id = ? LIMIT 1`,
  ).bind(...bindings).first<AppointmentRow>();
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    doctorId: row.doctor_id,
    serviceName: row.service_name,
    patientName: row.patient_name,
    ...(principal.role !== "doctor" ? { patientPhone: row.patient_phone } : {}),
  });
}
