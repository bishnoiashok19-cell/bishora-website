const WINDOW_SECONDS = 60;

type RatePolicy = { limit: number; bucket: string };

function policyFor(request: Request): RatePolicy | null {
  const { pathname } = new URL(request.url);
  const method = request.method.toUpperCase();

  // Public chat has its own session/IP limiter. Provider webhooks are signed
  // and replay-protected, but still receive an edge-IP ceiling as defence in depth.
  if (pathname.startsWith("/api/public/chat/")) return null;
  if (pathname.startsWith("/api/webhooks/")) {
    return { limit: 120, bucket: "provider-webhook" };
  }

  if (/^\/api\/public\/clinics\/[a-z0-9-]+\/appointments$/.test(pathname) && method === "POST") {
    return { limit: 10, bucket: "public-booking-write" };
  }
  if (pathname === "/api/clinic/onboarding" && method === "POST") {
    return { limit: 5, bucket: "clinic-onboarding" };
  }
  if (pathname.startsWith("/api/clinic/")) {
    return { limit: 90, bucket: "clinic-authenticated" };
  }
  if (/^\/api\/public\/clinics\//.test(pathname)) {
    return { limit: 90, bucket: "public-clinic-read" };
  }
  return null;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * D1-backed fixed-window limiter. The counter increment is one atomic SQL
 * statement; only a hash of the Cloudflare-provided client IP is persisted.
 * A missing/unavailable limiter table fails closed instead of silently
 * disabling a security control.
 */
export async function enforceClinicApiRateLimit(
  request: Request,
  db: D1Database,
  skipForTests = false,
): Promise<Response | null> {
  // Only the server-controlled APP_ENV flag may bypass this control in tests.
  if (skipForTests || request.method.toUpperCase() === "OPTIONS") return null;
  const policy = policyFor(request);
  if (!policy) return null;

  const now = Math.floor(Date.now() / 1000);
  const windowStartedAt = now - (now % WINDOW_SECONDS);
  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  try {
    const rateKey = await sha256(`${policy.bucket}: ${clientIp}`);
    const row = await db.prepare(`
      INSERT INTO clinic_api_rate_limits (rate_key, window_started_at, request_count)
      VALUES (?, ?, 1)
      ON CONFLICT(rate_key) DO UPDATE SET
        request_count = CASE
          WHEN clinic_api_rate_limits.window_started_at = excluded.window_started_at
            THEN clinic_api_rate_limits.request_count + 1
          ELSE 1
        END,
        window_started_at = excluded.window_started_at
      RETURNING request_count
    `).bind(rateKey, windowStartedAt).first<{ request_count: number }>();

    if (!row) throw new Error("Rate limit counter did not return a row.");
    if (row.request_count <= policy.limit) return null;

    const retryAfter = Math.max(1, windowStartedAt + WINDOW_SECONDS - now);
    return new Response(JSON.stringify({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please wait before trying again.",
      },
    }), {
      status: 429,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "retry-after": String(retryAfter),
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response(JSON.stringify({
      error: {
        code: "SECURITY_CONTROL_UNAVAILABLE",
        message: "The request cannot be processed safely right now. Please try again later.",
      },
    }), {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "retry-after": "60",
        "x-content-type-options": "nosniff",
      },
    });
  }
}
