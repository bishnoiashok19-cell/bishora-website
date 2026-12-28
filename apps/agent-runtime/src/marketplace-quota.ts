export interface MessageQuotaReservation {
  readonly reservationId: string;
  readonly periodStart: string;
  readonly monthlyLimit: number;
}
export interface MessageQuotaPort {
  reserve(input: { tenantId: string; agentId: string; requestId: string }): Promise<MessageQuotaReservation>;
  settle(input: { reservationId: string; outcome: "commit" | "release" }): Promise<void>;
}

/** Cloudflare service-binding adapter for the Marketplace's private billing API. */
export interface MarketplaceServiceBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}
export class MarketplaceMessageQuotaClient implements MessageQuotaPort {
  constructor(
    private readonly service: MarketplaceServiceBinding,
    private readonly internalToken: string,
  ) {
    if (internalToken.trim().length < 32) throw new Error("A valid internal billing token is required.");
  }

  async reserve(input: { tenantId: string; agentId: string; requestId: string }): Promise<MessageQuotaReservation> {
    const response = await this.post("/api/internal/billing/usage/reserve", {
      tenantId: input.tenantId, agentId: input.agentId, requestId: input.requestId,
    });
    const data = await response.json() as Record<string, unknown>;
    if (!response.ok) {
      const error = data.error as Record<string, unknown> | undefined;
      throw new Error(typeof error?.code === "string" ? error.code : "MESSAGE_QUOTA_RESERVATION_FAILED");
    }
    if (data.reserved !== true || typeof data.reservationId !== "string" ||
        typeof data.periodStart !== "string" || typeof data.monthlyLimit !== "number") {
      throw new Error("MESSAGE_QUOTA_RESPONSE_INVALID");
    }
    return { reservationId: data.reservationId, periodStart: data.periodStart, monthlyLimit: data.monthlyLimit };
  }

  async settle(input: { reservationId: string; outcome: "commit" | "release" }): Promise<void> {
    const response = await this.post("/api/internal/billing/usage/settle", input);
    if (!response.ok) {
      const data = await response.json().catch(() => ({})) as Record<string, unknown>;
      const error = data.error as Record<string, unknown> | undefined;
      throw new Error(typeof error?.code === "string" ? error.code : "MESSAGE_QUOTA_SETTLEMENT_FAILED");
    }
  }

  private async post(path: string, body: Record<string, string>): Promise<Response> {
    return this.service.fetch(new Request(`https://marketplace.internal${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.internalToken}` },
      body: JSON.stringify(body),
    }));
  }
}
