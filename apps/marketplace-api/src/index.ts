import { handleCustomerWorkspace } from "./customer-workspace.js";
import { handlePlatformAdmin } from "./platform-admin.js";
import { handleBilling, handleInternalBillingUsage, processBillingLifecycle } from "./billing.js";
import { handleRestaurantOAuthCallback, processRestaurantIntegrations } from "./restaurant-integrations.js";
import { handleShopifyWebhook, processEcommerceNotifications } from "./ecommerce-integrations.js";
import { handleWooCommerceWebhook } from "./woocommerce-integrations.js";
import { processEcommerceWebhookEvents } from "./ecommerce-webhook-worker.js";
import { handlePublicEcommerceChat } from "./public-ecommerce-chat.js";
import { handlePublicLocalBusinessChat } from "./public-local-business-chat.js";
interface Env {
  DB: D1Database;
  APP_ENV: string;
  ALLOWED_ORIGINS?: string;
  DEMO_SESSION_MINUTES?: string;
  DEMO_MESSAGE_LIMIT?: string;
  ADMIN_API_TOKEN?: string;
  FIREBASE_PROJECT_ID?: string;
  BILLING_INTERNAL_TOKEN?: string;
  OPS_INGEST_HMAC_SECRET?: string;
  KNOWLEDGE_BUCKET?: R2Bucket;
  PROVIDER_TOKEN_ENCRYPTION_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  WHATSAPP_TEMPLATE_NAME?: string;
  WHATSAPP_TEMPLATE_LANGUAGE?: string;
  WHATSAPP_GRAPH_API_VERSION?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REDIRECT_URI?: string;
  MICROSOFT_OAUTH_CLIENT_ID?: string;
  MICROSOFT_OAUTH_CLIENT_SECRET?: string;
  MICROSOFT_OAUTH_REDIRECT_URI?: string;
  SHOPIFY_API_VERSION?: string;
  SHOPIFY_WEBHOOK_SECRET?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
}
type JsonRecord = Record<string, unknown>;
const DEMO_AGENTS = new Set(["clinic-ai-agent", "sales-lead-agent", "real-estate-agent", "restaurant-agent", "ecommerce-support-agent"]);
const ENQUIRY_AGENT_SLUGS = new Set([...DEMO_AGENTS, "local-business-agent", "custom-business-agent-builder"]);
const DEMO_INTENTS: Record<string, Record<string, string>> = {
  "clinic-ai-agent": {
    hours: "Sample: Clinic hours would be answered from the clinic-approved knowledge base. This sandbox does not look up a real clinic.",
    appointment: "Sample: I can collect your preferred service and time, then ask the clinic system to check availability. This sandbox does not create an appointment.",
    staff: "Sample: I can prepare a summary for authorised clinic staff. No message is sent from this sandbox.",
  },
  "sales-lead-agent": {
    services: "Sample: I can explain the services listed in the business-approved knowledge base and ask what outcome you are looking for.",
    qualify: "Sample: I would collect your business type, goal, timeline and preferred contact method before preparing a lead summary.",
    handoff: "Sample: I can prepare a concise enquiry summary for the sales team. No message is sent in this sandbox.",
  },
  "real-estate-agent": {
    property: "Sample: I can collect your preferred location, property type and budget. Live availability would require a verified property inventory integration.",
    visit: "Sample: I can collect preferred dates for a site visit. This sandbox does not book or confirm a visit.",
    handoff: "Sample: I can prepare your requirements for a property consultant. No message is sent in this sandbox.",
  },
  "restaurant-agent": {
    menu: "Sample: Menu answers would be based on the restaurant's approved menu and allergen information.",
    table: "Sample: I can collect party size and preferred time. A reservation is not created or confirmed in this sandbox.",
    staff: "Sample: I can prepare a request for restaurant staff. No message is sent in this sandbox.",
  },
  "ecommerce-support-agent": {
    policy: "Sample: I can explain store policies from approved content. This sandbox cannot access customer orders.",
    return: "Sample: I can collect an order-support request. Account verification and a secure store integration are required before order actions.",
    staff: "Sample: I can prepare a support summary. No message is sent in this sandbox.",
  },
};

