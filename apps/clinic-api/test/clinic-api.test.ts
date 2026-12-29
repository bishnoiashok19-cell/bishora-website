import { readFileSync, readdirSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { listPrivateAppointments, getPrivateAppointment } from "../src/private-appointments.js";
import type { AuthenticatedPrincipal } from "../../agent-runtime/src/identity.js";
import { D1ConversationRepository, D1KnowledgeRepository, D1UsageRepository, D1AgentEventRepository, D1HandoffRepository, D1TenantModelPolicyRepository, D1PromptTemplateRepository, D1ModelPricingRepository, D1TenantUsageBudgetRepository, D1HandoffQueueRepository } from "../src/agent-runtime-store.js";
import { ConversationMemory } from "../../agent-runtime/src/conversation-memory.js";
import { TenantKnowledgeBase } from "../../agent-runtime/src/knowledge-base.js";
import { UsageMeter } from "../../agent-runtime/src/usage-metering.js";
import { AgentEventLogger } from "../../agent-runtime/src/agent-observability.js";
import { HumanHandoffService } from "../../agent-runtime/src/human-handoff.js";

type TestDb = Awaited<ReturnType<Miniflare["getD1Database"]>>;
type TestEnv = { DB: D1Database; APP_ENV: string };

const MIGRATION_SQL = readdirSync(new URL("../migrations/", import.meta.url))
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
const SEED_SQL = readFileSync(new URL("../seed/demo.sql", import.meta.url), "utf8");

const API_ORIGIN = "https://api.bishora.test";
const FUTURE_START = "2099-01-01T04:30:00.000Z";
const FUTURE_END = "2099-01-01T04:50:00.000Z";
const FUTURE_START_2 = "2099-01-01T05:00:00.000Z";
const FUTURE_END_2 = "2099-01-01T05:20:00.000Z";
const BLOCKED_START = "2099-01-01T05:30:00.000Z";
const BLOCKED_END = "2099-01-01T05:50:00.000Z";
const BOOKED_START = "2099-01-01T06:00:00.000Z";
const BOOKED_END = "2099-01-01T06:20:00.000Z";
const INACTIVE_DOCTOR_START = "2099-01-01T06:30:00.000Z";
const INACTIVE_DOCTOR_END = "2099-01-01T06:50:00.000Z";
const OTHER_TENANT_START = "2099-01-01T07:00:00.000Z";
const OTHER_TENANT_END = "2099-01-01T07:20:00.000Z";
const EXPIRED_START = "2000-01-01T04:30:00.000Z";
const EXPIRED_END = "2000-01-01T04:50:00.000Z";

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let buffer = "";
  let state: "normal" | "single" | "double" | "line" | "block" = "normal";

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];
    buffer += char;

    if (state === "line") {
      if (char === "\n") state = "normal";
      continue;
    }
    if (state === "block") {
      if (char === "*" && next === "/") {
        buffer += next;
        index += 1;
        state = "normal";
      }
      continue;
    }
    if (state === "single") {
      if (char === "'" && next === "'") {
        buffer += next;
        index += 1;
      } else if (char === "'") {
        state = "normal";
      }
      continue;
    }
    if (state === "double") {
      if (char === '"' && next === '"') {
        buffer += next;
        index += 1;
      } else if (char === '"') {
        state = "normal";
      }
      continue;
    }

    if (char === "'") {
      state = "single";
    } else if (char === '"') {
      state = "double";
    } else if (char === "-" && next === "-") {
      buffer += next;
      index += 1;
      state = "line";
    } else if (char === "/" && next === "*") {
      buffer += next;
      index += 1;
      state = "block";
    } else if (char === ";") {
      const statementStart = buffer.replace(/^\s*(?:(?:--[^\n]*(?:\n|$))|(?:\/\*[\s\S]*?\*\/\s*))*/, "");
      if (/^CREATE\s+TRIGGER\b/i.test(statementStart)) {
        const opens = (buffer.match(/\b(BEGIN|CASE)\b/gi) || []).length;
        const closes = (buffer.match(/\bEND\b/gi) || []).length;
        if (closes < opens) continue;
      }
      const statement = buffer.trim().replace(/;$/, "").trim();
      if (statement) statements.push(statement);
      buffer = "";
    }
  }

  const tail = buffer.trim().replace(/;$/, "").trim();
  if (tail) statements.push(tail);
  return statements;
}

const SEED_STATEMENTS = splitSqlStatements(SEED_SQL);

async function execSql(db: TestDb | D1Database, sql: string): Promise<void> {
  for (const statement of splitSqlStatements(sql)) {
    await (db as TestDb).prepare(statement).run();
  }
}

let mf: Miniflare;
let db: TestDb;
let env: TestEnv;

