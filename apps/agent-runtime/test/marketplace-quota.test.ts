import { describe, expect, it, vi } from "vitest";
import { MarketplaceMessageQuotaClient, type MarketplaceServiceBinding } from "../src/marketplace-quota.js";

function mockService(response: (request: Request) => Response | Promise<Response>) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    return response(request);
  });
  return { service: { fetch } as unknown as MarketplaceServiceBinding, fetch };
}

describe("MarketplaceMessageQuotaClient", () => {
  it("reserves a message using the private service binding and validates the response", async () => {
    const { service, fetch } = mockService(async (request) => {
      expect(new URL(request.url).pathname).toBe("/api/internal/billing/usage/reserve");
      expect(request.headers.get("authorization")).toBe("Bearer " + "s".repeat(40));
      expect(await request.json()).toEqual({ tenantId: "tenant-1", agentId: "agent-1", requestId: "quota-1" });
      return Response.json({ reserved: true, reservationId: "res-1", periodStart: "2026-12-01T00:00:00.000Z", monthlyLimit: 100 }, { status: 201 });
    });
    const client = new MarketplaceMessageQuotaClient(service, "s".repeat(40));
    await expect(client.reserve({ tenantId: "tenant-1", agentId: "agent-1", requestId: "quota-1" })).resolves.toEqual({
      reservationId: "res-1", periodStart: "2026-12-01T00:00:00.000Z", monthlyLimit: 100,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("fails closed when Marketplace denies the monthly quota", async () => {
    const { service } = mockService(() => Response.json({ error: { code: "MONTHLY_MESSAGE_QUOTA_REACHED" } }, { status: 429 }));
    const client = new MarketplaceMessageQuotaClient(service, "s".repeat(40));
    await expect(client.reserve({ tenantId: "tenant-1", agentId: "agent-1", requestId: "quota-2" }))
      .rejects.toThrow("MONTHLY_MESSAGE_QUOTA_REACHED");
  });

  it("settles successful and failed model turns with the requested outcome", async () => {
    const outcomes: string[] = [];
    const { service } = mockService(async (request) => {
      expect(new URL(request.url).pathname).toBe("/api/internal/billing/usage/settle");
      const body = await request.json() as { reservationId: string; outcome: string };
      expect(body.reservationId).toBe("res-1");
      outcomes.push(body.outcome);
      return Response.json({ settled: true });
    });
    const client = new MarketplaceMessageQuotaClient(service, "s".repeat(40));
    await client.settle({ reservationId: "res-1", outcome: "commit" });
    await client.settle({ reservationId: "res-1", outcome: "release" });
    expect(outcomes).toEqual(["commit", "release"]);
  });

  it("rejects a missing or weak internal secret", () => {
    const { service } = mockService(() => Response.json({}));
    expect(() => new MarketplaceMessageQuotaClient(service, "short")).toThrow("valid internal billing token");
  });

  it("surfaces settlement failures for operator reconciliation", async () => {
    const { service } = mockService(() => Response.json({ error: { code: "RESERVATION_NOT_FOUND" } }, { status: 404 }));
    const client = new MarketplaceMessageQuotaClient(service, "s".repeat(40));
    await expect(client.settle({ reservationId: "missing", outcome: "commit" })).rejects.toThrow("RESERVATION_NOT_FOUND");
  });
});
