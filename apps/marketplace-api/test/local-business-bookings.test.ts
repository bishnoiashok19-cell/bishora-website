import { describe, expect, it } from "vitest";
import { validLocalBookingInterval } from "../src/local-business-bookings.js";

describe("Local Business booking interval validation", () => {
  const now = Date.parse("2027-01-01T00:00:00.000Z");

  it("accepts future positive intervals up to eight hours", () => {
    expect(validLocalBookingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T11:00:00.000Z", now)).toBe(true);
    expect(validLocalBookingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T18:00:00.000Z", now)).toBe(true);
  });

  it("rejects malformed, past, zero-length, reversed and overlong intervals", () => {
    expect(validLocalBookingInterval("bad", "2027-01-01T11:00:00.000Z", now)).toBe(false);
    expect(validLocalBookingInterval("2026-12-31T23:00:00.000Z", "2027-01-01T01:00:00.000Z", now)).toBe(false);
    expect(validLocalBookingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T10:00:00.000Z", now)).toBe(false);
    expect(validLocalBookingInterval("2027-01-01T11:00:00.000Z", "2027-01-01T10:00:00.000Z", now)).toBe(false);
    expect(validLocalBookingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T18:01:00.000Z", now)).toBe(false);
  });
});


import { handleLocalBusinessBookingRoutes } from "../src/local-business-bookings.js";

describe("Local Business booking route permissions", () => {
  const db = {} as D1Database;
  const request = (path: string, method: string, body?: unknown) =>
    new Request("https://example.test" + path, {
      method,
      ...(body === undefined ? {} : {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });

  it("denies calendar reads without the tenant read permission", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots", "GET"),
      db,
      { tenantId: "tenant-a", userId: "user-a", role: "staff" },
      false,
      false,
    );
    expect(response?.status).toBe(403);
  });

  it("denies staff members from creating booking slots", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots", "POST", {
        serviceName: "Consultation",
        startsAt: "2027-01-02T10:00:00.000Z",
        endsAt: "2027-01-02T11:00:00.000Z",
      }),
      db,
      { tenantId: "tenant-a", userId: "staff-a", role: "staff" },
      true,
      true,
    );
    expect(response?.status).toBe(403);
  });

  it("denies staff members from approving or cancelling bookings", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/bookings/booking-a", "PATCH", {
        status: "confirmed",
      }),
      db,
      { tenantId: "tenant-a", userId: "staff-a", role: "staff" },
      true,
      true,
    );
    expect(response?.status).toBe(403);
  });

  it("rejects malformed calendar ranges before querying the database", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      new Request("https://example.test/api/customer/local-business/booking-slots?from=not-a-date", {
        method: "GET",
      }),
      db,
      { tenantId: "tenant-a", userId: "manager-a", role: "manager" },
      true,
      true,
    );
    expect(response?.status).toBe(400);
  });


  it("rejects ambiguous status and reschedule requests before querying the database", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/bookings/booking-a", "PATCH", {
        status: "confirmed",
        slotId: "slot-b",
      }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );
    expect(response?.status).toBe(400);
    await expect(response?.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("rejects unsupported booking state changes before querying the database", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/bookings/booking-a", "PATCH", {
        status: "deleted",
      }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );
    expect(response?.status).toBe(400);
  });
});


describe("Local Business staff reschedule workflow", () => {
  function rescheduleDb(currentStatus: "requested" | "confirmed") {
    const batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
    const db = {
      prepare(sql: string) {
        let values: unknown[] = [];
        const statement: any = {
          sql,
          bind(...args: unknown[]) { values = args; return statement; },
          values: () => values,
          async first() {
            if (sql.includes("SELECT id,slot_id AS slotId,status FROM customer_local_service_bookings")) {
              return { id: "booking-a", slotId: "slot-a", status: currentStatus };
            }
            if (sql.includes("SELECT id,capacity,status,starts_at AS startsAt FROM customer_local_service_booking_slots")) {
              return { id: "slot-b", capacity: 2, status: "open", startsAt: "2099-01-02T10:00:00.000Z" };
            }
            if (sql.includes("SELECT contact_email AS email,contact_phone AS phone FROM customer_tenants")) {
              return { email: "staff@example.test", phone: null };
            }
            if (sql.includes("SELECT contact FROM customer_local_service_bookings")) {
              return { contact: "customer@example.test" };
            }
            return null;
          },
          async run() { return { meta: { changes: 1 } }; },
          async all() { return { results: [] }; },
        };
        return statement;
      },
      async batch(statements: any[]) {
        batches.push(statements.map((statement) => ({ sql: statement.sql, values: statement.values() })));
        return [];
      },
    } as unknown as D1Database;
    return { db, batches };
  }

  it("moves a confirmed booking and queues both calendar sync and reschedule notifications", async () => {
    const { db, batches } = rescheduleDb("confirmed");
    const response = await handleLocalBusinessBookingRoutes(
      new Request("https://example.test/api/customer/local-business/bookings/booking-a", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slotId: "slot-b" }),
      }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );

    expect(response?.status).toBe(200);
    await expect(response?.json()).resolves.toMatchObject({
      updated: true,
      rescheduled: true,
      bookingId: "booking-a",
      slotId: "slot-b",
      status: "confirmed",
    });
    const writes = batches.flat();
    expect(writes.some((write) => write.sql.includes("customer_local_business_calendar_sync_jobs"))).toBe(true);
    expect(writes.some((write) => write.sql.includes("customer_local_business_notification_outbox"))).toBe(true);
    expect(writes.some((write) => write.values.includes("local_business.booking.rescheduled"))).toBe(true);
  });

  it("does not create an external calendar sync job for a still-pending request", async () => {
    const { db, batches } = rescheduleDb("requested");
    const response = await handleLocalBusinessBookingRoutes(
      new Request("https://example.test/api/customer/local-business/bookings/booking-a", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slotId: "slot-b" }),
      }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );

    expect(response?.status).toBe(200);
    const writes = batches.flat();
    expect(writes.some((write) => write.sql.includes("customer_local_business_calendar_sync_jobs"))).toBe(false);
    expect(writes.some((write) => write.sql.includes("customer_local_business_notification_outbox"))).toBe(true);
  });
});