const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
const fail = (code: string, message: string, status: number) => json({ error: { code, message } }, status);
const isRecord = (value: unknown): value is JsonRecord => typeof value === "object" && value !== null && !Array.isArray(value);
const id = (prefix: string) => prefix + "_" + crypto.randomUUID().replace(/-/g, "");
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
function corsHeaders(request: Request, env: Env): HeadersInit {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean);
  return allowed.includes(origin) ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization,x-bishora-tenant,idempotency-key", "access-control-max-age": "86400", "vary": "Origin" } : {};
}
const MAX_JSON_BODY_BYTES = 12_000;

/**
 * Enforce the request limit while reading the stream. Content-Length is only
 * an early-rejection hint: clients may omit it or provide a misleading value.
 * Reject non-JSON payloads before parsing and never buffer beyond the cap.
 */
async function parseBody(request: Request): Promise<JsonRecord | null> {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && !contentType.endsWith("+json")) return null;

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength.trim()) || Number(declaredLength) > MAX_JSON_BODY_BYTES) return null;
  }
  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return null;
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
async function rateLimit(request: Request, env: Env, scope: string, max: number): Promise<boolean> {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  const subject = await sha256(ip + ":" + day + ":" + scope);
  const result = await env.DB.prepare(
    "INSERT INTO api_rate_limits (scope, subject_hash, window_start, request_count) VALUES (?, ?, ?, 1) ON CONFLICT(scope, subject_hash, window_start) DO UPDATE SET request_count = request_count + 1 RETURNING request_count",
  ).bind(scope, subject, day).first<{ request_count: number }>();
  return (result?.request_count || 0) <= max;
}
async function handleInternalOpsIngest(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/internal/ops/events" || request.method !== "POST") return null;
  const secret = env.OPS_INGEST_HMAC_SECRET;
  if (!secret || secret.length < 32) return fail("INGEST_NOT_CONFIGURED", "Operational event ingestion is not configured.", 503);
  const timestamp = request.headers.get("x-bishora-timestamp") || "";
  const signature = request.headers.get("x-bishora-signature") || "";
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(Date.now()/1000)-Number(timestamp)) > 300 || !/^[a-f0-9]{64}$/.test(signature)) {
    return fail("INGEST_AUTH_FAILED", "Operational event authentication failed.", 401);
  }
  const raw = await request.text();
  if (raw.length > 8192) return fail("PAYLOAD_TOO_LARGE", "Operational event payload is too large.", 413);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp+"."+raw)));
  const supplied = Uint8Array.from(signature.match(/.{2}/g) || [], (v)=>parseInt(v,16));
  if (expected.length !== supplied.length || !expected.every((v,i)=>v===supplied[i])) return fail("INGEST_AUTH_FAILED", "Operational event authentication failed.", 401);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail("INVALID_JSON", "A valid JSON event is required.", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("INVALID_EVENT", "A valid event object is required.", 400);
  const e = body as Record<string,unknown>;
  const id = typeof e.id==="string" && /^[A-Za-z0-9_-]{8,100}$/.test(e.id) ? e.id : "";
  const severity = typeof e.severity==="string" && ["debug","info","warning","error","critical"].includes(e.severity) ? e.severity : "";
  const service = typeof e.service==="string" && ["clinic-api","agent-runtime","marketplace-api","web","worker"].includes(e.service) ? e.service : "";
  const eventCode = typeof e.eventCode==="string" && /^[A-Z0-9_.-]{3,100}$/.test(e.eventCode) ? e.eventCode : "";
  const messageSafe = typeof e.messageSafe==="string" ? e.messageSafe.trim().slice(0,200) : "";
  const correlationId = typeof e.correlationId==="string" && /^[A-Za-z0-9_-]{1,120}$/.test(e.correlationId) ? e.correlationId : null;
  const tenantId = typeof e.tenantId==="string" && /^[A-Za-z0-9_-]{1,100}$/.test(e.tenantId) ? e.tenantId : null;
  const occurredAt = typeof e.occurredAt==="string" && Number.isFinite(Date.parse(e.occurredAt)) ? e.occurredAt : "";
  if (!id || !severity || !service || !eventCode || !messageSafe || !occurredAt || Math.abs(Date.now()-Date.parse(occurredAt))>86400000) {
    return fail("INVALID_EVENT", "Event fields are invalid or outside the accepted time window.", 400);
  }
  await env.DB.prepare("INSERT OR IGNORE INTO platform_operational_events(id,severity,service,event_code,message_safe,correlation_id,tenant_id,occurred_at) VALUES(?,?,?,?,?,?,?,?)")
    .bind(id,severity,service,eventCode,messageSafe,correlationId,tenantId,occurredAt).run();
  return json({accepted:true,duplicateSafe:true});
}
async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const woocommerceWebhook = await handleWooCommerceWebhook(request, env);
  if (woocommerceWebhook) return woocommerceWebhook;
  const shopifyWebhook = await handleShopifyWebhook(request, env);
  if (shopifyWebhook) return shopifyWebhook;
  const oauthCallback = await handleRestaurantOAuthCallback(request, env);
  if (oauthCallback) return oauthCallback;
  const opsIngest = await handleInternalOpsIngest(request, env);
  if (opsIngest) return opsIngest;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, service: "bishora-marketplace-api", environment: env.APP_ENV || "unknown" });
  const publicEcommerceChat = await handlePublicEcommerceChat(request, env);
  if (publicEcommerceChat) return publicEcommerceChat;
  const publicLocalBusinessChat = await handlePublicLocalBusinessChat(request, env);
  if (publicLocalBusinessChat) return publicLocalBusinessChat;
  if (url.pathname === "/api/public/demo/sessions" && request.method === "POST") {
    if (!await rateLimit(request, env, "demo-session", 30)) return fail("RATE_LIMITED", "Too many demo sessions. Try again tomorrow.", 429);
    const body = await parseBody(request);
    const slug = text(body?.agentSlug, 80);
    if (!body || !DEMO_AGENTS.has(slug)) return fail("INVALID_AGENT", "Choose a supported marketplace demo.", 400);
    const minutes = Math.min(Math.max(Number(env.DEMO_SESSION_MINUTES || 30), 5), 60);
    const token = crypto.randomUUID() + crypto.randomUUID();
    const sessionId = id("demo");
    const expiresAt = new Date(Date.now() + minutes * 60_000).toISOString();
    await env.DB.prepare("INSERT INTO demo_sessions (id, agent_slug, session_token_hash, expires_at) VALUES (?, ?, ?, ?)")
      .bind(sessionId, slug, await sha256(token), expiresAt).run();
    return json({ sessionId, token, agentSlug: slug, expiresAt, messageLimit: Math.min(Math.max(Number(env.DEMO_MESSAGE_LIMIT || 10), 1), 20) }, 201);
  }
  if (url.pathname === "/api/public/demo/messages" && request.method === "POST") {
    if (!await rateLimit(request, env, "demo-message", 120)) return fail("RATE_LIMITED", "Demo message limit reached. Try again later.", 429);
    const body = await parseBody(request);
    const sessionId = text(body?.sessionId, 100);
    const token = text(body?.token, 100);
    const intent = text(body?.intent, 40);
    if (!body || !sessionId || !token || !intent) return fail("VALIDATION_ERROR", "Session, token and a sample question are required.", 400);
    const session = await env.DB.prepare("SELECT id, agent_slug AS agentSlug, message_count AS messageCount, expires_at AS expiresAt FROM demo_sessions WHERE id = ? AND session_token_hash = ?")
      .bind(sessionId, await sha256(token)).first<{ id: string; agentSlug: string; messageCount: number; expiresAt: string }>();
    if (!session) return fail("SESSION_NOT_FOUND", "Demo session is invalid. Start a new demo.", 404);
    if (Date.parse(session.expiresAt) <= Date.now()) return fail("SESSION_EXPIRED", "This demo session has expired. Start a new demo.", 410);
    const limit = Math.min(Math.max(Number(env.DEMO_MESSAGE_LIMIT || 10), 1), 20);
    if (session.messageCount >= limit) return fail("DEMO_LIMIT_REACHED", "This demo has reached its message limit.", 429);
    const answer = DEMO_INTENTS[session.agentSlug]?.[intent];
    if (!answer) return fail("INVALID_INTENT", "Choose one of the sample questions shown in the demo.", 400);
    const update = await env.DB.prepare("UPDATE demo_sessions SET message_count = message_count + 1 WHERE id = ? AND message_count < ?")
      .bind(session.id, limit).run();
    if (!update.success || !update.meta.changes) return fail("DEMO_LIMIT_REACHED", "This demo has reached its message limit.", 429);
    return json({ answer, remainingMessages: Math.max(0, limit - session.messageCount - 1), synthetic: true });
  }
  if (url.pathname === "/api/admin/agent-enquiries" && request.method === "GET") {
    if (!await rateLimit(request, env, "admin-enquiries-read", 60)) return fail("RATE_LIMITED", "Too many admin requests. Try again later.", 429);
    const configuredToken = env.ADMIN_API_TOKEN || "";
    const suppliedToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (configuredToken.length < 32 || !suppliedToken || (await sha256(configuredToken)) !== (await sha256(suppliedToken))) {
      return fail("UNAUTHORIZED", "Valid admin credentials are required.", 401);
    }
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 25), 1), 100);
    const status = text(url.searchParams.get("status"), 20);
    const validStatus = ["new", "reviewing", "quoted", "closed"];
    if (status && !validStatus.includes(status)) return fail("INVALID_STATUS", "Choose a valid enquiry status.", 400);
    const query = status
      ? await env.DB.prepare("SELECT id, name, business_name AS businessName, email, phone, agent_slug AS agentSlug, budget_band AS budgetBand, requirements, consent_at AS consentAt, status, created_at AS createdAt FROM agent_enquiries WHERE status = ? ORDER BY created_at DESC LIMIT ?").bind(status, limit).all()
      : await env.DB.prepare("SELECT id, name, business_name AS businessName, email, phone, agent_slug AS agentSlug, budget_band AS budgetBand, requirements, consent_at AS consentAt, status, created_at AS createdAt FROM agent_enquiries ORDER BY created_at DESC LIMIT ?").bind(limit).all();
    return json({ enquiries: query.results });
  }
  if (url.pathname === "/api/admin/agent-enquiries" && request.method === "PATCH") {
    if (!await rateLimit(request, env, "admin-enquiries-write", 30)) return fail("RATE_LIMITED", "Too many admin requests. Try again later.", 429);
    const configuredToken = env.ADMIN_API_TOKEN || "";
    const suppliedToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (configuredToken.length < 32 || !suppliedToken || (await sha256(configuredToken)) !== (await sha256(suppliedToken))) {
      return fail("UNAUTHORIZED", "Valid admin credentials are required.", 401);
    }
    const body = await parseBody(request);
    const enquiryId = text(body?.enquiryId, 100);
    const status = text(body?.status, 20);
    if (!enquiryId || !["reviewing", "quoted", "closed"].includes(status)) return fail("VALIDATION_ERROR", "Enquiry ID and a valid next status are required.", 400);
    const result = await env.DB.prepare("UPDATE agent_enquiries SET status = ? WHERE id = ?").bind(status, enquiryId).run();
    if (!result.success || !result.meta.changes) return fail("ENQUIRY_NOT_FOUND", "Enquiry was not found.", 404);
    return json({ updated: true, enquiryId, status });
  }
  if (url.pathname === "/api/public/agent-enquiries" && request.method === "POST") {
    if (!await rateLimit(request, env, "agent-enquiry", 8)) return fail("RATE_LIMITED", "Too many enquiries. Please try again tomorrow.", 429);
    const body = await parseBody(request);
    if (!body) return fail("INVALID_BODY", "A valid JSON object is required.", 400);
    if (text(body.website, 200)) return json({ accepted: true }, 202);
    const name = text(body.name, 100);
    const businessName = text(body.businessName, 140);
    const email = text(body.email, 180).toLowerCase();
    const phone = text(body.phone, 30);
    const agentSlug = text(body.agentSlug, 80);
    const budgetBand = text(body.budgetBand, 40);
    const requirements = text(body.requirements, 3000);
    const consent = body.consent === true;
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || requirements.length < 20 || !consent) {
      return fail("VALIDATION_ERROR", "Name, valid email, at least 20 characters of requirements and consent are required.", 400);
    }
    if (phone && !/^\+?[0-9 ()-]{7,20}$/.test(phone)) return fail("INVALID_PHONE", "Enter a valid contact number or leave it blank.", 400);
    if (!["under-10k", "10k-25k", "25k-50k", "50k-1l", "1l-plus", "discuss"].includes(budgetBand)) return fail("INVALID_BUDGET", "Choose a valid budget range.", 400);
    if (agentSlug && !ENQUIRY_AGENT_SLUGS.has(agentSlug)) return fail("INVALID_AGENT", "Choose a valid agent category.", 400);
    const enquiryId = id("enq");
    await env.DB.prepare("INSERT INTO agent_enquiries (id, name, business_name, email, phone, agent_slug, budget_band, requirements, consent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(enquiryId, name, businessName || null, email, phone || null, agentSlug || null, budgetBand, requirements, new Date().toISOString()).run();
    return json({ accepted: true, enquiryId, message: "Your enquiry has been received. The BISHORA team can review it through its secured operations workflow." }, 201);
  }
  const internalUsageResponse = await handleInternalBillingUsage(request, env);
  if (internalUsageResponse) return internalUsageResponse;
  const billingResponse = await handleBilling(request, env);
  if (billingResponse) return billingResponse;
  const platformAdminResponse = await handlePlatformAdmin(request, env);
  if (platformAdminResponse) return platformAdminResponse;
  const customerResponse = await handleCustomerWorkspace(request, env);
  if (customerResponse) return customerResponse;
  return fail("NOT_FOUND", "Route not found.", 404);
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      response = await handle(request, env);
    } catch {
      // Never return or log raw database/provider exceptions. They may include
      // tenant data, SQL fragments or secret-bearing request details.
      response = fail("INTERNAL_ERROR", "The service is temporarily unavailable. Please try again.", 500);
    }
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
    headers.set("x-content-type-options", "nosniff");
    headers.set("x-frame-options", "DENY");
    headers.set("referrer-policy", "no-referrer");
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
    if (new URL(request.url).protocol === "https:") {
      headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    // Safe housekeeping only: never attempts a charge or payment-provider call.
    await processBillingLifecycle(env);
    // Deliver tenant-scoped restaurant notifications and calendar sync jobs through provider adapters.
    await processRestaurantIntegrations(env, 20);
    await processEcommerceWebhookEvents(env, 25);
    await processEcommerceNotifications(env, 20);
    await env.DB.prepare("DELETE FROM customer_provider_oauth_states WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day') OR consumed_at IS NOT NULL").run();
    // Keep operational telemetry bounded; do not retain free-form request or customer content.
    await env.DB.prepare("DELETE FROM platform_operational_events WHERE occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days')").run();
  },
};
