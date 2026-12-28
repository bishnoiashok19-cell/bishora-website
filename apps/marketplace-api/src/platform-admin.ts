interface PlatformEnv {
  DB: D1Database;
  FIREBASE_PROJECT_ID?: string;
}
type Claims = { aud: string; iss: string; sub: string; email: string; email_verified?: boolean; exp: number; iat: number; auth_time: number; name?: string };
type Admin = { id: string; firebase_uid: string; email: string; role: string; status: string };
let jwks: { keys: JsonWebKey[]; until: number } | null = null;
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const error = (code: string, message: string, status: number) => response({ error: { code, message } }, status);
const makeId = (prefix: string) => prefix + "_" + crypto.randomUUID().replace(/-/g, "");
function decode64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function verifiedClaims(request: Request, env: PlatformEnv): Promise<Claims | null> {
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+([\w.-]+)$/i)?.[1];
  const project = env.FIREBASE_PROJECT_ID?.trim();
  if (!token || !project) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(decode64(parts[0]))) as { alg?: string; kid?: string };
    const claims = JSON.parse(new TextDecoder().decode(decode64(parts[1]))) as Claims;
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== "RS256" || !header.kid || claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}` ||
      !claims.sub || !claims.email || claims.email_verified !== true || claims.exp <= now || claims.iat > now + 60 || claims.auth_time > now + 60) return null;
    if (!jwks || jwks.until < Date.now()) {
      const result = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
      if (!result.ok) return null;
      jwks = { keys: (await result.json() as { keys: JsonWebKey[] }).keys, until: Date.now() + 3_600_000 };
    }
    const key = jwks.keys.find((item) => (item as JsonWebKey & { kid?: string }).kid === header.kid);
    if (!key) return null;
    const publicKey = await crypto.subtle.importKey("jwk", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, new Uint8Array(decode64(parts[2])).buffer as ArrayBuffer, new TextEncoder().encode(parts[0] + "." + parts[1]));
    return valid ? claims : null;
  } catch { return null; }
}
const rolePermissions: Record<string, string[]> = {
  platform_super_admin: ["overview:read","tenants:read","tenants:manage","agents:read","agents:manage","subscriptions:read","subscriptions:manage","plans:manage","usage:read","usage:manage","logs:read","support:manage"],
  agent_manager: ["overview:read","agents:read","agents:manage","tenants:read"],
  billing_operator: ["overview:read","tenants:read","subscriptions:read","subscriptions:manage","usage:read"],
  support_operator: ["overview:read","tenants:read","support:manage","logs:read"],
  read_only_auditor: ["overview:read","tenants:read","agents:read","subscriptions:read","usage:read","logs:read"],
};
async function authenticate(request: Request, env: PlatformEnv): Promise<Admin | null> {
  const claims = await verifiedClaims(request, env);
  if (!claims) return null;
  return env.DB.prepare("SELECT id,firebase_uid,email,role,status FROM platform_admins WHERE firebase_uid=? AND status='active' AND lower(email)=lower(?)")
    .bind(claims.sub, claims.email).first<Admin>();
}
async function recordAudit(env: PlatformEnv, admin: Admin, action: string, type: string, resourceId: string | null, reason: string | null, request: Request) {
  await env.DB.prepare("INSERT INTO platform_audit_events(id,actor_admin_id,action,resource_type,resource_id,reason,correlation_id) VALUES(?,?,?,?,?,?,?)")
    .bind(makeId("paud"), admin.id, action, type, resourceId, reason, request.headers.get("x-correlation-id")?.slice(0,100) || null).run();
}
export async function handlePlatformAdmin(request: Request, env: PlatformEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/platform/admin/")) return null;
  const admin = await authenticate(request, env);
  if (!admin) return error("PLATFORM_ADMIN_REQUIRED", "Verified platform administrator access is required.", 401);
  const permissions = rolePermissions[admin.role] || [];
  const allowed = (permission: string) => permissions.includes(permission);
  const requirePermission = (permission: string) => allowed(permission) ? null : error("FORBIDDEN", "Your platform role does not permit this action.", 403);
  if (url.pathname === "/api/platform/admin/session" && request.method === "GET") {
    return response({ admin: { id: admin.id, email: admin.email, role: admin.role }, permissions });
  }
  if (url.pathname === "/api/platform/admin/overview" && request.method === "GET") {
    const denied = requirePermission("overview:read"); if (denied) return denied;
    const [tenants, activeAgents, subscriptions, usage, errors] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS total FROM customer_tenants").first(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM platform_agent_catalog WHERE visibility='published'").first(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM platform_subscriptions WHERE status IN ('trialing','active')").first(),
      env.DB.prepare("SELECT COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE occurred_at>=?").bind(new Date(Date.now()-30*86400000).toISOString()).first(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM platform_operational_events WHERE severity IN ('error','critical') AND occurred_at>=?").bind(new Date(Date.now()-30*86400000).toISOString()).first().catch(() => ({ total: null })),
    ]);
    return response({ tenants, publishedAgents: activeAgents, activeSubscriptions: subscriptions, last30DaysUsage: usage, last30DaysErrors: errors, note: "Counts are based on recorded data; missing operational telemetry is not inferred." });
  }
  if (url.pathname === "/api/platform/admin/tenants" && request.method === "GET") {
    const denied = requirePermission("tenants:read"); if (denied) return denied;
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 25),1),100);
    const cursor = Math.max(Number(url.searchParams.get("offset") || 0),0);
    const search = (url.searchParams.get("q") || "").trim().slice(0,120);
    const rows = search
      ? await env.DB.prepare("SELECT id,business_name AS businessName,business_type AS businessType,contact_email AS contactEmail,created_at AS createdAt FROM customer_tenants WHERE business_name LIKE ? OR contact_email LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?").bind("%"+search+"%","%"+search+"%",limit,cursor).all()
      : await env.DB.prepare("SELECT id,business_name AS businessName,business_type AS businessType,contact_email AS contactEmail,created_at AS createdAt FROM customer_tenants ORDER BY created_at DESC LIMIT ? OFFSET ?").bind(limit,cursor).all();
    return response({ tenants: rows.results, limit, offset: cursor });
  }
  if (url.pathname === "/api/platform/admin/agents" && request.method === "POST") {
    const denied = requirePermission("agents:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const slug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
    const displayName = typeof body?.displayName === "string" ? body.displayName.trim().slice(0,100) : "";
    const vertical = typeof body?.vertical === "string" ? body.vertical.trim().slice(0,60) : "";
    const description = typeof body?.description === "string" ? body.description.trim().slice(0,500) : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || displayName.length < 2 || !vertical || reason.length < 5) return error("VALIDATION_ERROR","Valid slug, display name, vertical and audit reason are required.",400);
    const created = await env.DB.prepare("INSERT INTO platform_agent_catalog(slug,display_name,vertical,description,visibility,updated_by) VALUES(?,?,?,?, 'draft', ?)")
      .bind(slug,displayName,vertical,description,admin.id).run().catch(() => null);
    if (!created?.success || !created.meta.changes) return error("AGENT_CREATE_FAILED","Could not create agent catalog entry; slug may already exist.",409);
    await recordAudit(env,admin,"agent.created","agent",slug,reason,request);
    return response({ created:true,slug,visibility:"draft" },201);
  }
  const assignmentMatch = url.pathname.match(/^\/api\/platform\/admin\/agents\/([a-z0-9-]+)\/assignments$/);
  if (assignmentMatch && request.method === "POST") {
    const denied = requirePermission("agents:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const tenantId = typeof body?.tenantId === "string" ? body.tenantId.trim() : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!tenantId || reason.length < 5) return error("VALIDATION_ERROR","Tenant ID and audit reason are required.",400);
    const [tenant,agent] = await Promise.all([
      env.DB.prepare("SELECT id FROM customer_tenants WHERE id=?").bind(tenantId).first(),
      env.DB.prepare("SELECT slug,display_name AS displayName,current_version AS version,visibility FROM platform_agent_catalog WHERE slug=?").bind(assignmentMatch[1]).first<{slug:string;displayName:string;version:string;visibility:string}>(),
    ]);
    if (!tenant) return error("TENANT_NOT_FOUND","Customer tenant was not found.",404);
    if (!agent || agent.visibility !== "published") return error("AGENT_NOT_PUBLISHED","Only published agents can be assigned to a customer.",409);
    const existingAssignment = await env.DB.prepare("SELECT 1 FROM customer_purchased_agents WHERE tenant_id=? AND agent_slug=?").bind(tenantId,agent.slug).first();
    if (!existingAssignment) {
      const now = new Date().toISOString();
      const activePlan = await env.DB.prepare("SELECT pl.entitlements_json AS entitlementsJson FROM platform_subscriptions s JOIN platform_plans pl ON pl.id=s.plan_id WHERE s.tenant_id=? AND s.status IN ('trialing','active','past_due') AND (s.ends_at IS NULL OR s.ends_at>?) ORDER BY s.updated_at DESC LIMIT 1").bind(tenantId,now).first<{entitlementsJson:string}>();
      const fallbackPlan = activePlan ? null : await env.DB.prepare("SELECT entitlements_json AS entitlementsJson FROM platform_plans WHERE id='plan_free_inr' AND active=1 LIMIT 1").first<{entitlementsJson:string}>();
      let entitlements:Record<string,unknown>={};
      try { const parsed=JSON.parse((activePlan||fallbackPlan)?.entitlementsJson||"{}"); if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))entitlements=parsed as Record<string,unknown>; } catch {}
      const maxAgents=entitlements.agents;
      if(typeof maxAgents==="number"&&Number.isSafeInteger(maxAgents)&&maxAgents>=0){
        const used=await env.DB.prepare("SELECT COUNT(*) AS total FROM customer_purchased_agents WHERE tenant_id=?").bind(tenantId).first<{total:number}>();
        if(Number(used?.total||0)>=maxAgents)return error("PLAN_LIMIT_REACHED","This customer workspace has reached its plan agent limit. Upgrade the plan before assigning another agent.",409);
      }
    }
    await env.DB.prepare("INSERT INTO customer_purchased_agents(tenant_id,agent_slug,agent_version,display_name,status) VALUES(?,?,?,?, 'pending_setup') ON CONFLICT(tenant_id,agent_slug) DO NOTHING")
      .bind(tenantId,agent.slug,agent.version,agent.displayName).run();
    await recordAudit(env,admin,"agent.assigned","tenant_agent",tenantId+":"+agent.slug,reason,request);
    return response({ assigned:true,tenantId,agentSlug:agent.slug });
  }
  if (url.pathname === "/api/platform/admin/agents" && request.method === "GET") {
    const denied = requirePermission("agents:read"); if (denied) return denied;
    const rows = await env.DB.prepare("SELECT slug,display_name AS displayName,vertical,description,current_version AS version,visibility,created_at AS createdAt,updated_at AS updatedAt FROM platform_agent_catalog ORDER BY display_name").all();
    return response({ agents: rows.results });
  }
  const agentMatch = url.pathname.match(/^\/api\/platform\/admin\/agents\/([a-z0-9-]+)$/);
  if (agentMatch && request.method === "PATCH") {
    const denied = requirePermission("agents:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const visibility = typeof body?.visibility === "string" ? body.visibility : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!["draft","published","paused","archived"].includes(visibility) || reason.length < 5) return error("VALIDATION_ERROR","A valid visibility and a reason of at least 5 characters are required.",400);
    const result = await env.DB.prepare("UPDATE platform_agent_catalog SET visibility=?,updated_at=?,updated_by=? WHERE slug=?")
      .bind(visibility,new Date().toISOString(),admin.id,agentMatch[1]).run();
    if (!result.meta.changes) return error("AGENT_NOT_FOUND","Agent catalog entry was not found.",404);
    await recordAudit(env,admin,"agent.visibility.changed","agent",agentMatch[1],reason,request);
    return response({ updated: true, slug: agentMatch[1], visibility });
  }
  if (url.pathname === "/api/platform/admin/plans" && request.method === "GET") {
    const denied = requirePermission("subscriptions:read"); if (denied) return denied;
    const rows = await env.DB.prepare("SELECT id,name,currency,amount_minor AS amountMinor,billing_interval AS billingInterval,entitlements_json AS entitlementsJson,active,created_at AS createdAt FROM platform_plans ORDER BY active DESC,name").all();
    return response({ plans: rows.results });
  }
  if (url.pathname === "/api/platform/admin/subscriptions" && request.method === "POST") {
    const denied = requirePermission("subscriptions:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const tenantId = typeof body?.tenantId === "string" ? body.tenantId.trim() : "";
    const planId = typeof body?.planId === "string" ? body.planId.trim() : "";
    const status = typeof body?.status === "string" ? body.status : "trialing";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!tenantId || !planId || !["trialing","active","past_due","paused","cancelled","expired"].includes(status) || reason.length < 5) return error("VALIDATION_ERROR","Tenant, plan, valid status and a reason of at least 5 characters are required.",400);
    const [tenant,plan] = await Promise.all([
      env.DB.prepare("SELECT id FROM customer_tenants WHERE id=?").bind(tenantId).first(),
      env.DB.prepare("SELECT id FROM platform_plans WHERE id=? AND active=1").bind(planId).first(),
    ]);
    if (!tenant) return error("TENANT_NOT_FOUND","Customer tenant was not found.",404);
    if (!plan) return error("PLAN_NOT_FOUND","An active plan was not found.",404);
    const subscriptionId=makeId("sub"), now=new Date().toISOString();
    await env.DB.prepare("INSERT INTO platform_subscriptions(id,tenant_id,plan_id,status,starts_at,provider,created_by,updated_by) VALUES(?,?,?,?,?,'manual',?,?)")
      .bind(subscriptionId,tenantId,planId,status,now,admin.id,admin.id).run();
    await recordAudit(env,admin,"subscription.created","subscription",subscriptionId,reason,request);
    return response({ created:true,subscriptionId,status,billingMode:"manual_entitlement_only_no_payment" },201);
  }
  const subscriptionMatch = url.pathname.match(/^\/api\/platform\/admin\/subscriptions\/([A-Za-z0-9_-]+)$/);
  if (subscriptionMatch && request.method === "PATCH") {
    const denied = requirePermission("subscriptions:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const status = typeof body?.status === "string" ? body.status : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!["trialing","active","past_due","paused","cancelled","expired"].includes(status) || reason.length < 5) return error("VALIDATION_ERROR","A valid subscription status and reason of at least 5 characters are required.",400);
    const result=await env.DB.prepare("UPDATE platform_subscriptions SET status=?,updated_by=?,updated_at=? WHERE id=?")
      .bind(status,admin.id,new Date().toISOString(),subscriptionMatch[1]).run();
    if (!result.meta.changes) return error("SUBSCRIPTION_NOT_FOUND","Subscription was not found.",404);
    await recordAudit(env,admin,"subscription.status.changed","subscription",subscriptionMatch[1],reason,request);
    return response({ updated:true,subscriptionId:subscriptionMatch[1],status,billingMode:"manual_entitlement_only_no_payment" });
  }
  if (url.pathname === "/api/platform/admin/subscriptions" && request.method === "GET") {
    const denied = requirePermission("subscriptions:read"); if (denied) return denied;
    const rows = await env.DB.prepare("SELECT s.id,s.tenant_id AS tenantId,t.business_name AS businessName,s.plan_id AS planId,p.name AS planName,s.status,s.starts_at AS startsAt,s.ends_at AS endsAt,s.provider,s.updated_at AS updatedAt FROM platform_subscriptions s JOIN customer_tenants t ON t.id=s.tenant_id JOIN platform_plans p ON p.id=s.plan_id ORDER BY s.updated_at DESC LIMIT 100").all();
    return response({ subscriptions: rows.results, billingMode: "read_only_until_provider_approval" });
  }
  if (url.pathname === "/api/platform/admin/analytics" && request.method === "GET") {
    const denied = requirePermission("overview:read"); if (denied) return denied;
    const start = url.searchParams.get("start") || new Date(Date.now()-30*86400000).toISOString();
    const end = url.searchParams.get("end") || new Date().toISOString();
    const startMs = Date.parse(start), endMs = Date.parse(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs || endMs-startMs > 366*86400000) {
      return error("INVALID_PERIOD","Analytics period must be valid and no longer than 366 days.",400);
    }
    const [usageByAgent, usageByTenant, conversationOutcomes, errorSummary, dailyUsage, recentOperationalEvents] = await Promise.all([
      env.DB.prepare("SELECT agent_slug AS agentSlug,COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE occurred_at>=? AND occurred_at<? GROUP BY agent_slug ORDER BY requests DESC LIMIT 100").bind(start,end).all(),
      env.DB.prepare("SELECT tenant_id AS tenantId,COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE occurred_at>=? AND occurred_at<? GROUP BY tenant_id ORDER BY recordedCostMinor DESC LIMIT 200").bind(start,end).all(),
      env.DB.prepare("SELECT status,COUNT(*) AS conversations FROM customer_conversations WHERE started_at>=? AND started_at<? GROUP BY status").bind(start,end).all(),
      env.DB.prepare("SELECT service,severity,COUNT(*) AS events,MAX(occurred_at) AS lastSeen FROM platform_operational_events WHERE occurred_at>=? AND occurred_at<? GROUP BY service,severity ORDER BY events DESC LIMIT 100").bind(start,end).all(),
      env.DB.prepare("SELECT substr(occurred_at,1,10) AS day,COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE occurred_at>=? AND occurred_at<? GROUP BY substr(occurred_at,1,10) ORDER BY day LIMIT 366").bind(start,end).all(),
      env.DB.prepare("SELECT id,severity,service,event_code AS eventCode,message_safe AS messageSafe,correlation_id AS correlationId,tenant_id AS tenantId,occurred_at AS occurredAt FROM platform_operational_events WHERE occurred_at>=? AND occurred_at<? ORDER BY occurred_at DESC LIMIT 100").bind(start,end).all(),
    ]);
    return response({periodStart:start,periodEnd:end,agentUsage:usageByAgent.results,tenantUsage:usageByTenant.results,conversationOutcomes:conversationOutcomes.results,platformErrors:errorSummary.results,recentOperationalEvents:recentOperationalEvents.results,dailyUsage:dailyUsage.results,coverage:{modelApiUsage:"recorded_customer_usage_ledger",agentPerformance:"usage_volume_proxy_only",conversationResolution:"conversation_status_proxy_only",platformErrors:"recorded_platform_operational_events",appointmentConversion:"not_available_in_marketplace_database"},costBasis:"recorded_ledger_estimates_only",note:"This endpoint does not infer missing telemetry, AI resolution success, appointment conversion or invoiced provider cost."});
  }
  if (url.pathname === "/api/platform/admin/usage" && request.method === "GET") {
    const denied = requirePermission("usage:read"); if (denied) return denied;
    const start = url.searchParams.get("start") || new Date(Date.now()-30*86400000).toISOString();
    const rows = await env.DB.prepare("SELECT tenant_id AS tenantId,agent_slug AS agentSlug,provider,COUNT(*) AS requests,SUM(input_tokens) AS inputTokens,SUM(output_tokens) AS outputTokens,SUM(cost_minor) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE occurred_at>=? GROUP BY tenant_id,agent_slug,provider ORDER BY recordedCostMinor DESC LIMIT 200").bind(start).all();
    return response({ usage: rows.results, costBasis: "recorded_ledger_only", note: "No missing provider cost is estimated or fabricated." });
  }
  if (url.pathname === "/api/platform/admin/audit" && request.method === "GET") {
    const denied = requirePermission("logs:read"); if (denied) return denied;
    const rows = await env.DB.prepare("SELECT e.id,e.action,e.resource_type AS resourceType,e.resource_id AS resourceId,e.reason,e.correlation_id AS correlationId,e.created_at AS createdAt,a.email AS actorEmail,a.role AS actorRole FROM platform_audit_events e JOIN platform_admins a ON a.id=e.actor_admin_id ORDER BY e.created_at DESC LIMIT 100").all();
    const operational = await env.DB.prepare("SELECT id,severity,service,event_code AS eventCode,message_safe AS message,correlation_id AS correlationId,tenant_id AS tenantId,occurred_at AS occurredAt FROM platform_operational_events ORDER BY occurred_at DESC LIMIT 100").all();
    return response({ events: rows.results, operationalEvents: operational.results });
  }
  if (url.pathname === "/api/platform/admin/support" && request.method === "POST") {
    const denied = requirePermission("support:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const tenantId = typeof body?.tenantId === "string" ? body.tenantId.trim() : "";
    const subject = typeof body?.subject === "string" ? body.subject.trim().slice(0,180) : "";
    const category = typeof body?.category === "string" ? body.category.trim().slice(0,60) : "general";
    const priority = typeof body?.priority === "string" ? body.priority : "normal";
    if (!subject || subject.length < 4 || !["low","normal","high","urgent"].includes(priority)) return error("VALIDATION_ERROR","A subject and valid priority are required.",400);
    if (tenantId && !await env.DB.prepare("SELECT id FROM customer_tenants WHERE id=?").bind(tenantId).first()) return error("TENANT_NOT_FOUND","Customer tenant was not found.",404);
    const ticketId = makeId("tkt");
    await env.DB.prepare("INSERT INTO platform_support_tickets(id,tenant_id,subject,category,priority,created_by_admin_id) VALUES(?,?,?,?,?,?)").bind(ticketId,tenantId||null,subject,category||"general",priority,admin.id).run();
    await recordAudit(env,admin,"support.ticket.created","support_ticket",ticketId,"Support ticket created",request);
    return response({ created:true, ticketId },201);
  }
  const ticketMatch = url.pathname.match(/^\/api\/platform\/admin\/support\/([A-Za-z0-9_-]+)$/);
  if (ticketMatch && request.method === "PATCH") {
    const denied = requirePermission("support:manage"); if (denied) return denied;
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const status = typeof body?.status === "string" ? body.status : "";
    const priority = typeof body?.priority === "string" ? body.priority : "";
    const assignedAdminId = typeof body?.assignedAdminId === "string" ? body.assignedAdminId : null;
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if ((!status || !["open","in_progress","waiting_customer","resolved","closed"].includes(status)) &&
        (!priority || !["low","normal","high","urgent"].includes(priority)) && assignedAdminId === null) {
      return error("VALIDATION_ERROR","Provide a valid status, priority or assigned admin.",400);
    }
    if (reason.length < 5) return error("REASON_REQUIRED","A reason of at least 5 characters is required.",400);
    const current = await env.DB.prepare("SELECT id,status,priority,assigned_admin_id AS assignedAdminId FROM platform_support_tickets WHERE id=?").bind(ticketMatch[1]).first<{id:string;status:string;priority:string;assignedAdminId:string|null}>();
    if (!current) return error("TICKET_NOT_FOUND","Support ticket was not found.",404);
    const nextStatus = status || current.status, nextPriority = priority || current.priority;
    const nextAssignee = assignedAdminId === null ? current.assignedAdminId : assignedAdminId;
    if (nextAssignee && !await env.DB.prepare("SELECT id FROM platform_admins WHERE id=? AND status='active'").bind(nextAssignee).first()) return error("ADMIN_NOT_FOUND","Assigned platform admin is not active.",404);
    await env.DB.prepare("UPDATE platform_support_tickets SET status=?,priority=?,assigned_admin_id=?,updated_at=? WHERE id=?")
      .bind(nextStatus,nextPriority,nextAssignee,new Date().toISOString(),ticketMatch[1]).run();
    await recordAudit(env,admin,"support.ticket.updated","support_ticket",ticketMatch[1],reason,request);
    return response({ updated:true, ticketId:ticketMatch[1], status:nextStatus, priority:nextPriority, assignedAdminId:nextAssignee });
  }
  if (url.pathname === "/api/platform/admin/support" && request.method === "GET") {
    const denied = requirePermission("support:manage"); if (denied) return denied;
    const rows = await env.DB.prepare("SELECT s.id,s.tenant_id AS tenantId,t.business_name AS businessName,s.subject,s.category,s.priority,s.status,s.assigned_admin_id AS assignedAdminId,s.created_at AS createdAt,s.updated_at AS updatedAt FROM platform_support_tickets s LEFT JOIN customer_tenants t ON t.id=s.tenant_id ORDER BY s.updated_at DESC LIMIT 100").all();
    return response({ tickets: rows.results });
  }

  const tenantMatch = url.pathname.match(/^\/api\/platform\/admin\/tenants\/([A-Za-z0-9_-]+)$/);
  if (tenantMatch && request.method === "GET") {
    const denied = requirePermission("tenants:read"); if (denied) return denied;
    const tenant = await env.DB.prepare("SELECT id,business_name AS businessName,business_type AS businessType,contact_email AS contactEmail,contact_phone AS contactPhone,timezone,locale,status,suspended_reason AS suspendedReason,created_at AS createdAt,updated_at AS updatedAt FROM customer_tenants WHERE id=?").bind(tenantMatch[1]).first();
    if (!tenant) return error("TENANT_NOT_FOUND","Customer tenant was not found.",404);
    const [members,agents,subscriptions] = await Promise.all([
      env.DB.prepare("SELECT m.id,m.role,m.status,u.email,u.display_name AS displayName FROM customer_memberships m JOIN customer_users u ON u.id=m.user_id WHERE m.tenant_id=? ORDER BY m.created_at").bind(tenantMatch[1]).all(),
      env.DB.prepare("SELECT agent_slug AS agentSlug,agent_version AS version,display_name AS displayName,status,assigned_at AS assignedAt FROM customer_purchased_agents WHERE tenant_id=?").bind(tenantMatch[1]).all(),
      env.DB.prepare("SELECT id,plan_id AS planId,status,starts_at AS startsAt,ends_at AS endsAt FROM platform_subscriptions WHERE tenant_id=? ORDER BY created_at DESC").bind(tenantMatch[1]).all(),
    ]);
    return response({tenant,members:members.results,agents:agents.results,subscriptions:subscriptions.results});
  }
  if (tenantMatch && request.method === "PATCH") {
    const denied = requirePermission("tenants:manage"); if (denied) return denied;
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    const status = typeof body?.status === "string" ? body.status : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!["active","suspended","closed"].includes(status) || reason.length < 5) return error("VALIDATION_ERROR","A valid tenant status and audit reason are required.",400);
    const result = await env.DB.prepare("UPDATE customer_tenants SET status=?,suspended_reason=?,updated_at=? WHERE id=?").bind(status,status==="suspended"?reason:null,new Date().toISOString(),tenantMatch[1]).run();
    if (!result.meta.changes) return error("TENANT_NOT_FOUND","Customer tenant was not found.",404);
    await recordAudit(env,admin,"tenant.status.changed","tenant",tenantMatch[1],reason,request);
    return response({updated:true,tenantId:tenantMatch[1],status});
  }
  const versionsMatch = url.pathname.match(/^\/api\/platform\/admin\/agents\/([a-z0-9-]+)\/versions$/);
  if (versionsMatch && request.method === "GET") {
    const denied = requirePermission("agents:read"); if (denied) return denied;
    const versions = await env.DB.prepare("SELECT version,release_notes AS releaseNotes,status,created_at AS createdAt,created_by AS createdBy FROM platform_agent_versions WHERE agent_slug=? ORDER BY created_at DESC").bind(versionsMatch[1]).all();
    return response({versions:versions.results});
  }
  if (versionsMatch && request.method === "POST") {
    const denied = requirePermission("agents:manage"); if (denied) return denied;
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    const version = typeof body?.version === "string" ? body.version.trim().slice(0,30) : "";
    const notes = typeof body?.releaseNotes === "string" ? body.releaseNotes.trim().slice(0,1000) : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!/^\d+\.\d+\.\d+$/.test(version) || reason.length < 5) return error("VALIDATION_ERROR","Use semantic version x.y.z and provide an audit reason.",400);
    if (!await env.DB.prepare("SELECT slug FROM platform_agent_catalog WHERE slug=?").bind(versionsMatch[1]).first()) return error("AGENT_NOT_FOUND","Agent was not found.",404);
    const created = await env.DB.prepare("INSERT INTO platform_agent_versions(agent_slug,version,release_notes,created_by) VALUES(?,?,?,?)").bind(versionsMatch[1],version,notes,admin.id).run().catch(()=>null);
    if (!created?.success) return error("VERSION_EXISTS","Version already exists or could not be created.",409);
    await env.DB.prepare("UPDATE platform_agent_catalog SET current_version=?,updated_at=?,updated_by=? WHERE slug=?").bind(version,new Date().toISOString(),admin.id,versionsMatch[1]).run();
    await recordAudit(env,admin,"agent.version.created","agent",versionsMatch[1]+":"+version,reason,request);
    return response({created:true,agentSlug:versionsMatch[1],version},201);
  }
  const notesMatch = url.pathname.match(/^\/api\/platform\/admin\/support\/([A-Za-z0-9_-]+)\/notes$/);
  if (notesMatch && (request.method === "GET" || request.method === "POST")) {
    const denied = requirePermission("support:manage"); if (denied) return denied;
    if (!await env.DB.prepare("SELECT id FROM platform_support_tickets WHERE id=?").bind(notesMatch[1]).first()) return error("TICKET_NOT_FOUND","Support ticket was not found.",404);
    if (request.method === "GET") {
      const rows = await env.DB.prepare("SELECT n.id,n.note,n.created_at AS createdAt,a.email AS authorEmail FROM platform_support_notes n JOIN platform_admins a ON a.id=n.author_admin_id WHERE n.ticket_id=? ORDER BY n.created_at").bind(notesMatch[1]).all();
      return response({notes:rows.results});
    }
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    const note = typeof body?.note === "string" ? body.note.trim().slice(0,2000) : "";
    if (note.length < 2) return error("VALIDATION_ERROR","Internal note is required.",400);
    await env.DB.prepare("INSERT INTO platform_support_notes(id,ticket_id,author_admin_id,note) VALUES(?,?,?,?)").bind(makeId("snote"),notesMatch[1],admin.id,note).run();
    await recordAudit(env,admin,"support.note.created","support_ticket",notesMatch[1],"Internal support note added",request);
    return response({created:true},201);
  }
  if (url.pathname === "/api/platform/admin/plans" && request.method === "PATCH") {
    const denied = requirePermission("plans:manage"); if (denied) return denied;
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    const planId = typeof body?.planId === "string" ? body.planId : "";
    const name = typeof body?.name === "string" ? body.name.trim().slice(0,100) : "";
    const amountMinor = Number(body?.amountMinor);
    const active = body?.active;
    const entitlements = body?.entitlements && typeof body.entitlements === "object" && !Array.isArray(body.entitlements) ? JSON.stringify(body.entitlements) : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!planId || name.length < 2 || !Number.isSafeInteger(amountMinor) || amountMinor < 0 || typeof active !== "boolean" || !entitlements || reason.length < 5) return error("VALIDATION_ERROR","Valid plan fields and audit reason are required.",400);
    const result = await env.DB.prepare("UPDATE platform_plans SET name=?,amount_minor=?,active=?,entitlements_json=?,updated_at=? WHERE id=?").bind(name,amountMinor,active?1:0,entitlements,new Date().toISOString(),planId).run();
    if (!result.meta.changes) return error("PLAN_NOT_FOUND","Plan was not found.",404);
    await recordAudit(env,admin,"plan.updated","plan",planId,reason,request);
    return response({updated:true,planId});
  }
  if (url.pathname === "/api/platform/admin/budgets" && request.method === "GET") {
    const denied = requirePermission("usage:read"); if (denied) return denied;
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),1)).toISOString();
    const rows = await env.DB.prepare("SELECT b.tenant_id AS tenantId,b.monthly_limit_minor AS monthlyLimitMinor,b.currency,b.updated_at AS updatedAt,COALESCE(u.recordedCostMinor,0) AS recordedCostMinor,CASE WHEN COALESCE(u.recordedCostMinor,0)>=b.monthly_limit_minor THEN 1 ELSE 0 END AS limitReached FROM platform_usage_budgets b LEFT JOIN (SELECT tenant_id,SUM(cost_minor) AS recordedCostMinor FROM customer_usage_ledger WHERE occurred_at>=? GROUP BY tenant_id) u ON u.tenant_id=b.tenant_id ORDER BY b.updated_at DESC").bind(monthStart).all();
    return response({budgets:rows.results,periodStart:monthStart,costBasis:"recorded_usage_ledger_only",note:"Limit flags use recorded ledger amounts only; they do not block API usage or send alerts."});
  }
  if (url.pathname === "/api/platform/admin/budgets" && request.method === "PUT") {
    const denied = requirePermission("usage:manage"); if (denied) return denied;
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    const tenantId = typeof body?.tenantId === "string" ? body.tenantId : "";
    const limit = Number(body?.monthlyLimitMinor);
    const currency = typeof body?.currency === "string" ? body.currency.toUpperCase() : "INR";
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,300) : "";
    if (!tenantId || !Number.isSafeInteger(limit) || limit < 0 || !/^[A-Z]{3}$/.test(currency) || reason.length < 5) return error("VALIDATION_ERROR","Valid tenant budget and audit reason are required.",400);
    if (!await env.DB.prepare("SELECT id FROM customer_tenants WHERE id=?").bind(tenantId).first()) return error("TENANT_NOT_FOUND","Tenant was not found.",404);
    await env.DB.prepare("INSERT INTO platform_usage_budgets(tenant_id,monthly_limit_minor,currency,updated_by) VALUES(?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET monthly_limit_minor=excluded.monthly_limit_minor,currency=excluded.currency,updated_by=excluded.updated_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(tenantId,limit,currency,admin.id).run();
    await recordAudit(env,admin,"usage.budget.updated","tenant",tenantId,reason,request);
    return response({updated:true,tenantId,monthlyLimitMinor:limit,currency});
  }

  return error("NOT_FOUND","Platform admin route not found.",404);
}