describe("Local Business staff assignment workflow", () => {
  const request = (path: string, method: string, body?: unknown) =>
    new Request("https://example.test" + path, {
      method,
      ...(body === undefined ? {} : {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });

  it("denies non-managers from viewing staff availability", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/staff", "GET"),
      {} as D1Database,
      { tenantId: "tenant-a", userId: "staff-a", role: "staff" },
      true,
      true,
    );
    expect(response?.status).toBe(403);
  });

  it("rejects invalid assignment payloads before database access", async () => {
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots/slot-a/assignment", "PATCH", {
        staffId: "staff-a",
        extra: true,
      }),
      {} as D1Database,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );
    expect(response?.status).toBe(400);
  });

  function assignmentDb(options: { staffExists?: boolean; overlap?: boolean; assignedStaffId?: string | null } = {}) {
    const writes: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        let values: unknown[] = [];
        const statement: any = {
          sql,
          bind(...args: unknown[]) { values = args; return statement; },
          async first() {
            if (sql.includes("SELECT id,starts_at AS startsAt,ends_at AS endsAt,status,assigned_staff_id")) {
              return { id: "slot-a", startsAt: "2099-01-02T10:00:00.000Z", endsAt: "2099-01-02T11:00:00.000Z", status: "open", assignedStaffId: options.assignedStaffId ?? null };
            }
            if (sql.includes("SELECT id FROM customer_memberships")) return options.staffExists === false ? null : { id: "staff-a" };
            if (sql.includes("SELECT id FROM customer_local_service_booking_slots")) return options.overlap ? { id: "slot-other" } : null;
            return null;
          },
          async run() { writes.push({ sql, values }); return { meta: { changes: 1 } }; },
          async all() { return { results: [] }; },
        };
        return statement;
      },
    } as unknown as D1Database;
    return { db, writes };
  }

  it("assigns an active staff member and records an audit event", async () => {
    const { db, writes } = assignmentDb();
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots/slot-a/assignment", "PATCH", { staffId: "staff-a" }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );
    expect(response?.status).toBe(200);
    await expect(response?.json()).resolves.toMatchObject({
      updated: true,
      slotId: "slot-a",
      staffId: "staff-a",
      assigned: true,
    });
    expect(writes.some((write) => write.sql.includes("UPDATE customer_local_service_booking_slots"))).toBe(true);
    expect(writes.some((write) => write.sql.includes("customer_audit_events") && write.values.includes("local_business.staff.assigned"))).toBe(true);
  });

  it("rejects an unavailable staff member when an overlapping slot exists", async () => {
    const { db, writes } = assignmentDb({ overlap: true });
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots/slot-a/assignment", "PATCH", { staffId: "staff-a" }),
      db,
      { tenantId: "tenant-a", userId: "owner-a", role: "business_owner" },
      true,
      true,
    );
    expect(response?.status).toBe(409);
    await expect(response?.json()).resolves.toMatchObject({
      error: { code: "STAFF_UNAVAILABLE" },
    });
    expect(writes).toHaveLength(0);
  });

  it("allows managers to unassign a slot", async () => {
    const { db, writes } = assignmentDb({ assignedStaffId: "staff-a" });
    const response = await handleLocalBusinessBookingRoutes(
      request("/api/customer/local-business/booking-slots/slot-a/assignment", "PATCH", { staffId: null }),
      db,
      { tenantId: "tenant-a", userId: "manager-a", role: "manager" },
      true,
      true,
    );
    expect(response?.status).toBe(200);
    expect(writes.some((write) => write.sql.includes("UPDATE customer_local_service_booking_slots"))).toBe(true);
  });
});
