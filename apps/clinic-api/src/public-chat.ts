import { generateClinicChatReply } from "./ai-chat";
type ChatEnv = { DB: D1Database; OPENAI_API_KEY?: string; OPENAI_MODEL?: string };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const fail = (code: string, message: string, status: number) => json({ error: { code, message } }, status);
const makeId = () => "chat_" + crypto.randomUUID().replace(/-/g, "");
const hex = (bytes: Uint8Array) => [...bytes].map((v) => v.toString(16).padStart(2, "0")).join("");
async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
async function randomToken(): Promise<string> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}
async function rateLimit(db: D1Database, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const start = now - (now % windowSeconds);
  await db.prepare(`
    INSERT INTO clinic_chat_rate_limits(rate_key,window_started_at,request_count)
    VALUES(?,?,1)
    ON CONFLICT(rate_key) DO UPDATE SET
      request_count=CASE WHEN window_started_at=excluded.window_started_at THEN request_count+1 ELSE 1 END,
      window_started_at=excluded.window_started_at
  `).bind(key, start).run();
  const row = await db.prepare("SELECT request_count FROM clinic_chat_rate_limits WHERE rate_key=?").bind(key).first<{request_count:number}>();
  return (row?.request_count ?? limit + 1) <= limit;
}
const MAX_CHAT_BODY_BYTES = 8 * 1024;

async function readChatBody(request: Request): Promise<{ message: string } | null> {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && !contentType.endsWith("+json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared.trim()) || Number(declared) > MAX_CHAT_BODY_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CHAT_BODY_BYTES) {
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
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (Object.keys(record).some((key) => key !== "message") || typeof record.message !== "string") return null;
    return { message: record.message };
  } catch {
    return null;
  }
}

export async function handlePublicChat(request: Request, env: ChatEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const sessionMatch = path.match(/^\/api\/public\/chat\/([a-z0-9-]+)\/session$/);
  const messageMatch = path.match(/^\/api\/public\/chat\/sessions\/([A-Za-z0-9_-]{1,100})\/messages$/);
  if (!sessionMatch && !messageMatch) return null;

  if (sessionMatch && request.method === "POST") {
    const slug = sessionMatch[1];
    const origin = request.headers.get("Origin") || "";
    const allowedOrigins = new Set(["https://bishora.com", "https://www.bishora.com", "http://localhost:5173"]);
    if (!allowedOrigins.has(origin)) {
      return fail("ORIGIN_NOT_ALLOWED", "This website origin is not allowed to start clinic chat.", 403);
    }
    const clinic = await env.DB.prepare(
      "SELECT id,name FROM tenants WHERE slug=? AND status='active' LIMIT 1",
    ).bind(slug).first<{id:string;name:string}>();
    if (!clinic) return fail("CLINIC_NOT_FOUND", "Clinic chat is not available.", 404);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!await rateLimit(env.DB, "ip:" + await digest(ip), 8, 600)) {
      return fail("RATE_LIMITED", "Too many chat sessions. Please try again later.", 429);
    }
    const token = await randomToken();
    const sessionId = makeId();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "INSERT INTO clinic_chat_sessions(id,tenant_id,token_hash,status,origin,expires_at) VALUES(?,?,?,'open',?,?)",
    ).bind(sessionId, clinic.id, await digest(token), origin, expiresAt).run();
    return json({ sessionId, token, clinicName: clinic.name, expiresAt }, 201);
  }

  if (messageMatch && (request.method === "POST" || request.method === "GET")) {

    const sessionId = messageMatch[1];
    const token = (request.headers.get("Authorization") || "").match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
    if (!token) return fail("CHAT_SESSION_REQUIRED", "A valid chat session is required.", 401);
    const session = await env.DB.prepare(
      "SELECT id,tenant_id AS tenantId,status,origin,expires_at AS expiresAt FROM clinic_chat_sessions WHERE id=? AND token_hash=? LIMIT 1",
    ).bind(sessionId, await digest(token)).first<{id:string;tenantId:string;status:string;origin:string;expiresAt:string}>();
    if (!session || Date.parse(session.expiresAt) <= Date.now() || session.status === "closed") {
      return fail("CHAT_SESSION_EXPIRED", "This chat session has expired. Please start a new chat.", 401);
    }
    const origin = request.headers.get("Origin") || "";
    if (origin !== session.origin) return fail("ORIGIN_MISMATCH", "This chat session cannot be used from this website.", 403);
    if (request.method === "GET") {
      const rows = await env.DB.prepare(
        "SELECT id,direction,body,created_at AS createdAt FROM clinic_chat_messages WHERE tenant_id=? AND session_id=? ORDER BY created_at ASC LIMIT 100",
      ).bind(session.tenantId, session.id).all();
      return json({ messages: rows.results });
    }
    if (!await rateLimit(env.DB, "session:" + session.id, 12, 600)) {
      return fail("RATE_LIMITED", "Please wait before sending another message.", 429);
    }
    const body = await readChatBody(request);
    if (!body) return fail("INVALID_BODY", "A bounded JSON object with a message field is required.", 400);
    const message = body.message.trim();
    if (!message || message.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message)) {
      return fail("INVALID_MESSAGE", "Message must contain 1–2000 valid characters.", 400);
    }
    const messageId = makeId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO clinic_chat_messages(id,tenant_id,session_id,direction,body) VALUES(?,?,?,'visitor',?)")
        .bind(messageId, session.tenantId, session.id, message),
      env.DB.prepare("UPDATE clinic_chat_sessions SET last_message_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND tenant_id=?")
        .bind(session.id, session.tenantId),
    ]);
    let generated: { text: string; automated: boolean };
    try { generated = await generateClinicChatReply(env, session.tenantId, session.id, message); }
    catch { generated = { text: "Aapka message clinic team ko mil gaya hai. Kripya staff ke reply ka intezar karein.", automated: false }; }
    const assistantMessageId = makeId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO clinic_chat_messages(id,tenant_id,session_id,direction,body) VALUES(?,?,?,'system',?)")
        .bind(assistantMessageId, session.tenantId, session.id, generated.text),
      env.DB.prepare("UPDATE clinic_chat_sessions SET last_message_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),status=?,handoff_status=?,handoff_reason=? WHERE id=? AND tenant_id=?")
        .bind(generated.automated ? "open" : "waiting_for_human", generated.automated ? "not_requested" : "requested", generated.automated ? null : "ai_unavailable_or_safety_boundary", session.id, session.tenantId),
    ]);
    return json({ accepted: true, messageId, status: generated.automated ? "answered" : "waiting_for_human", replyPending: false }, 202);
  }
  return fail("METHOD_NOT_ALLOWED", "Method not allowed.", 405);
}
