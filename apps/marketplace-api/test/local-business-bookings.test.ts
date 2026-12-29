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
