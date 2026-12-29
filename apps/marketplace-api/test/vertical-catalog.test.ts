import { describe, expect, it, vi } from "vitest";
import { createD1TenantCatalogReadAdapters } from "../src/vertical-catalog.js";

function database(rows: Array<{id:string;recordType:string;recordJson:string;updatedAt:string}>) {
  const bind = vi.fn(() => ({ all: vi.fn(async () => ({ results: rows })) }));
  const prepare = vi.fn(() => ({ bind }));
  return { db: { prepare } as unknown as D1Database, prepare, bind };
}

describe("Phase 11 tenant vertical catalog adapters", () => {
  it("registers read-only adapters for property, restaurant, ecommerce and local services", () => {
    const adapters = createD1TenantCatalogReadAdapters(database([]).db);
    expect(Object.keys(adapters).sort()).toEqual(["ecommerce","local_services","real_estate","restaurant"]);
  });

  it("scopes catalog reads to the verified tenant and returns safe matching records", async () => {
    const fixture = database([{
      id: "property-1",
      recordType: "property",
      recordJson: JSON.stringify({
        name: "Lake View Apartment",
        location: "Jaipur",
        priceLabel: "Published asking range",
        secret: "must-not-be-returned",
      }),
      updatedAt: "2026-12-29T05:00:00.000Z",
    }]);
    const adapter = createD1TenantCatalogReadAdapters(fixture.db).real_estate!;
    const result = await adapter.lookup({
      tenantId: "tenant-a",
      actorId: "user-a",
      correlationId: "corr-a",
      conversationId: "conversation-a",
    }, "Lake View");

    expect(fixture.bind).toHaveBeenCalledWith("tenant-a", "real_estate", "property", "business_policy");
    expect(result?.summary).toContain("Lake View Apartment");
    expect(result?.summary).toContain("Jaipur");
    expect(result?.summary).not.toContain("must-not-be-returned");
    expect(result?.sources).toEqual(["tenant-catalog:property-1"]);
  });

  it("returns no match for empty or malformed catalog data", async () => {
    const fixture = database([
      { id: "bad", recordType: "product", recordJson: "{", updatedAt: "2026-12-29T05:00:00.000Z" },
      { id: "empty", recordType: "product", recordJson: JSON.stringify({ secret: "hidden" }), updatedAt: "2026-12-29T05:00:00.000Z" },
    ]);
    const adapter = createD1TenantCatalogReadAdapters(fixture.db).ecommerce!;
    const result = await adapter.lookup({
      tenantId: "tenant-a",
      actorId: "user-a",
      correlationId: "corr-a",
      conversationId: "conversation-a",
    }, "product");
    expect(result).toBeNull();
  });
});
