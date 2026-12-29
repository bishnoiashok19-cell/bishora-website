import { handleClinicManagement } from "./clinic-management";
import { handlePublicChat } from "./public-chat";
import { dispatchDueMessages } from "./outbox-worker";
import { handleProviderWebhook } from "./provider-webhook-routes";
import { enforceClinicApiRateLimit } from "./security-controls";

interface Env {
  DB: D1Database;
  APP_ENV: string;
  FIREBASE_PROJECT_ID?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  META_WHATSAPP_TOKEN?: string;
  META_PHONE_NUMBER_ID?: string;
  META_GRAPH_VERSION?: string;
  META_WEBHOOK_APP_SECRET?: string;
  META_WEBHOOK_VERIFY_TOKEN?: string;
  EMAIL_WEBHOOK_SECRET?: string;
}

type JsonRecord = Record<string, unknown>;

const ALLOWED_ORIGINS = new Set([
  "https://bishora.com",
  "https://www.bishora.com",
  "http://localhost:5173",
]);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

const error = (message: string, status: number, code: string) =>
  json({ error: { code, message } }, status);

const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const MAX_PUBLIC_BOOKING_BODY_BYTES = 16 * 1024;

async function readJsonObject(request: Request): Promise<JsonRecord | null> {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && !contentType.endsWith("+json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared.trim()) || Number(declared) > MAX_PUBLIC_BOOKING_BODY_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PUBLIC_BOOKING_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return null;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isValidPhone(phone: string): boolean {
  if (!/^\+?[0-9(][0-9 ()-]*[0-9]$/.test(phone)) return false;
  const digitCount = phone.replace(/\D/g, "").length;
  return digitCount >= 7 && digitCount <= 15;
}

async function tenantBySlug(db: D1Database, slug: string) {
  return db.prepare(
    "SELECT t.id, t.slug, t.name, t.timezone, COALESCE(p.booking_enabled, 1) AS booking_enabled FROM tenants t LEFT JOIN clinic_profiles p ON p.tenant_id=t.id WHERE t.slug = ? AND t.status = 'active' LIMIT 1",
  ).bind(slug).first<{ id: string; slug: string; name: string; timezone: string; booking_enabled: number }>();
}

type AppointmentReplay = { id: string; status: string; approval_status: string; created_at: string };

async function findPriorAppointment(
  db: D1Database,
  tenantId: string,
  idempotencyKey: string,
): Promise<AppointmentReplay | null> {
  return db.prepare(
    "SELECT id, status, approval_status, created_at FROM appointments WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1",
  ).bind(tenantId, idempotencyKey).first<AppointmentReplay>();
}

function replayResponse(prior: AppointmentReplay): Response {
  return json({
    appointment: { id: prior.id, status: prior.approval_status === "pending" ? "pending_approval" : prior.approval_status === "rejected" ? "rejected" : prior.status, createdAt: prior.created_at },
    repeated: true,
  });
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  const webhookResponse = await handleProviderWebhook(request, env);
  if (webhookResponse) return webhookResponse;
  const publicChatResponse = await handlePublicChat(request, env);
  if (publicChatResponse) return publicChatResponse;

  const clinicManagementResponse = await handleClinicManagement(request, env);
  if (clinicManagementResponse) return clinicManagementResponse;

  if (path === "/health") {
    if (request.method !== "GET") return error("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
    return json({ ok: true, service: "bishora-clinic-api", environment: env.APP_ENV || "unknown" });
  }

  const clinicMatch = path.match(/^\/api\/public\/clinics\/([a-z0-9-]+)(?:\/(doctors|services|slots|appointments))?$/);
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

  if (resource === "services" && request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT id, name, duration_minutes AS durationMinutes, fee_minor AS feeMinor, currency
       FROM services WHERE tenant_id = ? AND active = 1 ORDER BY name`,
    ).bind(tenant.id).all();
    return json({ services: result.results });
  }

  if (resource === "slots" && request.method === "GET") {
    const doctorId = (url.searchParams.get("doctorId") || "").trim();
    const serviceId = (url.searchParams.get("serviceId") || "").trim();
    if (!doctorId || !serviceId) return error("doctorId and serviceId are required.", 400, "INVALID_QUERY");
    if (!ID_PATTERN.test(doctorId) || !ID_PATTERN.test(serviceId)) {
      return error("doctorId and serviceId must be valid identifiers.", 400, "INVALID_QUERY");
    }
    const result = await env.DB.prepare(
      `SELECT s.id, s.doctor_id AS doctorId, s.service_id AS serviceId,
              s.starts_at AS startsAt, s.ends_at AS endsAt
       FROM appointment_slots s
       JOIN doctors d ON d.tenant_id = s.tenant_id AND d.id = s.doctor_id AND d.active = 1
       JOIN services sv ON sv.tenant_id = s.tenant_id AND sv.id = s.service_id AND sv.active = 1
       WHERE s.tenant_id = ? AND s.doctor_id = ? AND s.service_id = ?
         AND s.status = 'open' AND julianday(s.starts_at) > julianday('now')
       ORDER BY s.starts_at LIMIT 100`,
    ).bind(tenant.id, doctorId, serviceId).all();
    // Analytics is opt-in: no visitor cookie or analytics row is created without an explicit consent cookie.
    const cookies=request.headers.get("Cookie")||"";
    const consent=cookies.split(";").map((part)=>part.trim()).find((part)=>part.startsWith("bishora_analytics_consent="))?.slice("bishora_analytics_consent=".length);
    const cookieName="__Host-bishora-visitor";
    const existingCookie=cookies.split(";").map((part)=>part.trim()).find((part)=>part.startsWith(cookieName+"="))?.slice(cookieName.length+1);
    const validExisting=existingCookie&&/^[a-f0-9]{32}$/.test(existingCookie)?existingCookie:null;
    if(consent==="granted"){
      const visitorId=validExisting||crypto.randomUUID().replace(/-/g,"");
      const visitorDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(visitorId));
      const visitorHash=[...new Uint8Array(visitorDigest)].map((byte)=>byte.toString(16).padStart(2,"0")).join("");
      await env.DB.prepare(
        "INSERT INTO clinic_analytics_events(id,tenant_id,event_type,doctor_id,service_id,visitor_session_hash) VALUES(?,?,'appointment_slot_search',?,?,?)",
      ).bind(id("cae"), tenant.id, doctorId, serviceId, visitorHash).run();
      const response=json({ slots: result.results });
      response.headers.append("set-cookie",cookieName+"="+visitorId+"; Path=/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax");
      return response;
    }
    if(consent==="denied"&&validExisting){
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(validExisting));
      const hash=[...new Uint8Array(digest)].map((byte)=>byte.toString(16).padStart(2,"0")).join("");
      await env.DB.prepare("DELETE FROM clinic_analytics_events WHERE tenant_id=? AND visitor_session_hash=?").bind(tenant.id,hash).run();
      const response=json({ slots: result.results });
      response.headers.append("set-cookie",cookieName+"=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax");
      return response;
    }
    return json({ slots: result.results });
  }

  if (resource === "appointments" && request.method === "POST") {
    if (tenant.booking_enabled !== 1) return error("Online appointment booking is not enabled for this clinic.", 403, "BOOKING_DISABLED");
    const rawBody = await readJsonObject(request);
    if (!rawBody) {
      return error("Request body must be a valid JSON object within the allowed size.", 400, "INVALID_JSON_OR_BODY");
    }

    const slotId = typeof rawBody.slotId === "string" ? rawBody.slotId.trim() : "";
    const doctorId = typeof rawBody.doctorId === "string" ? rawBody.doctorId.trim() : "";
    const serviceId = typeof rawBody.serviceId === "string" ? rawBody.serviceId.trim() : "";
    const idempotencyKey = typeof rawBody.idempotencyKey === "string" ? rawBody.idempotencyKey.trim() : "";
    const patient = isRecord(rawBody.patient) ? rawBody.patient : {};
    const patientName = typeof patient.name === "string" ? patient.name.trim() : "";
    const patientPhone = typeof patient.phone === "string" ? patient.phone.trim() : "";
    const smsConsent = patient.consentToSms === true ? 1 : 0;

    if (!slotId || !doctorId || !serviceId || !idempotencyKey || !patientName || !patientPhone) {
      return error("slotId, doctorId, serviceId, patient name, patient phone and idempotencyKey are required.", 400, "VALIDATION_ERROR");
    }
    if (!ID_PATTERN.test(slotId) || !ID_PATTERN.test(doctorId) || !ID_PATTERN.test(serviceId)) {
      return error("slotId, doctorId and serviceId must be valid identifiers.", 400, "INVALID_IDENTIFIERS");
    }
    if (
      patientName.length > 100 ||
      patientPhone.length > 20 ||
      idempotencyKey.length > 120 ||
      CONTROL_CHAR_PATTERN.test(patientName) ||
      CONTROL_CHAR_PATTERN.test(idempotencyKey)
    ) {
      return error("One or more fields exceed the allowed length or contain invalid characters.", 400, "VALIDATION_ERROR");
    }
    if (!isValidPhone(patientPhone)) {
      return error("Enter a valid contact phone number.", 400, "INVALID_PHONE");
    }

    const prior = await findPriorAppointment(env.DB, tenant.id, idempotencyKey);
    if (prior) return replayResponse(prior);

    const slot = await env.DB.prepare(
      `SELECT s.id, s.starts_at, s.ends_at
       FROM appointment_slots s
       JOIN doctors d ON d.tenant_id = s.tenant_id AND d.id = s.doctor_id AND d.active = 1
       JOIN services sv ON sv.tenant_id = s.tenant_id AND sv.id = s.service_id AND sv.active = 1
       WHERE s.tenant_id = ? AND s.id = ? AND s.doctor_id = ? AND s.service_id = ?
         AND s.status = 'open' LIMIT 1`,
    ).bind(tenant.id, slotId, doctorId, serviceId).first<{ id: string; starts_at: string; ends_at: string }>();
    const startsAtMs = slot ? Date.parse(slot.starts_at) : Number.NaN;
    if (!slot || !Number.isFinite(startsAtMs) || startsAtMs <= Date.now()) {
      return error("That appointment slot is no longer available. Please choose another time.", 409, "SLOT_UNAVAILABLE");
    }

    const patientId = id("patient");
    const appointmentId = id("appt");
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO patients (id, tenant_id, name, phone, notification_sms_consent) VALUES (?, ?, ?, ?, ?)",
        ).bind(patientId, tenant.id, patientName, patientPhone, smsConsent),
        env.DB.prepare(
          "INSERT INTO appointments (id, tenant_id, slot_id, doctor_id, service_id, patient_id, source, idempotency_key, approval_status) VALUES (?, ?, ?, ?, ?, ?, 'web', ?, 'pending')",
        ).bind(appointmentId, tenant.id, slotId, doctorId, serviceId, patientId, idempotencyKey),
      ]);
    } catch (cause) {
      // A concurrent request may have completed with the same idempotency key.
      let concurrentPrior: AppointmentReplay | null = null;
      try {
        concurrentPrior = await findPriorAppointment(env.DB, tenant.id, idempotencyKey);
      } catch {
        // Fall through and report a safe booking failure below.
      }
      if (concurrentPrior) return replayResponse(concurrentPrior);

      const message = cause instanceof Error ? cause.message : "";
      if (message.includes("SLOT_UNAVAILABLE")) {
        return error("That slot was just booked. Please choose another time.", 409, "SLOT_UNAVAILABLE");
      }
      return error("The booking could not be completed. Please try again.", 500, "BOOKING_FAILED");
    }

    // Count confirmed bookings as an aggregate operational metric. Attach a visitor
    // session only when analytics consent was explicitly granted.
    const bookingCookies=request.headers.get("Cookie")||"";
    const bookingConsent=bookingCookies.split(";").map((part)=>part.trim()).find((part)=>part.startsWith("bishora_analytics_consent="))?.slice("bishora_analytics_consent=".length);
    const bookingVisitor=bookingConsent==="granted"?bookingCookies.split(";").map((part)=>part.trim()).find((part)=>part.startsWith("__Host-bishora-visitor="))?.slice("__Host-bishora-visitor=".length):null;
    const safeBookingVisitor=bookingVisitor&&/^[a-f0-9]{32}$/.test(bookingVisitor)?bookingVisitor:null;
    const bookingHash=safeBookingVisitor?await crypto.subtle.digest("SHA-256",new TextEncoder().encode(safeBookingVisitor)):null;
    const bookingVisitorHash=bookingHash?[...new Uint8Array(bookingHash)].map((byte)=>byte.toString(16).padStart(2,"0")).join(""):null;
    await env.DB.prepare(
      "INSERT INTO clinic_analytics_events(id,tenant_id,event_type,doctor_id,service_id,visitor_session_hash) VALUES(?,?,'appointment_booking_confirmed',?,?,?)",
    ).bind(id("cae"), tenant.id, doctorId, serviceId, bookingVisitorHash).run();

    return json({
      appointment: { id: appointmentId, status: "pending_approval", startsAt: slot.starts_at, endsAt: slot.ends_at },
      message: "Appointment request received and is awaiting clinic staff approval.",
    }, 201);
  }

  return error("Method not allowed.", 405, "METHOD_NOT_ALLOWED");
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") || "";
  const headers: Record<string, string> = {
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization,x-bishora-tenant,x-record-type,x-display-name",
    "vary": "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["access-control-allow-origin"] = origin;
  return headers;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      const rateLimitResponse = await enforceClinicApiRateLimit(request, env.DB, env.APP_ENV === "test");
      response = rateLimitResponse ?? await handle(request, env);
    } catch (cause) {
      // Do not log raw exception messages: provider/DB errors can contain
      // patient identifiers, request fragments, SQL details or credentials.
      // Keep the production log deliberately non-sensitive.
      if (env.APP_ENV === "test") {
        console.error("Unhandled clinic API test error:", cause);
      } else {
        console.error("Unhandled clinic API error; request failed.");
      }
      response = error("The service is temporarily unavailable. Please try again.", 500, "INTERNAL_ERROR");
    }
    const headers = new Headers(response.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("x-frame-options", "DENY");
    headers.set("referrer-policy", "no-referrer");
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
    if (new URL(request.url).protocol === "https:") {
      headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    }
    for (const [key, value] of Object.entries(corsHeaders(request))) headers.set(key, value);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      // Expired visitor sessions are retained only for the tenant-configured
      // retention period; deleting the parent cascades to transcript messages.
      await env.DB.prepare(`
        DELETE FROM clinic_chat_sessions
        WHERE tenant_id IN (SELECT id FROM tenants)
          AND COALESCE(last_message_at, created_at) < strftime(
            '%Y-%m-%dT%H:%M:%fZ','now',
            '-' || (SELECT chat_retention_days FROM tenants WHERE id=clinic_chat_sessions.tenant_id) || ' days'
          )
      `).run();
      await env.DB.prepare("DELETE FROM clinic_chat_rate_limits WHERE window_started_at < unixepoch() - 86400").run();
      await env.DB.prepare("DELETE FROM clinic_api_rate_limits WHERE window_started_at < unixepoch() - 86400").run();
      // Appointment funnel events contain no patient identity; retain only the latest 90 days.
      await env.DB.prepare("DELETE FROM clinic_analytics_events WHERE occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days')").run();
      await dispatchDueMessages(env);
    })());
  },
};
