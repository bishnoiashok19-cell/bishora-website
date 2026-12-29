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
