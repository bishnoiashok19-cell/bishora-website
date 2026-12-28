import { describe, expect, it } from "vitest";
import { nextBillingPeriod } from "../src/billing.js";

describe("nextBillingPeriod", () => {
  it("clamps a monthly period starting on the 31st to February's final day", () => {
    expect(nextBillingPeriod(new Date("2027-01-31T10:00:00.000Z"), "monthly"))
      .toBe("2027-02-28T10:00:00.000Z");
  });

  it("preserves the original day when the next month supports it", () => {
    expect(nextBillingPeriod(new Date("2027-01-30T10:00:00.000Z"), "monthly"))
      .toBe("2027-02-28T10:00:00.000Z");
    expect(nextBillingPeriod(new Date("2027-03-30T10:00:00.000Z"), "monthly"))
      .toBe("2027-04-30T10:00:00.000Z");
  });

  it("handles leap years for yearly billing", () => {
    expect(nextBillingPeriod(new Date("2024-02-29T08:30:00.000Z"), "yearly"))
      .toBe("2025-02-28T08:30:00.000Z");
  });

  it("keeps UTC time stable across year boundaries", () => {
    expect(nextBillingPeriod(new Date("2026-12-31T23:59:59.000Z"), "monthly"))
      .toBe("2027-01-31T23:59:59.000Z");
  });
});
