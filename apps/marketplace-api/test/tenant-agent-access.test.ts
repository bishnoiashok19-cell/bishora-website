import { describe, expect, it, vi } from "vitest";
import { D1TenantAgentAccessStore } from "../src/tenant-agent-access.js";

function fixture(row: { assignmentStatus: string; tenantEnabled: number } | null) {
  const first = vi.fn(async () => row);
  const bind = vi.fn(() => ({ first }));
  const prepare = vi.fn(() => ({ bind }));
  const db = { prepare } as unknown as D1Database;
  return { store: new D1TenantAgentAccessStore(db), prepare, bind, first };
}

describe("tenant agent runtime enablement", () => {
  it("allows only an active assignment explicitly enabled for the verified tenant", async () => {
    const f = fixture({ assignmentStatus: "active", tenantEnabled: 1 });
    await expect(f.store.isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(true);
    expect(f.bind).toHaveBeenCalledWith("tenant-a", "sales-lead-agent");
  });

  it("fails closed when the agent is disabled", async () => {
    const f = fixture({ assignmentStatus: "active", tenantEnabled: 0 });
    await expect(f.store.isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(false);
  });

  it("fails closed when assignment is pending or configuration is absent", async () => {
    await expect(fixture({ assignmentStatus: "pending_setup", tenantEnabled: 1 }).store.isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(false);
    await expect(fixture(null).store.isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(false);
  });

  it("rejects blank tenant or agent identifiers without querying the database", async () => {
    const f = fixture({ assignmentStatus: "active", tenantEnabled: 1 });
    await expect(f.store.isEnabled("", "sales-lead-agent")).resolves.toBe(false);
    await expect(f.store.isEnabled("tenant-a", " ")).resolves.toBe(false);
    expect(f.prepare).not.toHaveBeenCalled();
  });
});
