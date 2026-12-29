import { describe, expect, it, vi } from "vitest";
import { D1TenantAgentAccessStore } from "../src/agent-runtime-store.js";

function database(row: { enabled: number } | null) {
  const first = vi.fn(async () => row);
  const bind = vi.fn(() => ({ first }));
  const prepare = vi.fn(() => ({ bind }));
  return {
    db: { prepare } as unknown as D1Database,
    prepare,
    bind,
    first,
  };
}

describe("D1TenantAgentAccessStore", () => {
  it("returns true only for an explicitly enabled tenant-agent row", async () => {
    const f = database({ enabled: 1 });
    const store = new D1TenantAgentAccessStore(f.db);
    await expect(store.isEnabled("tenant-a", "clinic-ai-agent")).resolves.toBe(true);
    expect(f.prepare).toHaveBeenCalledWith(
      "SELECT enabled FROM agent_tenant_agent_access WHERE tenant_id=? AND agent_id=? LIMIT 1",
    );
    expect(f.bind).toHaveBeenCalledWith("tenant-a", "clinic-ai-agent");
  });

  it("fails closed when the tenant-agent row is missing or disabled", async () => {
    const missing = database(null);
    const disabled = database({ enabled: 0 });
    await expect(new D1TenantAgentAccessStore(missing.db).isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(false);
    await expect(new D1TenantAgentAccessStore(disabled.db).isEnabled("tenant-a", "sales-lead-agent")).resolves.toBe(false);
  });

  it("rejects empty scope without querying D1", async () => {
    const f = database({ enabled: 1 });
    const store = new D1TenantAgentAccessStore(f.db);
    await expect(store.isEnabled("", "clinic-ai-agent")).resolves.toBe(false);
    await expect(store.isEnabled("tenant-a", " ")).resolves.toBe(false);
    expect(f.prepare).not.toHaveBeenCalled();
  });
});