async function resetData(): Promise<void> {
  await db.prepare("DROP TRIGGER IF EXISTS audit_events_no_update").run();
  await db.prepare("DROP TRIGGER IF EXISTS audit_events_no_delete").run();
  const cleanup = [
    "clinic_chat_messages", "clinic_message_delivery_logs", "clinic_message_outbox", "clinic_message_templates",
    "clinic_provider_webhook_events", "clinic_channel_consents", "clinic_chat_rate_limits", "clinic_chat_sessions",
    "clinic_knowledge_chunks", "clinic_knowledge_documents", "clinic_staff_invitations", "clinic_patient_record_refs",
    "appointment_status_history", "appointment_reschedule_history", "appointment_notification_outbox",
    "doctor_schedule_exceptions", "doctor_schedule_rules", "clinic_audit_events",
    "agent_handoffs", "agent_knowledge_chunks", "agent_knowledge_documents", "agent_conversation_messages",
    "agent_usage_records", "agent_events", "agent_tenant_model_policies", "agent_tenant_usage_budgets",
    "agent_prompt_templates", "agent_model_pricing", "clinic_analytics_events", "clinic_api_rate_limits",
    "audit_events", "auth_sessions", "tenant_memberships", "appointments", "patients", "appointment_slots",
    "services", "doctors", "clinic_staff", "clinic_profiles", "users", "tenants",
  ].map((table) => db.prepare(`DELETE FROM ${table}`));
  const seed = SEED_STATEMENTS.map((statement) => db.prepare(statement));
  await db.batch([
    ...cleanup,
    ...seed,
    db.prepare("INSERT INTO tenants (id, slug, name, timezone) VALUES (?, ?, ?, ?)")
      .bind("tenant_demo_2", "second-clinic", "Second Fictional Clinic", "Asia/Kolkata"),
    db.prepare("INSERT INTO doctors (id, tenant_id, name, specialty) VALUES (?, ?, ?, ?)")
      .bind("doctor_demo_2", "tenant_demo_2", "Dr. Vikram Fictional", "Dermatologist"),
    db.prepare("INSERT INTO services (id, tenant_id, name, duration_minutes, fee_minor, currency) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("service_demo_2", "tenant_demo_2", "Skin Consultation", 30, 80000, "INR"),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("slot_other_future", "tenant_demo_2", "doctor_demo_2", "service_demo_2", OTHER_TENANT_START, OTHER_TENANT_END),
    db.prepare("INSERT INTO doctors (id, tenant_id, name, specialty, active) VALUES (?, ?, ?, ?, ?)")
      .bind("doctor_inactive", "tenant_demo_1", "Dr. Inactive Fictional", "General Physician", 0),
    db.prepare("INSERT INTO services (id, tenant_id, name, duration_minutes, fee_minor, currency, active) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind("service_inactive", "tenant_demo_1", "Inactive Consultation", 20, 50000, "INR", 0),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("slot_test_future", "tenant_demo_1", "doctor_demo_1", "service_demo_1", FUTURE_START, FUTURE_END),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("slot_test_future_2", "tenant_demo_1", "doctor_demo_1", "service_demo_1", FUTURE_START_2, FUTURE_END_2),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at, status) VALUES (?, ?, ?, ?, ?, ?, 'blocked')")
      .bind("slot_test_blocked", "tenant_demo_1", "doctor_demo_1", "service_demo_1", BLOCKED_START, BLOCKED_END),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at, status) VALUES (?, ?, ?, ?, ?, ?, 'booked')")
      .bind("slot_test_booked", "tenant_demo_1", "doctor_demo_1", "service_demo_1", BOOKED_START, BOOKED_END),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("slot_inactive_doctor", "tenant_demo_1", "doctor_inactive", "service_demo_1", INACTIVE_DOCTOR_START, INACTIVE_DOCTOR_END),
    db.prepare("INSERT INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("slot_test_expired", "tenant_demo_1", "doctor_demo_1", "service_demo_1", EXPIRED_START, EXPIRED_END),
  ]);
  await db.prepare("CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'AUDIT_EVENTS_APPEND_ONLY'); END").run();
  await db.prepare("CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'AUDIT_EVENTS_APPEND_ONLY'); END").run();
}

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default { fetch() { return new Response('ok'); } }",
    d1Databases: ["DB"],
    compatibilityDate: "2026-12-26",
    logRequests: false,
  }));
  db = await mf.getD1Database("DB");
  for (const migration of MIGRATION_SQL) await execSql(db, migration);
  env = { DB: db as unknown as D1Database, APP_ENV: "test" };
});

afterAll(async () => {
  await mf.dispose();
});

beforeEach(async () => {
  await resetData();
});

function api(path: string, init: RequestInit = {}, envOverride: TestEnv = env): Promise<Response> {
  return worker.fetch(new Request(`${API_ORIGIN}${path}`, init), envOverride as never);
}

function jsonPost(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function validBooking(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slotId: "slot_test_future",
    doctorId: "doctor_demo_1",
    serviceId: "service_demo_1",
    patient: { name: "Demo Patient", phone: "+910000000000" },
    idempotencyKey: "test-idempotency-key-1",
    ...overrides,
  };
}

async function readJson(response: Response): Promise<any> {
  return await response.json();
}

