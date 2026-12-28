import { describe, expect, it, vi } from "vitest";
import { enforceClinicApiRateLimit } from "../src/security-controls.js";

function databaseWithCount(count: number | Error) {
  const first = vi.fn(async () => {
    if (count instanceof Error) throw count;
    return { request_count: count };
  });
  const bind = vi.fn((..._values: unknown[]) => ({ first }));
  const prepare = vi.fn((_sql: string) => ({ bind }));
  return {
    db: { prepare } as unknown as D1Database,
    prepare,
    bind,
    first,
  };
}

describe("clinic API rate limiting", () => {
  it("does not query D1 for OPTIONS preflight requests", async () => {
    const mock = databaseWithCount(1);
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/api/clinic/profile", { method: "OPTIONS" }),
      mock.db,
    );

    expect(response).toBeNull();
    expect(mock.prepare).not.toHaveBeenCalled();
  });

  it("applies a defensive IP limit to signed provider webhook routes", async () => {
    const mock = databaseWithCount(121);
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.11" },
      }),
      mock.db,
    );

    expect(response?.status).toBe(429);
    expect(response?.headers.get("retry-after")).toBeTruthy();
    expect(mock.prepare).toHaveBeenCalledOnce();
  });

  it("does not apply the clinic limiter to unrelated routes", async () => {
    const mock = databaseWithCount(1);
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/health"),
      mock.db,
    );

    expect(response).toBeNull();
    expect(mock.prepare).not.toHaveBeenCalled();
  });

  it("allows a public booking request within the configured window limit", async () => {
    const mock = databaseWithCount(10);
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/api/public/clinics/demo/appointments", {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      mock.db,
    );

    expect(response).toBeNull();
    expect(mock.prepare).toHaveBeenCalledOnce();
    expect(mock.first).toHaveBeenCalledOnce();
  });

  it("returns 429 and Retry-After after the public booking limit is exceeded", async () => {
    const mock = databaseWithCount(11);
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/api/public/clinics/demo/appointments", {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      mock.db,
    );

    expect(response?.status).toBe(429);
    expect(Number(response?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(response?.headers.get("cache-control")).toBe("no-store");
    await expect(response?.json()).resolves.toMatchObject({
      error: { code: "RATE_LIMITED" },
    });
  });

  it("fails closed with 503 when the D1 limiter is unavailable", async () => {
    const mock = databaseWithCount(new Error("database unavailable"));
    const response = await enforceClinicApiRateLimit(
      new Request("https://api.test/api/clinic/profile", {
        method: "GET",
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      mock.db,
    );

    expect(response?.status).toBe(503);
    expect(response?.headers.get("retry-after")).toBe("60");
    await expect(response?.json()).resolves.toMatchObject({
      error: { code: "SECURITY_CONTROL_UNAVAILABLE" },
    });
  });

  it("does not persist a raw client IP in the D1 binding parameters", async () => {
    const mock = databaseWithCount(1);
    const clientIp = "203.0.113.77";
    await enforceClinicApiRateLimit(
      new Request("https://api.test/api/clinic/profile", {
        method: "GET",
        headers: { "CF-Connecting-IP": clientIp },
      }),
      mock.db,
    );

    const boundValues = mock.bind.mock.calls[0] ?? [];
    expect(boundValues.join(" ")).not.toContain(clientIp);
    expect(String(boundValues[0])).toMatch(/^[a-f0-9]{64}$/);
  });
});
