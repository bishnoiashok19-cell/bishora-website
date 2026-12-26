interface Env {
  DB: D1Database;
  APP_ENV: string;
}

type JsonRecord = Record<string, unknown>;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const error = (message: string, status: number, code: string) =>
  json({ error: { code, message } }, status);

const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;

async function tenantBySlug(db: D1Database, slug: string) {
  return db.prepare(
    "SELECT id, slug, name, timezone FROM tenants WHERE slug = ? AND status = 'active' LIMIT 1",
  ).bind(slug).first<{ id: string; slug: string; name: string; timezone: string }>();
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (path === "/health" && request.method === "GET") {
    return json({ ok: true, service: "bishora-clinic-api", environment: env.APP_ENV || "unknown" });
  }

  const clinicMatch = path.match(/^\/api\/public\/clinics\/([a-z0-9-]+)(?:\/(doctors|slots|appointments))?$/);
  if (!clinicMatch) return error("Route not found.", 404, "NOT_FOUND");

  const [, slug, resource] = clinicMatch;
  const tenant = await tenantBySlug(env.DB, slug);
  if (!tenant) return error("Clinic not found.", 404, "CLINIC_NOT_FOUND");

  if (!resource && request.method === "GET") {
    return json({ clinic: tenant });
  }

  if (resource === "doctors" && request.method === "GET") {
    const result = await env.DB.prepare(
      "SELECT id, name, specialty FROM doctors WHERE tenant_id = ? AND active = 1 ORDER BY name",
    ).bind(tenant.id).all();
    return json({ doctors: result.results });
  }

  if (resource === "slots" && request.method === "GET") {
    const doctorId = url.searchParams.get("doctorId");
    const serviceId = url.searchParams.get("serviceId");
    if (!doctorId || !serviceId) return error("doctorId and serviceId are required.", 400, "INVALID_QUERY");
    const result = await env.DB.prepare(
      `SELECT id, doctor_id AS doctorId, service_id AS serviceId, starts_at AS startsAt, ends_at AS endsAt
       FROM appointment_slots
       WHERE tenant_id = ? AND doctor_id = ? AND service_id = ? AND status = 'open' AND starts_at > ?
       ORDER BY starts_at LIMIT 100`,
    ).bind(tenant.id, doctorId, serviceId, new Date().toISOString()).all();
    return json({ slots: result.results });
  }

  if (resource === "appointments" && request.method === "POST") {
    let body: JsonRecord;
    try {
      body = await request.json() as JsonRecord;
    } catch {
      return error("Request body must be valid JSON.", 400, "INVALID_JSON");
    }

    const slotId = typeof body.slotId === "string" ? body.slotId : "";
    const doctorId = typeof body.doctorId === "string" ? body.doctorId : "";
    const serviceId = typeof body.serviceId === "string" ? body.serviceId : "";
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
    const patient = body.patient && typeof body.patient === "object" ? body.patient as JsonRecord : {};
    const patientName = typeof patient.name === "string" ? patient.name.trim() : "";
    const patientPhone = typeof patient.phone === "string" ? patient.phone.trim() : "";

    if (!slotId || !doctorId || !serviceId || !idempotencyKey || !patientName || !patientPhone) {
      return error("slotId, doctorId, serviceId, patient name, patient phone and idempotencyKey are required.", 400, "VALIDATION_ERROR");
    }
    if (patientName.length > 100 || patientPhone.length > 20 || idempotencyKey.length > 120) {
      return error("One or more fields exceed the allowed length.", 400, "VALIDATION_ERROR");
    }
    if (!/^\+?[0-9 ()-]{8,20}$/.test(patientPhone)) {
      return error("Enter a valid contact phone number.", 400, "INVALID_PHONE");
    }

    const prior = await env.DB.prepare(
      "SELECT id, status, created_at FROM appointments WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1",
    ).bind(tenant.id, idempotencyKey).first<{ id: string; status: string; created_at: string }>();
    if (prior) return json({ appointment: { id: prior.id, status: prior.status, createdAt: prior.created_at }, repeated: true });

    const slot = await env.DB.prepare(
      "SELECT id, starts_at, ends_at FROM appointment_slots WHERE tenant_id = ? AND id = ? AND doctor_id = ? AND service_id = ? AND status = 'open' LIMIT 1",
    ).bind(tenant.id, slotId, doctorId, serviceId).first<{ id: string; starts_at: string; ends_at: string }>();
    if (!slot || Date.parse(slot.starts_at) <= Date.now()) {
      return error("That appointment slot is no longer available. Please choose another time.", 409, "SLOT_UNAVAILABLE");
    }

    const patientId = id("patient");
    const appointmentId = id("appt");
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO patients (id, tenant_id, name, phone) VALUES (?, ?, ?, ?)",
        ).bind(patientId, tenant.id, patientName, patientPhone),
        env.DB.prepare(
          "INSERT INTO appointments (id, tenant_id, slot_id, doctor_id, service_id, patient_id, source, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, 'web', ?)",
        ).bind(appointmentId, tenant.id, slotId, doctorId, serviceId, patientId, idempotencyKey),
      ]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (message.includes("SLOT_UNAVAILABLE") || message.includes("UNIQUE constraint failed")) {
        return error("That slot was just booked. Please choose another time.", 409, "SLOT_UNAVAILABLE");
      }
      return error("The booking could not be completed. Please try again.", 500, "BOOKING_FAILED");
    }

    return json({
      appointment: { id: appointmentId, status: "confirmed", startsAt: slot.starts_at, endsAt: slot.ends_at },
      message: "Appointment booked successfully.",
    }, 201);
  }

  return error("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
}

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("Origin") || "";
  const allowed = new Set(["https://bishora.com", "https://www.bishora.com", "http://localhost:5173"]);
  return {
    "access-control-allow-origin": allowed.has(origin) ? origin : "https://bishora.com",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "vary": "Origin",
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await handle(request, env);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(request))) headers.set(key, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