async function countRows(table: string, where = "1 = 1", ...binds: unknown[]): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`)
    .bind(...binds)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

function createFakeDb(options: {
  first?: (sql: string, args: unknown[]) => unknown;
  batch?: () => Promise<unknown>;
}): D1Database {
  const makeStatement = (sql: string, args: unknown[]) => ({
    first: async () => options.first?.(sql, args) ?? null,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true }),
    bind: (...nextArgs: unknown[]) => makeStatement(sql, nextArgs),
  });

  return {
    prepare: (sql: string) => makeStatement(sql, []),
    batch: async () => options.batch ? await options.batch() : [],
  } as unknown as D1Database;
}

describe("health and routing", () => {
  it("returns health status with safe response headers", async () => {
    const response = await api("/health");
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({
      ok: true,
      service: "bishora-clinic-api",
      environment: "test",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("returns 405 for unsupported health methods", async () => {
    const response = await api("/health", { method: "POST" });
    expect(response.status).toBe(405);
    expect(await readJson(response)).toEqual({
      error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." },
    });
  });

  it("returns 404 for unknown clinics and unknown routes", async () => {
    const unknownClinic = await api("/api/public/clinics/does-not-exist");
    expect(unknownClinic.status).toBe(404);
    expect(await readJson(unknownClinic)).toEqual({
      error: { code: "CLINIC_NOT_FOUND", message: "Clinic not found." },
    });

    const unknownClinicDoctors = await api("/api/public/clinics/does-not-exist/doctors");
    expect(unknownClinicDoctors.status).toBe(404);
    expect((await readJson(unknownClinicDoctors)).error.code).toBe("CLINIC_NOT_FOUND");

    for (const path of ["/api/unknown", "/api/public/clinics/demo-clinic/unknown", "/api/public/clinics/"]) {
      const response = await api(path);
      expect(response.status).toBe(404);
      expect(await readJson(response)).toEqual({
        error: { code: "NOT_FOUND", message: "Route not found." },
      });
    }
  });

  it("returns 405 for unsupported methods on known resources", async () => {
    for (const [path, method] of [
      ["/api/public/clinics/demo-clinic", "POST"],
      ["/api/public/clinics/demo-clinic/appointments", "GET"],
      ["/api/public/clinics/demo-clinic/doctors", "POST"],
    ] as const) {
      const response = await api(path, { method });
      expect(response.status).toBe(405);
      expect((await readJson(response)).error.code).toBe("METHOD_NOT_ALLOWED");
    }
  });

  it("returns public clinic profile, active doctors and active services only", async () => {
    const clinic = await api("/api/public/clinics/demo-clinic");
    expect(clinic.status).toBe(200);
    expect(await readJson(clinic)).toEqual({
      clinic: {
        id: "tenant_demo_1",
        slug: "demo-clinic",
        name: "Bishora Demo Clinic",
        timezone: "Asia/Kolkata",
        booking_enabled: 1,
      },
    });

    const doctors = await readJson(await api("/api/public/clinics/demo-clinic/doctors"));
    expect(doctors.doctors).toEqual([
      { id: "doctor_demo_1", name: "Dr. Asha Sharma", specialty: "General Physician" },
    ]);

    const services = await readJson(await api("/api/public/clinics/demo-clinic/services"));
    expect(services.services).toEqual([
      {
        id: "service_demo_1",
        name: "General Consultation",
        durationMinutes: 20,
        feeMinor: 50000,
        currency: "INR",
      },
    ]);
  });

  it("returns only open future slots for active doctor/service pairs", async () => {
    const missing = await api("/api/public/clinics/demo-clinic/slots");
    expect(missing.status).toBe(400);
    expect((await readJson(missing)).error.code).toBe("INVALID_QUERY");

    const malformed = await api("/api/public/clinics/demo-clinic/slots?doctorId=bad%20id&serviceId=service_demo_1");
    expect(malformed.status).toBe(400);
    expect((await readJson(malformed)).error.code).toBe("INVALID_QUERY");

    const response = await api("/api/public/clinics/demo-clinic/slots?doctorId=doctor_demo_1&serviceId=service_demo_1");
    expect(response.status).toBe(200);
    const slotIds = (await readJson(response)).slots.map((slot: { id: string }) => slot.id);
    expect(slotIds).toContain("slot_test_future");
    expect(slotIds).toContain("slot_test_future_2");
    expect(slotIds).not.toContain("slot_test_expired");
    expect(slotIds).not.toContain("slot_test_blocked");
    expect(slotIds).not.toContain("slot_test_booked");
    expect(slotIds).not.toContain("slot_other_future");

    const inactiveDoctorSlots = await api("/api/public/clinics/demo-clinic/slots?doctorId=doctor_inactive&serviceId=service_demo_1");
    expect(inactiveDoctorSlots.status).toBe(200);
    expect((await readJson(inactiveDoctorSlots)).slots).toEqual([]);

    const crossTenantSlots = await api("/api/public/clinics/demo-clinic/slots?doctorId=doctor_demo_2&serviceId=service_demo_2");
    expect(crossTenantSlots.status).toBe(200);
    expect((await readJson(crossTenantSlots)).slots).toEqual([]);
  });
});

describe("booking validation", () => {
  it("rejects malformed JSON, empty bodies and non-object JSON", async () => {
    for (const body of ["{", ""]) {
      const response = await api("/api/public/clinics/demo-clinic/appointments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
      expect(await readJson(response)).toEqual({
        error: { code: "INVALID_JSON_OR_BODY", message: "Request body must be a valid JSON object within the allowed size." },
      });
    }

    for (const body of [null, [], "text", 123, true]) {
      const response = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(body));
      expect(response.status).toBe(400);
      expect((await readJson(response)).error.code).toBe("INVALID_JSON_OR_BODY");
    }
    expect(await countRows("appointments")).toBe(0);
    expect(await countRows("patients")).toBe(0);
  });

  it("rejects missing, malformed and oversized booking fields", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [validBooking({ slotId: "" }), "VALIDATION_ERROR"],
      [validBooking({ doctorId: undefined }), "VALIDATION_ERROR"],
      [validBooking({ serviceId: 123 }), "VALIDATION_ERROR"],
      [validBooking({ idempotencyKey: "   " }), "VALIDATION_ERROR"],
      [validBooking({ patient: null }), "VALIDATION_ERROR"],
      [validBooking({ patient: { name: "", phone: "+910000000000" } }), "VALIDATION_ERROR"],
      [validBooking({ patient: { name: "Demo Patient", phone: "" } }), "VALIDATION_ERROR"],
      [validBooking({ slotId: "bad slot id" }), "INVALID_IDENTIFIERS"],
      [validBooking({ doctorId: "../doctor" }), "INVALID_IDENTIFIERS"],
      [validBooking({ serviceId: "x".repeat(101) }), "INVALID_IDENTIFIERS"],
      [validBooking({ patient: { name: "x".repeat(101), phone: "+910000000000" } }), "VALIDATION_ERROR"],
      [validBooking({ patient: { name: "Demo\nPatient", phone: "+910000000000" } }), "VALIDATION_ERROR"],
      [validBooking({ patient: { name: "Demo Patient", phone: "123456789012345678901" } }), "VALIDATION_ERROR"],
      [validBooking({ idempotencyKey: "x".repeat(121) }), "VALIDATION_ERROR"],
      [validBooking({ idempotencyKey: "key\nwith-newline" }), "VALIDATION_ERROR"],
    ];

    for (const [body, code] of cases) {
      const response = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(body));
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await readJson(response)).error.code, JSON.stringify(body)).toBe(code);
    }
    expect(await countRows("appointments")).toBe(0);
    expect(await countRows("patients")).toBe(0);
  });

  it("rejects invalid phone numbers and accepts plausible phone formats", async () => {
    for (const phone of ["-------", "()()()()", "12345", "1234567890123456", "abc1234567", "1234567abc", "+ 910000000000", "910000000000+"]) {
      const response = await api(
        "/api/public/clinics/demo-clinic/appointments",
        jsonPost(validBooking({ patient: { name: "Demo Patient", phone } })),
      );
      expect(response.status, phone).toBe(400);
      expect((await readJson(response)).error.code, phone).toBe("INVALID_PHONE");
    }

    const validPhone = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ patient: { name: "Demo Patient", phone: "(98765) 43210" }, idempotencyKey: "valid-phone-key" })),
    );
    expect(validPhone.status).toBe(201);
  });
});

describe("booking behavior", () => {
  it("books an available slot and stores only the expected records", async () => {
    const response = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking(), { Origin: "https://bishora.com" }),
    );
    expect(response.status).toBe(201);
    const payload = await readJson(response);
    expect(payload.message).toBe("Appointment request received and is awaiting clinic staff approval.");
    expect(payload.appointment).toMatchObject({
      status: "pending_approval",
      startsAt: FUTURE_START,
      endsAt: FUTURE_END,
    });
    expect(payload.appointment.id).toMatch(/^appt_[a-f0-9]{32}$/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBe("https://bishora.com");

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("+910000000000");
    expect(serialized).not.toContain("Demo Patient");
    expect(serialized).not.toContain("test-idempotency-key-1");

    const appointment = await db.prepare(
      "SELECT tenant_id, slot_id, doctor_id, service_id, patient_id, status, approval_status, source, idempotency_key FROM appointments WHERE id = ?",
    ).bind(payload.appointment.id).first<Record<string, unknown>>();
    expect(appointment).toMatchObject({
      tenant_id: "tenant_demo_1",
      slot_id: "slot_test_future",
      doctor_id: "doctor_demo_1",
      service_id: "service_demo_1",
      status: "confirmed",
      approval_status: "pending",
      source: "web",
      idempotency_key: "test-idempotency-key-1",
    });
    expect(appointment?.patient_id).toMatch(/^patient_[a-f0-9]{32}$/);

    const patient = await db.prepare("SELECT tenant_id, name, phone FROM patients WHERE id = ?")
      .bind(appointment?.patient_id)
      .first<Record<string, unknown>>();
    expect(patient).toEqual({
      tenant_id: "tenant_demo_1",
      name: "Demo Patient",
      phone: "+910000000000",
    });

    const slot = await db.prepare("SELECT status FROM appointment_slots WHERE id = ?")
      .bind("slot_test_future")
      .first<{ status: string }>();
    expect(slot?.status).toBe("booked");
  });

  it("replays a duplicate idempotency key without creating another booking", async () => {
    const first = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(validBooking()));
    expect(first.status).toBe(201);
    const firstPayload = await readJson(first);

    const duplicate = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ slotId: "slot_test_future_2" })),
    );
    expect(duplicate.status).toBe(200);
    const duplicatePayload = await readJson(duplicate);
    expect(duplicatePayload).toEqual({
      appointment: {
        id: firstPayload.appointment.id,
        status: "pending_approval",
        createdAt: expect.any(String),
      },
      repeated: true,
    });

    expect(await countRows("appointments")).toBe(1);
    expect(await countRows("patients")).toBe(1);
    const secondSlot = await db.prepare("SELECT status FROM appointment_slots WHERE id = ?")
      .bind("slot_test_future_2")
      .first<{ status: string }>();
    expect(secondSlot?.status).toBe("open");
  });

  it("rejects already booked or blocked slots and expired slots", async () => {
    const first = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(validBooking()));
    expect(first.status).toBe(201);

    const alreadyBooked = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ idempotencyKey: "another-key" })),
    );
    expect(alreadyBooked.status).toBe(409);
    expect((await readJson(alreadyBooked)).error.code).toBe("SLOT_UNAVAILABLE");

    for (const slotId of ["slot_test_blocked", "slot_test_booked"]) {
      const response = await api(
        "/api/public/clinics/demo-clinic/appointments",
        jsonPost(validBooking({ slotId, idempotencyKey: `key-${slotId}` })),
      );
      expect(response.status, slotId).toBe(409);
      expect((await readJson(response)).error.code, slotId).toBe("SLOT_UNAVAILABLE");
    }

    const expired = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ slotId: "slot_test_expired", idempotencyKey: "expired-key" })),
    );
    expect(expired.status).toBe(409);
    expect((await readJson(expired)).error.code).toBe("SLOT_UNAVAILABLE");

    expect(await countRows("appointments")).toBe(1);
    expect(await countRows("patients")).toBe(1);
    const expiredSlot = await db.prepare("SELECT status FROM appointment_slots WHERE id = ?")
      .bind("slot_test_expired")
      .first<{ status: string }>();
    expect(expiredSlot?.status).toBe("open");
  });

  it("prevents concurrent double-booking of the same slot", async () => {
    const attempts = 8;
    const responses = await Promise.all(
      Array.from({ length: attempts }, (_, index) =>
        api(
          "/api/public/clinics/demo-clinic/appointments",
          jsonPost(validBooking({ idempotencyKey: `concurrent-key-${index}` })),
        ),
      ),
    );
    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);

    const success = responses.find((response) => response.status === 201);
    expect(success).toBeDefined();
    for (const response of responses.filter((item) => item.status === 409)) {
      expect((await readJson(response)).error.code).toBe("SLOT_UNAVAILABLE");
    }

    expect(await countRows("appointments")).toBe(1);
    expect(await countRows("patients")).toBe(1);
    const slot = await db.prepare("SELECT status FROM appointment_slots WHERE id = ?")
      .bind("slot_test_future")
      .first<{ status: string }>();
    expect(slot?.status).toBe("booked");
  });

  it("returns the same booking for concurrent duplicate idempotency keys", async () => {
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        api("/api/public/clinics/demo-clinic/appointments", jsonPost(validBooking({ idempotencyKey: "same-concurrent-key" }))),
      ),
    );
    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 200, 200, 201]);

    const payloads = await Promise.all(responses.map((response) => readJson(response)));
    const ids = new Set(payloads.map((payload) => payload.appointment.id));
    expect(ids.size).toBe(1);
    expect(payloads.filter((payload) => payload.repeated === true)).toHaveLength(3);
    expect(await countRows("appointments")).toBe(1);
    expect(await countRows("patients")).toBe(1);
  });

  it("allows rebooking a slot after the previous appointment is cancelled", async () => {
    const first = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(validBooking()));
    expect(first.status).toBe(201);
    const firstPayload = await readJson(first);

    await db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?")
      .bind(firstPayload.appointment.id)
      .run();
    const released = await db.prepare("SELECT status FROM appointment_slots WHERE id = ?")
      .bind("slot_test_future")
      .first<{ status: string }>();
    expect(released?.status).toBe("open");

    const second = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ idempotencyKey: "rebook-key" })),
    );
    expect(second.status).toBe(201);
    const secondPayload = await readJson(second);
    expect(secondPayload.appointment.id).not.toBe(firstPayload.appointment.id);
    expect(await countRows("appointments")).toBe(2);
    expect(await countRows("appointments", "status = 'confirmed'")).toBe(1);
  });
});

describe("tenant isolation and business rules", () => {
  it("rejects cross-tenant booking attempts without inserting records", async () => {
    const bodies = [
      validBooking({
        slotId: "slot_other_future",
        doctorId: "doctor_demo_2",
        serviceId: "service_demo_2",
        idempotencyKey: "cross-tenant-slot",
      }),
      validBooking({
        slotId: "slot_test_future",
        doctorId: "doctor_demo_2",
        serviceId: "service_demo_2",
        idempotencyKey: "cross-tenant-doctor",
      }),
      validBooking({
        slotId: "slot_test_future",
        doctorId: "doctor_demo_1",
        serviceId: "service_demo_2",
        idempotencyKey: "cross-tenant-service",
      }),
    ];

    for (const body of bodies) {
      const response = await api("/api/public/clinics/demo-clinic/appointments", jsonPost(body));
      expect(response.status).toBe(409);
      expect((await readJson(response)).error.code).toBe("SLOT_UNAVAILABLE");
    }
    expect(await countRows("appointments")).toBe(0);
    expect(await countRows("patients")).toBe(0);
  });

  it("keeps tenant listings and slots scoped to their own clinic", async () => {
    const doctors = await readJson(await api("/api/public/clinics/second-clinic/doctors"));
    expect(doctors.doctors).toEqual([
      { id: "doctor_demo_2", name: "Dr. Vikram Fictional", specialty: "Dermatologist" },
    ]);
    const services = await readJson(await api("/api/public/clinics/second-clinic/services"));
    expect(services.services).toEqual([
      {
        id: "service_demo_2",
        name: "Skin Consultation",
        durationMinutes: 30,
        feeMinor: 80000,
        currency: "INR",
      },
    ]);

    const ownSlots = await readJson(
      await api("/api/public/clinics/second-clinic/slots?doctorId=doctor_demo_2&serviceId=service_demo_2"),
    );
    expect(ownSlots.slots.map((slot: { id: string }) => slot.id)).toEqual(["slot_other_future"]);
    const foreignSlots = await readJson(
      await api("/api/public/clinics/second-clinic/slots?doctorId=doctor_demo_1&serviceId=service_demo_1"),
    );
    expect(foreignSlots.slots).toEqual([]);
  });

  it("hides inactive doctors/services and rejects booking their slots", async () => {
    const inactiveDoctorBooking = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({
        slotId: "slot_inactive_doctor",
        doctorId: "doctor_inactive",
        idempotencyKey: "inactive-doctor-key",
      })),
    );
    expect(inactiveDoctorBooking.status).toBe(409);
    expect((await readJson(inactiveDoctorBooking)).error.code).toBe("SLOT_UNAVAILABLE");

    await db.prepare("UPDATE services SET active = 0 WHERE id = 'service_demo_1'").run();
    const slots = await readJson(
      await api("/api/public/clinics/demo-clinic/slots?doctorId=doctor_demo_1&serviceId=service_demo_1"),
    );
    expect(slots.slots).toEqual([]);
    const inactiveServiceBooking = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking({ idempotencyKey: "inactive-service-key" })),
    );
    expect(inactiveServiceBooking.status).toBe(409);
    expect((await readJson(inactiveServiceBooking)).error.code).toBe("SLOT_UNAVAILABLE");
    expect(await countRows("appointments")).toBe(0);
    expect(await countRows("patients")).toBe(0);
  });

  it("treats suspended clinics as not found", async () => {
    await db.prepare("UPDATE tenants SET status = 'suspended' WHERE id = 'tenant_demo_2'").run();
    const profile = await api("/api/public/clinics/second-clinic");
    expect(profile.status).toBe(404);
    expect((await readJson(profile)).error.code).toBe("CLINIC_NOT_FOUND");

    const booking = await api(
      "/api/public/clinics/second-clinic/appointments",
      jsonPost(validBooking({
        slotId: "slot_other_future",
        doctorId: "doctor_demo_2",
        serviceId: "service_demo_2",
        idempotencyKey: "suspended-clinic-key",
      })),
    );
    expect(booking.status).toBe(404);
    expect((await readJson(booking)).error.code).toBe("CLINIC_NOT_FOUND");
    expect(await countRows("appointments")).toBe(0);
  });
});

describe("CORS, privacy and error handling", () => {
  it("only emits CORS headers for allowed origins", async () => {
    for (const origin of ["https://bishora.com", "https://www.bishora.com", "http://localhost:5173"]) {
      const response = await api("/health", { headers: { Origin: origin } });
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("vary")).toBe("Origin");
    }

    for (const origin of ["https://evil.example", ""]) {
      const response = await api("/health", { headers: origin ? { Origin: origin } : {} });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(response.headers.get("vary")).toBe("Origin");
    }

    const allowedPreflight = await api("/api/public/clinics/demo-clinic/appointments", {
      method: "OPTIONS",
      headers: { Origin: "https://bishora.com", "Access-Control-Request-Method": "POST" },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get("access-control-allow-origin")).toBe("https://bishora.com");
    expect(allowedPreflight.headers.get("access-control-allow-methods")).toBe("GET,POST,PATCH,DELETE,OPTIONS");
    expect(allowedPreflight.headers.get("access-control-allow-headers")).toBe("content-type,authorization,x-bishora-tenant,x-record-type,x-display-name");

    const disallowedPreflight = await api("/api/public/clinics/demo-clinic/appointments", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(disallowedPreflight.status).toBe(204);
    expect(disallowedPreflight.headers.get("access-control-allow-origin")).toBeNull();

    const errorResponse = await api("/api/public/clinics/missing", {
      headers: { Origin: "https://bishora.com" },
    });
    expect(errorResponse.status).toBe(404);
    expect(errorResponse.headers.get("access-control-allow-origin")).toBe("https://bishora.com");
  });

  it("returns safe structured JSON when database reads fail", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenDb = createFakeDb({
      first: () => {
        throw new Error("secret-db-error: connection lost");
      },
    });
    const response = await api(
      "/api/public/clinics/demo-clinic",
      { headers: { Origin: "https://bishora.com" } },
      { DB: brokenDb, APP_ENV: "test" },
    );
    expect(response.status).toBe(500);
    const body = await readJson(response);
    expect(body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "The service is temporarily unavailable. Please try again." },
    });
    expect(JSON.stringify(body)).not.toContain("secret-db-error");
    expect(response.headers.get("access-control-allow-origin")).toBe("https://bishora.com");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("returns a safe booking failure when the database write fails", async () => {
    const bookingDb = createFakeDb({
      first: (sql) => {
        if (sql.includes("FROM tenants")) {
          return {
            id: "tenant_demo_1",
            slug: "demo-clinic",
            name: "Bishora Demo Clinic",
            timezone: "Asia/Kolkata",
            booking_enabled: 1,
          };
        }
        if (sql.includes("idempotency_key")) return null;
        if (sql.includes("FROM appointment_slots s")) {
          return { id: "slot_test_future", starts_at: FUTURE_START, ends_at: FUTURE_END };
        }
        return null;
      },
      batch: async () => {
        throw new Error("D1_ERROR: secret disk failure");
      },
    });
    const response = await api(
      "/api/public/clinics/demo-clinic/appointments",
      jsonPost(validBooking()),
      { DB: bookingDb, APP_ENV: "test" },
    );
    expect(response.status).toBe(500);
    const body = await readJson(response);
    expect(body).toEqual({
      error: { code: "BOOKING_FAILED", message: "The booking could not be completed. Please try again." },
    });
    expect(JSON.stringify(body)).not.toContain("secret disk failure");
  });
});

describe("Phase 2 tenant-scoped runtime persistence", () => {
  it("persists conversation memory and knowledge documents within tenant scope", async () => {
    const memory = new ConversationMemory(new D1ConversationRepository(db as unknown as D1Database));
    const now = new Date().toISOString();
    await memory.append({ id: "memory_t1", tenantId: "tenant_demo_1", conversationId: "conversation_1", role: "user", content: "Clinic timing", createdAt: now });
    await memory.append({ id: "memory_t2", tenantId: "tenant_demo_2", conversationId: "conversation_1", role: "user", content: "Private tenant data", createdAt: now });
    await expect(memory.history("tenant_demo_1", "conversation_1")).resolves.toHaveLength(1);

    const kb = new TenantKnowledgeBase(new D1KnowledgeRepository(db as unknown as D1Database));
    await kb.add({ id: "doc_t1", tenantId: "tenant_demo_1", title: "Hours", content: "Clinic opens at nine in morning", source: "staff handbook", updatedAt: now });
    await kb.add({ id: "doc_t2", tenantId: "tenant_demo_2", title: "Private", content: "Other tenant secret", source: "private", updatedAt: now });
    const results = await kb.retrieve("tenant_demo_1", "clinic morning");
    expect(results.map((item) => item.documentId)).toEqual(["doc_t1"]);
    expect(results[0]?.text).toContain("Clinic opens");
    await db.prepare("INSERT INTO agent_tenant_usage_budgets (tenant_id,monthly_limit_micros,hard_limit,updated_at) VALUES (?,?,?,?)")
      .bind("tenant_demo_1",50000,1,now).run();
    await expect(new D1TenantUsageBudgetRepository(db as unknown as D1Database).find("tenant_demo_1"))
      .resolves.toMatchObject({ tenantId: "tenant_demo_1", monthlyLimitMicros: 50000, hardLimit: true });
  });

  it("records token usage, operational events and human handoff with tenant keys", async () => {
    const usage = new UsageMeter(new D1UsageRepository(db as unknown as D1Database));
    await usage.record({ id: "usage_t1", tenantId: "tenant_demo_1", agentId: "clinic-agent", conversationId: "conversation_1", providerId: "openai", modelKey: "test-model", inputTokens: 20, outputTokens: 10, estimatedCostMicros: 500, occurredAt: new Date().toISOString() });
    await expect(usage.totals("tenant_demo_1", "2000-01-01T00:00:00.000Z")).resolves.toMatchObject({ inputTokens: 20, outputTokens: 10, estimatedCostMicros: 500 });

    await db.prepare("INSERT INTO agent_tenant_model_policies (tenant_id,default_provider_id,default_model_key,allowed_models_json,max_output_tokens,updated_at) VALUES (?,?,?,?,?,?)")
      .bind("tenant_demo_1","openai","test-model",'["openai:test-model"]',500,new Date().toISOString()).run();
    await db.prepare("INSERT INTO agent_model_pricing (provider_id,model_key,input_micros_per_million,output_micros_per_million,effective_from) VALUES (?,?,?,?,?)")
      .bind("openai","test-model",100,200,"2026-01-01T00:00:00.000Z").run();
    await db.prepare("INSERT INTO agent_prompt_templates (id,version,vertical,system_instruction,enabled,created_at) VALUES (?,?,?,?,?,?)")
      .bind("clinic-base",1,"clinic","Safe clinic prompt",1,new Date().toISOString()).run();
    await expect(new D1TenantModelPolicyRepository(db as unknown as D1Database).find("tenant_demo_1")).resolves.toMatchObject({ defaultProviderId: "openai", allowedModels: ["openai:test-model"] });
    await expect(new D1ModelPricingRepository(db as unknown as D1Database).find("openai","test-model","2026-06-01T00:00:00.000Z")).resolves.toMatchObject({ inputMicrosPerMillion: 100 });
    await expect(new D1PromptTemplateRepository(db as unknown as D1Database).find("clinic-base",1)).resolves.toMatchObject({ systemInstruction: "Safe clinic prompt" });

    const logger = new AgentEventLogger(new D1AgentEventRepository(db as unknown as D1Database));
    await logger.write({ id: "event_t1", tenantId: "tenant_demo_1", agentId: "clinic-agent", correlationId: "corr-1", type: "run.completed", occurredAt: new Date().toISOString(), metadata: { channel: "web", phone: "should-not-persist" } });

    const handoff = new HumanHandoffService(new D1HandoffRepository(db as unknown as D1Database));
    await handoff.request({ id: "handoff_t1", tenantId: "tenant_demo_1", agentId: "clinic-agent", conversationId: "conversation_1", reason: "Staff requested", status: "open", createdAt: new Date().toISOString() });
    await handoff.transition("tenant_demo_1", "handoff_t1", "accepted", "staff-user");
    const queue = new D1HandoffQueueRepository(db as unknown as D1Database);
    await expect(queue.assign("tenant_demo_1", "handoff_t1", "staff-user", "urgent")).resolves.toBe(true);
    await expect(queue.listQueue("tenant_demo_1", ["accepted"])).resolves.toMatchObject([
      { id: "handoff_t1", assignedTo: "staff-user", priority: "urgent" },
    ]);
    await expect(new D1HandoffRepository(db as unknown as D1Database).find("tenant_demo_2", "handoff_t1")).resolves.toBeNull();
  });
});

describe("private appointment tenant isolation", () => {
  it("limits doctors to assigned appointments and removes patient phone from doctor responses", async () => {
    await db.prepare("INSERT INTO patients (id, tenant_id, name, phone) VALUES (?, ?, ?, ?)")
      .bind("patient_private_1", "tenant_demo_1", "Fictional Patient One", "+910000000001").run();
    await db.prepare("INSERT INTO patients (id, tenant_id, name, phone) VALUES (?, ?, ?, ?)")
      .bind("patient_private_2", "tenant_demo_2", "Fictional Patient Two", "+910000000002").run();
    await db.prepare(
      "INSERT INTO appointments (id, tenant_id, slot_id, doctor_id, service_id, patient_id, source, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, 'staff', ?)",
    ).bind("appt_private_1", "tenant_demo_1", "slot_test_future", "doctor_demo_1", "service_demo_1", "patient_private_1", "private-1").run();
    await db.prepare(
      "INSERT INTO appointments (id, tenant_id, slot_id, doctor_id, service_id, patient_id, source, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, 'staff', ?)",
    ).bind("appt_private_2", "tenant_demo_2", "slot_other_future", "doctor_demo_2", "service_demo_2", "patient_private_2", "private-2").run();

    const doctor: AuthenticatedPrincipal = {
      userId: "user-doctor", tenantId: "tenant_demo_1", membershipId: "membership-doctor",
      role: "doctor", doctorId: "doctor_demo_1", authenticated: true,
    };
    const admin: AuthenticatedPrincipal = {
      userId: "user-admin", tenantId: "tenant_demo_1", membershipId: "membership-admin",
      role: "clinic_admin", doctorId: null, authenticated: true,
    };

    const doctorRows = await listPrivateAppointments(db as unknown as D1Database, doctor);
    expect(doctorRows.map((row) => row.id)).toEqual(["appt_private_1"]);
    expect(doctorRows[0]).not.toHaveProperty("patientPhone");
    await expect(getPrivateAppointment(db as unknown as D1Database, doctor, "appt_private_2")).resolves.toBeNull();

    const adminRows = await listPrivateAppointments(db as unknown as D1Database, admin);
    expect(adminRows.map((row) => row.id)).toEqual(["appt_private_1"]);
    expect(adminRows[0]?.patientPhone).toBe("+910000000001");
  });
});

describe("migrations and demo seed", () => {
  it("applies the schema, triggers, unique index and fictional demo seed", async () => {
    const schemaObjects = await db.prepare(
      "SELECT type, name FROM sqlite_master WHERE name IN ('tenants','doctors','services','appointment_slots','patients','appointments','appointments_validate_open_slot','appointments_mark_slot_booked','appointments_release_slot_on_cancel','idx_appointment_slots_tenant_id','idx_appointments_active_slot') ORDER BY type, name",
    ).all<{ type: string; name: string }>();
    expect(schemaObjects.results).toEqual([
      { type: "index", name: "idx_appointment_slots_tenant_id" },
      { type: "index", name: "idx_appointments_active_slot" },
      { type: "table", name: "appointment_slots" },
      { type: "table", name: "appointments" },
      { type: "table", name: "doctors" },
      { type: "table", name: "patients" },
      { type: "table", name: "services" },
      { type: "table", name: "tenants" },
      { type: "trigger", name: "appointments_mark_slot_booked" },
      { type: "trigger", name: "appointments_release_slot_on_cancel" },
      { type: "trigger", name: "appointments_validate_open_slot" },
    ]);

    const foreignKeys = await db.prepare("PRAGMA foreign_keys").first<{ foreign_keys: number }>();
    expect(foreignKeys?.foreign_keys).toBe(1);

    const identityObjects = await db.prepare(
      "SELECT type, name FROM sqlite_master WHERE name IN ('users','tenant_memberships','auth_sessions','audit_events','audit_events_no_update','audit_events_no_delete','idx_memberships_user_status','idx_auth_sessions_membership_expiry','idx_audit_tenant_created') ORDER BY type, name",
    ).all<{ type: string; name: string }>();
    expect(identityObjects.results.map((item) => item.name)).toEqual([
      "idx_audit_tenant_created", "idx_auth_sessions_membership_expiry",
      "idx_memberships_user_status", "audit_events", "auth_sessions",
      "tenant_memberships", "users", "audit_events_no_delete", "audit_events_no_update",
    ]);

    const tenant = await db.prepare("SELECT id, slug, name, timezone, status FROM tenants WHERE id = 'tenant_demo_1'")
      .first<Record<string, unknown>>();
    expect(tenant).toEqual({
      id: "tenant_demo_1",
      slug: "demo-clinic",
      name: "Bishora Demo Clinic",
      timezone: "Asia/Kolkata",
      status: "active",
    });
    expect(await db.prepare("SELECT id, tenant_id, name, specialty FROM doctors WHERE id = 'doctor_demo_1'").first()).toEqual({
      id: "doctor_demo_1",
      tenant_id: "tenant_demo_1",
      name: "Dr. Asha Sharma",
      specialty: "General Physician",
    });
    expect(await db.prepare("SELECT id, tenant_id, name, duration_minutes, fee_minor, currency FROM services WHERE id = 'service_demo_1'").first()).toEqual({
      id: "service_demo_1",
      tenant_id: "tenant_demo_1",
      name: "General Consultation",
      duration_minutes: 20,
      fee_minor: 50000,
      currency: "INR",
    });
    const seedSlots = await db.prepare(
      "SELECT id, doctor_id, service_id, starts_at, ends_at, status FROM appointment_slots WHERE tenant_id = 'tenant_demo_1' AND id LIKE 'slot_demo_%' ORDER BY id",
    ).all();
    expect(seedSlots.results).toEqual([
      { id: "slot_demo_1", doctor_id: "doctor_demo_1", service_id: "service_demo_1", starts_at: "2027-01-04T04:30:00.000Z", ends_at: "2027-01-04T04:50:00.000Z", status: "open" },
      { id: "slot_demo_2", doctor_id: "doctor_demo_1", service_id: "service_demo_1", starts_at: "2027-01-04T05:00:00.000Z", ends_at: "2027-01-04T05:20:00.000Z", status: "open" },
      { id: "slot_demo_3", doctor_id: "doctor_demo_1", service_id: "service_demo_1", starts_at: "2027-01-04T05:30:00.000Z", ends_at: "2027-01-04T05:50:00.000Z", status: "open" },
    ]);
  });

  it("enforces membership tenant/doctor binding and append-only audit storage", async () => {
    await db.prepare(
      "INSERT INTO users (id, identity_provider, identity_subject, email_normalized) VALUES (?, ?, ?, ?)",
    ).bind("user_auth_test", "test-oidc", "subject-auth-test", "test@example.invalid").run();

    await db.prepare(
      "INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status, doctor_id) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind("membership_admin", "tenant_demo_1", "user_auth_test", "clinic_admin", "active", null).run();

    await db.prepare(
      "INSERT INTO users (id, identity_provider, identity_subject) VALUES (?, ?, ?)",
    ).bind("user_doctor_test", "test-oidc", "subject-doctor-test").run();
    await db.prepare(
      "INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status, doctor_id) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind("membership_doctor", "tenant_demo_1", "user_doctor_test", "doctor", "active", "doctor_demo_1").run();

    await db.prepare(
      "INSERT INTO users (id, identity_provider, identity_subject) VALUES (?, ?, ?)",
    ).bind("user_bad_doctor_test", "test-oidc", "subject-bad-doctor-test").run();
    await expect(db.prepare(
      "INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status, doctor_id) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind("membership_bad_doctor", "tenant_demo_1", "user_bad_doctor_test", "doctor", "active", "doctor_demo_2").run())
      .rejects.toThrow();

    await db.prepare(
      "INSERT INTO auth_sessions (id, tenant_id, membership_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)",
    ).bind("session_auth_test", "tenant_demo_1", "membership_admin", "a".repeat(64), "2099-01-01T00:00:00.000Z").run();

    await db.prepare(
      "INSERT INTO audit_events (id, tenant_id, actor_user_id, actor_role, action, entity_type, request_id, outcome, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind("audit_auth_test", "tenant_demo_1", "user_auth_test", "clinic_admin", "membership.created", "membership", "request-auth-test", "success", "{}").run();

    await expect(db.prepare("UPDATE audit_events SET action = 'tampered' WHERE id = 'audit_auth_test'").run())
      .rejects.toThrow(/AUDIT_EVENTS_APPEND_ONLY/);
    await expect(db.prepare("DELETE FROM audit_events WHERE id = 'audit_auth_test'").run())
      .rejects.toThrow(/AUDIT_EVENTS_APPEND_ONLY/);
  });

  it("enforces tenant, active-record and expiry guards at the database layer", async () => {
    await db.prepare("INSERT INTO patients (id, tenant_id, name, phone) VALUES ('patient_guard', 'tenant_demo_1', 'Guard Test', '0000000000')").run();
    const insertSql = "INSERT INTO appointments (id, tenant_id, slot_id, doctor_id, service_id, patient_id, source, idempotency_key) VALUES (?, 'tenant_demo_1', ?, ?, ?, 'patient_guard', 'web', ?)";

    await expect(
      db.prepare(insertSql).bind("appt_cross", "slot_other_future", "doctor_demo_2", "service_demo_2", "key-cross").run(),
    ).rejects.toThrow(/SLOT_UNAVAILABLE/);

    await expect(
      db.prepare(insertSql).bind("appt_expired", "slot_test_expired", "doctor_demo_1", "service_demo_1", "key-expired").run(),
    ).rejects.toThrow(/SLOT_UNAVAILABLE/);

    await expect(
      db.prepare(insertSql).bind("appt_inactive", "slot_inactive_doctor", "doctor_inactive", "service_demo_1", "key-inactive").run(),
    ).rejects.toThrow(/SLOT_UNAVAILABLE/);

    expect(await countRows("appointments")).toBe(0);
  });
});
