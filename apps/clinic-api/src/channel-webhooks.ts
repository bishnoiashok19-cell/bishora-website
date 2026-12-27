/**
 * Provider webhook signature verification helpers.
 * Call with the exact raw request body before parsing JSON or touching D1.
 */
const encoder = new TextEncoder();
function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}
export async function verifyHmacWebhook(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined,
  timestampHeader?: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!secret || !signatureHeader || rawBody.length > 256_000) return false;
  if (timestampHeader !== undefined) {
    if (!timestampHeader || !/^\d{10}$/.test(timestampHeader)) return false;
    const timestamp = Number(timestampHeader);
    if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > 300) return false;
  }
  const supplied = signatureHeader.replace(/^sha256=/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody)));
  return constantTimeEqual(expected, supplied);
}

/** Hash webhook IDs before logging so provider identifiers are not exposed. */
export async function hashProviderEventId(eventId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(eventId));
  return toHex(digest);
}

export type DeliveryWebhookStatus = "delivered" | "read" | "failed" | "undeliverable";
export function normalizeDeliveryStatus(value: unknown): DeliveryWebhookStatus | null {
  if (value === "delivered" || value === "read" || value === "failed" || value === "undeliverable") return value;
  return null;
}
