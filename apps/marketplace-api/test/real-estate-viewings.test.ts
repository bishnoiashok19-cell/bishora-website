import { describe, expect, it } from "vitest";
import { validViewingInterval } from "../src/real-estate-viewings.js";

describe("Real Estate viewing planner validation", () => {
  const now = Date.parse("2027-01-01T00:00:00.000Z");
  it("accepts a future positive viewing interval up to four hours", () => {
    expect(validViewingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T11:00:00.000Z", now)).toBe(true);
    expect(validViewingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T14:00:00.000Z", now)).toBe(true);
  });
  it("rejects malformed, past, zero-length, reversed and overlong intervals", () => {
    expect(validViewingInterval("bad", "2027-01-01T11:00:00.000Z", now)).toBe(false);
    expect(validViewingInterval("2026-12-31T23:00:00.000Z", "2027-01-01T01:00:00.000Z", now)).toBe(false);
    expect(validViewingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T10:00:00.000Z", now)).toBe(false);
    expect(validViewingInterval("2027-01-01T11:00:00.000Z", "2027-01-01T10:00:00.000Z", now)).toBe(false);
    expect(validViewingInterval("2027-01-01T10:00:00.000Z", "2027-01-01T14:01:00.000Z", now)).toBe(false);
  });
});
