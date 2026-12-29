import { describe, expect, it } from "vitest";
import { isSlotLookupInput, localMidnightToUtc } from "../src/ai-chat.js";

describe("Clinic AI appointment availability lookup", () => {
  it("converts a clinic-local date to UTC midnight using the tenant timezone", () => {
    expect(localMidnightToUtc("2026-12-29", "Asia/Kolkata")?.toISOString())
      .toBe("2026-12-28T18:30:00.000Z");
  });

  it("rejects malformed and impossible calendar dates", () => {
    expect(localMidnightToUtc("29-12-2026", "Asia/Kolkata")).toBeNull();
    expect(localMidnightToUtc("2026-02-30", "Asia/Kolkata")).toBeNull();
  });

  it("accepts only a bounded date and optional service/doctor filters", () => {
    expect(isSlotLookupInput({ date: "2026-12-29", serviceName: "Consultation", doctorName: "Dr A" })).toBe(true);
    expect(isSlotLookupInput({ date: "2026-12-29" })).toBe(true);
    expect(isSlotLookupInput({ date: "2026-12-29", patientName: "Someone" })).toBe(false);
    expect(isSlotLookupInput({ date: "2026-12-29", apiKey: "secret" })).toBe(false);
    expect(isSlotLookupInput({ date: "not-a-date" })).toBe(false);
  });

  it("rejects oversized filters and non-string filter values", () => {
    expect(isSlotLookupInput({ date: "2026-12-29", serviceName: "x".repeat(101) })).toBe(false);
    expect(isSlotLookupInput({ date: "2026-12-29", doctorName: 42 })).toBe(false);
  });
});
