import { createOperationalAgentDefinitions } from "../../agent-runtime/src/vertical-workflows.js";
import type { AgentDefinition, AgentRole, AgentSession } from "../../agent-runtime/src/index.js";
import { createMarketplaceVerticalWorkflowService } from "./vertical-workflow-store.js";
import { handleRealEstateViewingRoutes } from "./real-estate-viewings.js";
import { handleLocalBusinessBookingRoutes } from "./local-business-bookings.js";
import { handleRestaurantReservationRoutes } from "./restaurant-reservations.js";
import { handleRestaurantIntegrationRoutes } from "./restaurant-integrations.js";
import { handleEcommerceRoutes } from "./ecommerce-integrations.js";
import { handleWooCommerceRoutes } from "./woocommerce-integrations.js";
import { handleEcommercePlatformAdapters } from "./ecommerce-platform-adapters.js";

type CustomerEnv = { DB:D1Database; SHOPIFY_API_VERSION?:string; KNOWLEDGE_BUCKET?:R2Bucket; FIREBASE_PROJECT_ID?:string; PROVIDER_TOKEN_ENCRYPTION_KEY?:string; RESEND_API_KEY?:string; EMAIL_FROM?:string; WHATSAPP_TEMPLATE_NAME?:string; WHATSAPP_TEMPLATE_LANGUAGE?:string; WHATSAPP_GRAPH_API_VERSION?:string; GOOGLE_OAUTH_CLIENT_ID?:string; GOOGLE_OAUTH_CLIENT_SECRET?:string; GOOGLE_OAUTH_REDIRECT_URI?:string; MICROSOFT_OAUTH_CLIENT_ID?:string; MICROSOFT_OAUTH_CLIENT_SECRET?:string; MICROSOFT_OAUTH_REDIRECT_URI?:string };
type Claims={sub:string;email:string;email_verified?:boolean;name?:string;aud:string;iss:string;exp:number;iat:number;auth_time:number};
type Principal={userId:string;tenantId:string;membershipId:string;role:"business_owner"|"workspace_admin"|"manager"|"staff"|"viewer"};
const perms:Record<Principal["role"],string[]>={business_owner:["profile:read","profile:write","agents:read","agents:configure","knowledge:read","knowledge:write","conversations:read","usage:read","team:read","team:manage"],workspace_admin:["profile:read","profile:write","agents:read","agents:configure","knowledge:read","knowledge:write","conversations:read","usage:read","team:read","team:manage"],manager:["profile:read","agents:read","agents:configure","knowledge:read","knowledge:write","conversations:read","usage:read","team:read"],staff:["profile:read","agents:read","knowledge:read","conversations:read"],viewer:["profile:read","agents:read","usage:read","team:read"]};
let keys:{keys:JsonWebKey[];until:number}|null=null;
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const err=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const id=(p:string)=>p+"_"+crypto.randomUUID().replace(/-/g,"");
const csvCell=(value:unknown)=>{const raw=value===null||value===undefined?"":String(value);return '"'+raw.replace(/"/g,'""')+'"';};
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const draftText=(v:unknown,max:number)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=max?v.trim():null;
const draftList=(v:unknown,min:number,max:number,itemMax:number):string[]|null=>{
 if(!Array.isArray(v)||v.length<min||v.length>max)return null;
 const out:string[]=[];
 for(const item of v){const value=draftText(item,itemMax);if(!value||/(password|secret|api.?key|token|patient|medical.?record|card.?number|cvv|aadhaar|pan.?number)/i.test(value))return null;out.push(value)}
 return [...new Set(out)];
};
function validateAgentDraft(value:unknown):{ok:true;draft:Record<string,unknown>}|{ok:false}{
 if(!value||typeof value!=="object"||Array.isArray(value))return {ok:false};
 const v=value as Record<string,unknown>;
 const allowed=["businessName","businessGoal","targetUsers","workflowSteps","knowledgeSources","integrations","allowedRoles","successCriteria","dataSensitivity"];
 if(Object.keys(v).some(k=>!allowed.includes(k)))return {ok:false};
 const businessName=draftText(v.businessName,120),businessGoal=draftText(v.businessGoal,600);
 const targetUsers=draftList(v.targetUsers,1,8,80),workflowSteps=draftList(v.workflowSteps,1,12,240);
 const knowledgeSources=draftList(v.knowledgeSources,0,12,160),integrations=draftList(v.integrations,0,8,120);
 const successCriteria=draftList(v.successCriteria,1,8,180);
 const roles=["business_owner","workspace_admin","manager","staff"];
 const allowedRoles=Array.isArray(v.allowedRoles)?[...new Set(v.allowedRoles.filter((x):x is string=>typeof x==="string"&&roles.includes(x)))]:[];
 const sensitivity=["public","internal","confidential","regulated"].includes(String(v.dataSensitivity))?String(v.dataSensitivity):null;
 if(!businessName||!businessGoal||!targetUsers||!workflowSteps||!knowledgeSources||!integrations||!successCriteria||!sensitivity||!allowedRoles.length||!Array.isArray(v.allowedRoles)||allowedRoles.length!==v.allowedRoles.length)return {ok:false};
 return {ok:true,draft:{businessName,businessGoal,targetUsers,workflowSteps,knowledgeSources,integrations,allowedRoles,successCriteria,dataSensitivity:sensitivity}};
}

function b64(v:string){const s=v.replace(/-/g,"+").replace(/_/g,"/");const b=atob(s+"=".repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function claimsFor(req:Request,env:CustomerEnv):Promise<Claims|null>{
 const token=(req.headers.get("Authorization")||"").match(/^Bearer\s+([\w.-]+)$/i)?.[1],project=env.FIREBASE_PROJECT_ID?.trim();if(!token||!project)return null;
 const a=token.split(".");if(a.length!==3)return null;
 try{
  const h=JSON.parse(new TextDecoder().decode(b64(a[0]))) as {alg:string;kid:string},c=JSON.parse(new TextDecoder().decode(b64(a[1]))) as Claims,now=Math.floor(Date.now()/1000);
  if(h.alg!=="RS256"||!h.kid||c.aud!==project||c.iss!==`https://securetoken.google.com/${project}`||!c.sub||!c.email||c.email_verified!==true||c.exp<=now||c.iat>now+60||c.auth_time>now+60)return null;
  if(!keys||keys.until<Date.now()){const r=await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");if(!r.ok)return null;keys={keys:(await r.json() as {keys:JsonWebKey[]}).keys,until:Date.now()+3600000}}
  const jwk=keys.keys.find(k=>(k as JsonWebKey&{kid?:string}).kid===h.kid);if(!jwk)return null;
  const pk=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",pk,b64(a[2]),new TextEncoder().encode(a[0]+"."+a[1]))?c:null;
 }catch{return null}
}
async function principal(req:Request,env:CustomerEnv):Promise<Principal|null>{
 const c=await claimsFor(req,env);if(!c)return null;
 const u=await env.DB.prepare("SELECT id FROM customer_users WHERE firebase_uid=?").bind(c.sub).first<{id:string}>();if(!u)return null;
 const t=new URL(req.url).searchParams.get("tenantId")||req.headers.get("X-Bishora-Tenant")||"";if(!t)return null;
 const m=await env.DB.prepare("SELECT m.id,m.tenant_id AS tenantId,m.role,m.status FROM customer_memberships m JOIN customer_tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND t.status='active'").bind(u.id,t).first<{id:string;tenantId:string;role:Principal["role"];status:string}>();
 return m?.status==="active"?{userId:u.id,tenantId:m.tenantId,membershipId:m.id,role:m.role}:null;
}
const auditStatement=(e:CustomerEnv,p:Principal,a:string,t:string,r:string)=>e.DB.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(id("aud"),p.tenantId,p.userId,a,t,r);
const audit=(e:CustomerEnv,p:Principal,a:string,t:string,r:string)=>auditStatement(e,p,a,t,r).run();

async function planEntitlements(env:CustomerEnv,p:Principal):Promise<Record<string,unknown>>{
 const now=new Date().toISOString();
 const current=await env.DB.prepare("SELECT pl.entitlements_json AS entitlementsJson FROM platform_subscriptions s JOIN platform_plans pl ON pl.id=s.plan_id WHERE s.tenant_id=? AND s.status IN ('trialing','active','past_due') AND (s.ends_at IS NULL OR s.ends_at>?) ORDER BY s.updated_at DESC LIMIT 1").bind(p.tenantId,now).first<{entitlementsJson:string}>();
 const fallback=current?null:await env.DB.prepare("SELECT entitlements_json AS entitlementsJson FROM platform_plans WHERE id='plan_free_inr' AND active=1 LIMIT 1").first<{entitlementsJson:string}>();
 try{const value=JSON.parse((current||fallback)?.entitlementsJson||"{}");return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}catch{return{}}
}
function planLimit(entitlements:Record<string,unknown>,key:string):number|null{
 const value=entitlements[key];
 return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:null;
}
export async function handleCustomerWorkspace(req:Request,env:CustomerEnv):Promise<Response|null>{
 const u=new URL(req.url),path=u.pathname,method=req.method;
 if(path==="/api/customer/onboarding"&&method==="POST"){
  const c=await claimsFor(req,env);if(!c||c.email_verified!==true)return err("AUTH_REQUIRED","Verified Firebase sign-in is required.",401);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,n=str(b?.businessName,140),type=str(b?.businessType,80),email=(str(b?.contactEmail,180)||c.email).toLowerCase(),phone=str(b?.contactPhone,30);
  if(n.length<2||!type||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)||(phone&&!/^\+?[0-9 ()-]{7,20}$/.test(phone)))return err("VALIDATION_ERROR","Valid business name, type, email and optional phone are required.",400);
  let user=await env.DB.prepare("SELECT id FROM customer_users WHERE firebase_uid=?").bind(c.sub).first<{id:string}>();
  if(user){const old=await env.DB.prepare("SELECT tenant_id AS tenantId FROM customer_memberships WHERE user_id=? AND status='active' LIMIT 1").bind(user.id).first<{tenantId:string}>();if(old)return out({tenantId:old.tenantId,alreadyOnboarded:true})}
  const uid=user?.id||id("usr"),tid=id("ten"),mid=id("mem"),sql=[];
  if(!user)sql.push(env.DB.prepare("INSERT INTO customer_users(id,firebase_uid,email,display_name,email_verified) VALUES(?,?,?,?,1)").bind(uid,c.sub,c.email.toLowerCase(),str(c.name,100)||null));
  sql.push(env.DB.prepare("INSERT INTO customer_tenants(id,business_name,business_type,contact_email,contact_phone,timezone,locale) VALUES(?,?,?,?,?,?,?)").bind(tid,n,type,email,phone||null,str(b?.timezone,80)||"Asia/Kolkata",str(b?.locale,20)||"en-IN"));
  sql.push(env.DB.prepare("INSERT INTO customer_memberships(id,tenant_id,user_id,role,status) VALUES(?,?,?,'business_owner','active')").bind(mid,tid,uid));
  if(/clinic|health/i.test(type)) sql.push(env.DB.prepare("INSERT INTO customer_purchased_agents(tenant_id,agent_slug,display_name,status) VALUES(?,?,?,'pending_setup')").bind(tid,"clinic-ai-agent","Clinic AI Agent"));
  await env.DB.batch(sql);return out({tenantId:tid,created:true},201);
 }
 if(!path.startsWith("/api/customer/"))return null;
 if(path==="/api/customer/auth/session"&&method==="GET"){
  const c=await claimsFor(req,env);if(!c)return err("UNAUTHENTICATED","Firebase session is invalid or expired.",401);
  const user=await env.DB.prepare("SELECT id FROM customer_users WHERE firebase_uid=?").bind(c.sub).first<{id:string}>();if(!user)return out({authenticated:true,onboarded:false,tenants:[]});
  const rows=await env.DB.prepare("SELECT t.id AS tenantId,t.business_name AS businessName,m.role FROM customer_memberships m JOIN customer_tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.status='active' AND t.status='active'").bind(user.id).all();return out({authenticated:true,onboarded:rows.results.length>0,tenants:rows.results});
 }
 const p=await principal(req,env);if(!p)return err("WORKSPACE_AUTH_REQUIRED","Sign in and select an active workspace.",401);
 const allowed=(permission:string)=>perms[p.role].includes(permission);
 const integrationResponse=await handleRestaurantIntegrationRoutes(req,env,p,allowed("agents:read"),allowed("agents:configure"));
 if(integrationResponse)return integrationResponse;
 const woocommerceResponse=await handleWooCommerceRoutes(req,env,p,allowed("agents:read"),allowed("agents:configure"));
 if(woocommerceResponse)return woocommerceResponse;
 const ecommerceResponse=await handleEcommerceRoutes(req,env,p,allowed("agents:read"),allowed("agents:configure"));
 if(ecommerceResponse)return ecommerceResponse;
 const viewingResponse=await handleRealEstateViewingRoutes(req,env.DB,p,allowed("agents:read"),allowed("agents:configure"));
 if(viewingResponse)return viewingResponse;
 const localBookingResponse=await handleLocalBusinessBookingRoutes(req,env.DB,p,allowed("agents:read"),allowed("agents:configure"));
 if(localBookingResponse)return localBookingResponse;
 const restaurantResponse=await handleRestaurantReservationRoutes(req,env.DB,p,allowed("agents:read"),allowed("agents:configure"));
 if(restaurantResponse)return restaurantResponse;
 if(path==="/api/customer/restaurant/agent-requests"&&method==="POST"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Only authorised workspace members can submit restaurant agent requests.",403);
  const assigned=await env.DB.prepare("SELECT 1 FROM customer_purchased_agents WHERE tenant_id=? AND agent_slug='restaurant-agent' AND status IN ('active','pending_setup')").bind(p.tenantId).first();
  if(!assigned)return err("AGENT_NOT_ASSIGNED","Restaurant Agent is not assigned to this workspace.",404);
  const config=await env.DB.prepare("SELECT tenant_enabled AS enabled,human_handoff_enabled AS handoff FROM customer_agent_configs WHERE tenant_id=? AND agent_slug='restaurant-agent'").bind(p.tenantId).first<{enabled:number;handoff:number}>();
  if(!config||config.enabled!==1)return err("AGENT_DISABLED","Restaurant Agent is not enabled for this workspace.",409);
  if(config.handoff!==1)return err("HANDOFF_DISABLED","Restaurant Agent staff handoff must be enabled before accepting requests.",409);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const requestType=str(body?.requestType,32),conversationId=str(body?.conversationId,120),idempotencyKey=str(body?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!body||Object.keys(body).some(k=>!["requestType","conversationId","payload","idempotencyKey","handoffReason"].includes(k))||!["reservation_request","catering_request"].includes(requestType)||!conversationId||!body.payload||typeof body.payload!=="object"||Array.isArray(body.payload)||idempotencyKey.length<8)return err("VALIDATION_ERROR","A supported restaurant request type, conversation ID, payload and idempotency key (8+ characters) are required.",400);
  const role:AgentRole=p.role==="business_owner"||p.role==="workspace_admin"||p.role==="manager"?"business_owner":p.role==="staff"?"staff":"public_visitor";
  const base=createOperationalAgentDefinitions().find(x=>x.id==="restaurant-agent");
  if(!base)return err("AGENT_DEFINITION_MISSING","Restaurant Agent definition is unavailable.",503);
  const agent:AgentDefinition={...base,enabled:true,allowedRoles:[role]};
  const session:AgentSession={sessionId:id("sess"),tenantId:p.tenantId,agentId:agent.id,principal:{userId:p.userId,tenantId:p.tenantId,role,authenticated:true},channel:"api",correlationId:id("corr")};
  try{
   const workflow=createMarketplaceVerticalWorkflowService(env.DB);
   const result=await workflow.execute({mode:"request",session,agent,conversationId,requestType:requestType as "reservation_request"|"catering_request",payload:body.payload as Record<string,unknown>,idempotencyKey,handoffReason:str(body.handoffReason,500)||undefined});
   const requestResult=result as Extract<import("../../agent-runtime/src/vertical-workflows.js").VerticalWorkflowResult,{mode:"request"}>;
   await audit(env,p,"restaurant.agent_request.accepted","restaurant_agent_request",requestResult.request.id);
   return out({accepted:true,vertical:"restaurant",request:requestResult.request,handoffId:requestResult.handoffId,bookingConfirmed:false,externalActionTaken:false},requestResult.request.created?201:200);
  }catch(cause){
   const code=cause instanceof Error?cause.message:"RESTAURANT_AGENT_REQUEST_FAILED";
   const known=["REQUEST_TYPE_NOT_ALLOWED_FOR_VERTICAL","REQUEST_FIELD_NOT_ALLOWED","REQUEST_FIELD_TYPE_INVALID","REQUEST_FIELD_LENGTH_INVALID","REQUEST_DETAILS_REQUIRED","IDEMPOTENCY_KEY_INVALID","AGENT_NOT_ENABLED_FOR_SESSION","AGENT_ROLE_NOT_ALLOWED","VERIFIED_TENANT_CONTEXT_REQUIRED","CONVERSATION_ID_INVALID"];
   return err(known.includes(code)?"VALIDATION_ERROR":"RESTAURANT_AGENT_WORKFLOW_FAILED",known.includes(code)?"Restaurant request details or runtime permissions are invalid.":"Restaurant request could not be safely handed to workspace staff.",known.includes(code)?400:503);
  }
 }

 if(path==="/api/customer/profile"&&method==="GET"){if(!allowed("profile:read"))return err("FORBIDDEN","Profile read is not allowed.",403);const profile=await env.DB.prepare("SELECT id AS tenantId,business_name AS businessName,business_type AS businessType,contact_email AS contactEmail,contact_phone AS contactPhone,timezone,locale,created_at AS createdAt,updated_at AS updatedAt FROM customer_tenants WHERE id=?").bind(p.tenantId).first();return out({profile})}
 if(path==="/api/customer/profile"&&method==="PATCH"){if(!allowed("profile:write"))return err("FORBIDDEN","Profile update is not allowed.",403);const b=await req.json().catch(()=>null) as Record<string,unknown>|null,n=str(b?.businessName,140),t=str(b?.businessType,80),e=str(b?.contactEmail,180).toLowerCase(),ph=str(b?.contactPhone,30),tz=str(b?.timezone,80),loc=str(b?.locale,20);if(n.length<2||!t||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)||(ph&&!/^\+?[0-9 ()-]{7,20}$/.test(ph))||!tz||!loc)return err("VALIDATION_ERROR","Profile fields are invalid.",400);await env.DB.prepare("UPDATE customer_tenants SET business_name=?,business_type=?,contact_email=?,contact_phone=?,timezone=?,locale=?,updated_at=? WHERE id=?").bind(n,t,e,ph||null,tz,loc,new Date().toISOString(),p.tenantId).run();await audit(env,p,"profile.updated","business_profile",p.tenantId);return out({updated:true})}
 if(path==="/api/customer/agents"&&method==="GET"){if(!allowed("agents:read"))return err("FORBIDDEN","Agent access denied.",403);const agents=await env.DB.prepare("SELECT agent_slug AS agentId,agent_version AS agentVersion,display_name AS displayName,status,assigned_at AS assignedAt FROM customer_purchased_agents WHERE tenant_id=?").bind(p.tenantId).all();return out({agents:agents.results})}
 const cm=path.match(/^\/api\/customer\/agents\/([a-z0-9-]+)\/config$/);
 if(cm&&method==="GET"){if(!allowed("agents:read"))return err("FORBIDDEN","Agent access denied.",403);const configuration=await env.DB.prepare("SELECT agent_slug AS agentId,enabled_capabilities_json AS enabledCapabilities,human_handoff_enabled AS humanHandoffEnabled,tenant_enabled AS tenantEnabled,updated_at AS updatedAt FROM customer_agent_configs WHERE tenant_id=? AND agent_slug=?").bind(p.tenantId,cm[1]).first();return out({configuration:configuration||null})}
 if(cm&&method==="PATCH"){if(!allowed("agents:configure"))return err("FORBIDDEN","Agent configuration denied.",403);const b=await req.json().catch(()=>null) as Record<string,unknown>|null,assigned=await env.DB.prepare("SELECT 1 FROM customer_purchased_agents WHERE tenant_id=? AND agent_slug=?").bind(p.tenantId,cm[1]).first();if(!assigned)return err("AGENT_NOT_ASSIGNED","Agent is not assigned to this workspace.",404);if(!b||Object.keys(b).some(k=>!["enabledCapabilities","humanHandoffEnabled","tenantEnabled"].includes(k))||(b.enabledCapabilities!==undefined&&(!Array.isArray(b.enabledCapabilities)||b.enabledCapabilities.length>40||b.enabledCapabilities.some(x=>typeof x!=="string"||x.length>80)))||(b.humanHandoffEnabled!==undefined&&typeof b.humanHandoffEnabled!=="boolean")||(b.tenantEnabled!==undefined&&typeof b.tenantEnabled!=="boolean"))return err("VALIDATION_ERROR","Only a bounded capability list and boolean handoff/tenantEnabled settings are accepted.",400);const previous=await env.DB.prepare("SELECT enabled_capabilities_json AS caps,human_handoff_enabled AS handoff,tenant_enabled AS enabled FROM customer_agent_configs WHERE tenant_id=? AND agent_slug=?").bind(p.tenantId,cm[1]).first<{caps:string;handoff:number;enabled:number}>();let previousCaps:string[]=[];try{const parsed=JSON.parse(previous?.caps||"[]");if(Array.isArray(parsed))previousCaps=parsed.filter((x):x is string=>typeof x==="string")}catch{}const caps=b.enabledCapabilities===undefined?previousCaps:[...new Set(b.enabledCapabilities as string[])];const handoff=b.humanHandoffEnabled===undefined?(previous?.handoff??1):(b.humanHandoffEnabled?1:0);const enabled=b.tenantEnabled===undefined?(previous?.enabled??0):(b.tenantEnabled?1:0);await env.DB.prepare("INSERT INTO customer_agent_configs(tenant_id,agent_slug,enabled_capabilities_json,human_handoff_enabled,tenant_enabled,updated_by) VALUES(?,?,?,?,?,?) ON CONFLICT(tenant_id,agent_slug) DO UPDATE SET enabled_capabilities_json=excluded.enabled_capabilities_json,human_handoff_enabled=excluded.human_handoff_enabled,tenant_enabled=excluded.tenant_enabled,updated_by=excluded.updated_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(p.tenantId,cm[1],JSON.stringify(caps),handoff,enabled,p.userId).run();await audit(env,p,"agent.config.updated","agent",cm[1]);return out({updated:true})}

 if(path==="/api/customer/agent-drafts"&&method==="GET"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Agent draft access denied.",403);
  const rows=await env.DB.prepare("SELECT id,version,status,business_name AS businessName,business_goal AS businessGoal,created_at AS createdAt,updated_at AS updatedAt FROM customer_agent_drafts WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 50").bind(p.tenantId).all();
  return out({drafts:rows.results});
 }
 if(path==="/api/customer/agent-drafts"&&method==="POST"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Custom agent configuration is not allowed.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const checked=validateAgentDraft(body?.draft);
  if(!checked.ok)return err("INVALID_AGENT_DRAFT","Draft fields are invalid, exceed limits or contain unsupported sensitive/credential fields.",400);
  const serialised=JSON.stringify(checked.draft);
  if(serialised.length>12000)return err("DRAFT_TOO_LARGE","Custom agent draft exceeds the size limit.",413);
  const draftId=id("agd");
  await env.DB.batch([
   env.DB.prepare("INSERT INTO customer_agent_drafts(id,tenant_id,created_by,business_name,business_goal,draft_json) VALUES(?,?,?,?,?,?)").bind(draftId,p.tenantId,p.userId,checked.draft.businessName,checked.draft.businessGoal,serialised),
   env.DB.prepare("INSERT INTO customer_agent_draft_audit(id,tenant_id,draft_id,actor_user_id,action,version) VALUES(?,?,?,?,?,1)").bind(id("ada"),p.tenantId,draftId,p.userId,"created"),
   auditStatement(env,p,"agent.draft.created","agent_draft",draftId),
  ]);
  return out({created:true,draftId,version:1,status:"draft"},201);
 }
 const draftMatch=path.match(/^\/api\/customer\/agent-drafts\/([A-Za-z0-9_-]{1,100})$/);
 if(draftMatch&&method==="GET"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Agent draft access denied.",403);
  const row=await env.DB.prepare("SELECT id,version,status,business_name AS businessName,business_goal AS businessGoal,draft_json AS draft,created_at AS createdAt,updated_at AS updatedAt FROM customer_agent_drafts WHERE tenant_id=? AND id=?").bind(p.tenantId,draftMatch[1]).first<Record<string,unknown>>();
  if(!row)return err("DRAFT_NOT_FOUND","Custom agent draft not found in this workspace.",404);
  try{row.draft=JSON.parse(String(row.draft))}catch{return err("DRAFT_CORRUPT","Saved draft could not be read.",500)}
  return out({draft:row});
 }
 if(draftMatch&&method==="PATCH"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Custom agent configuration is not allowed.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const checked=validateAgentDraft(body?.draft),expectedVersion=Number(body?.expectedVersion);
  if(!checked.ok||!Number.isSafeInteger(expectedVersion)||expectedVersion<1)return err("VALIDATION_ERROR","A valid draft and expectedVersion are required.",400);
  const current=await env.DB.prepare("SELECT version,status FROM customer_agent_drafts WHERE tenant_id=? AND id=?").bind(p.tenantId,draftMatch[1]).first<{version:number;status:string}>();
  if(!current)return err("DRAFT_NOT_FOUND","Custom agent draft not found in this workspace.",404);
  if(current.version!==expectedVersion)return err("VERSION_CONFLICT","Draft changed. Reload it before saving.",409);
  if(current.status!=="draft")return err("DRAFT_LOCKED","Only drafts in draft status can be edited.",409);
  const serialised=JSON.stringify(checked.draft);
  if(serialised.length>12000)return err("DRAFT_TOO_LARGE","Custom agent draft exceeds the size limit.",413);
  const nextVersion=current.version+1;
  const update=await env.DB.prepare("UPDATE customer_agent_drafts SET version=?,business_name=?,business_goal=?,draft_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND version=? AND status='draft'").bind(nextVersion,checked.draft.businessName,checked.draft.businessGoal,serialised,p.tenantId,draftMatch[1],expectedVersion).run();
  if(!update.meta.changes)return err("VERSION_CONFLICT","Draft changed. Reload it before saving.",409);
  await env.DB.batch([
   env.DB.prepare("INSERT INTO customer_agent_draft_audit(id,tenant_id,draft_id,actor_user_id,action,version) VALUES(?,?,?,?,?,?)").bind(id("ada"),p.tenantId,draftMatch[1],p.userId,"updated",nextVersion),
   auditStatement(env,p,"agent.draft.updated","agent_draft",draftMatch[1]),
  ]);
  return out({updated:true,draftId:draftMatch[1],version:nextVersion,status:"draft"});
 }
 const reviewMatch=path.match(/^\/api\/customer\/agent-drafts\/([A-Za-z0-9_-]{1,100})\/review$/);
 if(reviewMatch&&method==="POST"){
  if(!["business_owner","workspace_admin"].includes(p.role))return err("FORBIDDEN","Only a workspace owner or admin can request platform review.",403);
  const changed=await env.DB.prepare("UPDATE customer_agent_drafts SET status='review_requested',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='draft'").bind(p.tenantId,reviewMatch[1]).run();
  if(!changed.meta.changes)return err("DRAFT_NOT_REVIEWABLE","Draft was not found or is no longer editable.",409);
  const row=await env.DB.prepare("SELECT version FROM customer_agent_drafts WHERE tenant_id=? AND id=?").bind(p.tenantId,reviewMatch[1]).first<{version:number}>();
  await env.DB.batch([
   env.DB.prepare("INSERT INTO customer_agent_draft_audit(id,tenant_id,draft_id,actor_user_id,action,version) VALUES(?,?,?,?,?,?)").bind(id("ada"),p.tenantId,reviewMatch[1],p.userId,"review_requested",row?.version||1),
   auditStatement(env,p,"agent.draft.review_requested","agent_draft",reviewMatch[1]),
  ]);
  return out({submittedForReview:true,status:"review_requested"});
 }

 const agentWorkflowMatch=path.match(/^\/api\/customer\/agent-workflows\/([a-z0-9-]+)\/requests$/);
 if(agentWorkflowMatch&&method==="POST"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Only authorised workspace members can submit agent workflow requests.",403);
  const agentSlug=agentWorkflowMatch[1];
  const definition=createOperationalAgentDefinitions().find(item=>item.id===agentSlug&&item.vertical!=="clinic");
  if(!definition)return err("AGENT_NOT_FOUND","This operational agent workflow is not available here.",404);
  const config=await env.DB.prepare(
   "SELECT p.status,c.tenant_enabled AS tenantEnabled,c.human_handoff_enabled AS handoffEnabled FROM customer_purchased_agents p LEFT JOIN customer_agent_configs c ON c.tenant_id=p.tenant_id AND c.agent_slug=p.agent_slug WHERE p.tenant_id=? AND p.agent_slug=? LIMIT 1",
  ).bind(p.tenantId,agentSlug).first<{status:string;tenantEnabled:number|null;handoffEnabled:number|null}>();
  if(!config||config.status!=="active"||config.tenantEnabled!==1)return err("AGENT_NOT_ENABLED","This agent must be assigned, activated and enabled for this workspace before it can accept requests.",409);
  if(config.handoffEnabled!==1)return err("HANDOFF_DISABLED","Human handoff must remain enabled for request workflows.",409);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body||Object.keys(body).some(key=>!["requestType","payload","idempotencyKey"].includes(key))||!body.payload||typeof body.payload!=="object"||Array.isArray(body.payload))return err("VALIDATION_ERROR","Provide only requestType, payload and idempotencyKey.",400);
  const requestType=str(body.requestType,32),idempotencyKey=str(body.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(idempotencyKey.length<8)return err("IDEMPOTENCY_KEY_REQUIRED","Provide an Idempotency-Key of at least 8 characters so retries cannot create duplicate requests.",400);
  const role:AgentRole=p.role==="business_owner"?"business_owner":"staff";
  const agent=Object.freeze({...definition,enabled:true});
  const session:AgentSession=Object.freeze({
   sessionId:id("session"),tenantId:p.tenantId,agentId:agent.id,
   principal:Object.freeze({userId:p.userId,tenantId:p.tenantId,role,authenticated:true}),
   channel:"api",correlationId:id("corr"),
  });
  try{
   const service=createMarketplaceVerticalWorkflowService(env.DB);
   const result=await service.execute({
    mode:"request",session,agent,conversationId:id("conversation"),
    requestType:requestType as import("../../agent-runtime/src/vertical-workflows.js").VerticalRequestType,
    payload:body.payload as Record<string,unknown>,idempotencyKey,
   });
   if(result.mode!=="request")return err("WORKFLOW_RESULT_INVALID","The request workflow did not return a request receipt.",500);
   const requestResult=result as Extract<import("../../agent-runtime/src/vertical-workflows.js").VerticalWorkflowResult,{mode:"request"}>;
   if(requestResult.request.created)await audit(env,p,"agent.workflow.request_received","vertical_request",requestResult.request.id);
   return out({created:requestResult.request.created,requestId:requestResult.request.id,status:requestResult.request.status,handoffId:requestResult.handoffId,externalActionTaken:false},requestResult.request.created?201:200);
  }catch(cause){
   const code=cause instanceof Error?cause.message:"";
   if(["REQUEST_TYPE_NOT_ALLOWED_FOR_VERTICAL","REQUEST_FIELD_NOT_ALLOWED","REQUEST_FIELD_TYPE_INVALID","REQUEST_FIELD_LENGTH_INVALID","REQUEST_DETAILS_REQUIRED","IDEMPOTENCY_KEY_INVALID"].includes(code))return err("VALIDATION_ERROR","The request type or fields are not allowed for this agent.",400);
   return err("AGENT_WORKFLOW_FAILED","The request could not be safely stored and handed to staff. Please retry with the same idempotency key.",500);
  }
 }


 const agentLookupMatch=path.match(/^\/api\/customer\/agent-workflows\/([a-z0-9-]+)\/lookup$/);
 if(agentLookupMatch&&method==="POST"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Agent lookup access denied.",403);
  const agentSlug=agentLookupMatch[1];
  const definition=createOperationalAgentDefinitions().find(item=>item.id===agentSlug&&item.vertical!=="clinic");
  if(!definition)return err("AGENT_NOT_FOUND","This operational agent lookup is not available here.",404);
  const config=await env.DB.prepare("SELECT p.status,c.tenant_enabled AS tenantEnabled FROM customer_purchased_agents p LEFT JOIN customer_agent_configs c ON c.tenant_id=p.tenant_id AND c.agent_slug=p.agent_slug WHERE p.tenant_id=? AND p.agent_slug=? LIMIT 1")
   .bind(p.tenantId,agentSlug).first<{status:string;tenantEnabled:number|null}>();
  if(!config||config.status!=="active"||config.tenantEnabled!==1)return err("AGENT_NOT_ENABLED","This agent must be assigned, activated and enabled for this workspace before lookup.",409);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,query=str(body?.query,500);
  if(!body||Object.keys(body).some(key=>key!=="query")||query.length<2)return err("VALIDATION_ERROR","A lookup query of 2 to 500 characters is required.",400);
  const role:AgentRole=p.role==="business_owner"?"business_owner":"staff";
  const agent=Object.freeze({...definition,enabled:true});
  const session:AgentSession=Object.freeze({sessionId:id("session"),tenantId:p.tenantId,agentId:agent.id,principal:Object.freeze({userId:p.userId,tenantId:p.tenantId,role,authenticated:true}),channel:"api",correlationId:id("corr")});
  try{
   const result=await createMarketplaceVerticalWorkflowService(env.DB).execute({mode:"lookup",session,agent,conversationId:id("conversation"),query});
   if(result.mode!=="lookup")return err("LOOKUP_RESULT_INVALID","The agent lookup returned an unexpected result.",500);
   return out({summary:result.summary,sources:result.sources,observedAt:result.observedAt||null,tenantCatalogOnly:true,providerConnected:false});
  }catch{return err("AGENT_LOOKUP_FAILED","The tenant catalog lookup could not be completed.",500)}
 }

 const catalogPath="/api/customer/vertical-catalog";
 if(path===catalogPath&&method==="GET"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Catalog access denied.",403);
  const vertical=str(u.searchParams.get("vertical"),24);
  if(vertical&&!["real_estate","restaurant","ecommerce","local_services"].includes(vertical))return err("INVALID_VERTICAL","Choose a supported catalog vertical.",400);
  const rows=vertical
   ? await env.DB.prepare("SELECT id,vertical,record_type AS recordType,record_json AS record,status,updated_at AS updatedAt FROM customer_vertical_catalog_records WHERE tenant_id=? AND vertical=? ORDER BY updated_at DESC LIMIT 100").bind(p.tenantId,vertical).all()
   : await env.DB.prepare("SELECT id,vertical,record_type AS recordType,record_json AS record,status,updated_at AS updatedAt FROM customer_vertical_catalog_records WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 100").bind(p.tenantId).all();
  return out({records:rows.results.map((row:any)=>({...row,record:(()=>{try{return JSON.parse(row.record)}catch{return {}}})()})),providerConnected:false});
 }
 if(path===catalogPath&&method==="POST"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Catalog configuration denied.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const vertical=str(body?.vertical,24),recordType=str(body?.recordType,30),record=body?.record;
  const typeMap:Record<string,string[]>={real_estate:["property","business_policy"],restaurant:["menu_item","business_policy"],ecommerce:["product","business_policy"],local_services:["service","business_policy"]};
  if(!body||!Object.hasOwn(typeMap,vertical)||!typeMap[vertical].includes(recordType)||!record||typeof record!=="object"||Array.isArray(record))return err("VALIDATION_ERROR","A supported vertical, record type and record object are required.",400);
  const fields=["name","title","description","location","propertyType","priceLabel","category","serviceArea","hours","policy","features","statusLabel"];
  const raw=record as Record<string,unknown>;
  if(Object.keys(raw).some(key=>!fields.includes(key))||Object.keys(raw).length===0)return err("VALIDATION_ERROR","Catalog record contains unsupported fields.",400);
  const clean:Record<string,unknown>={};
  for(const [key,value] of Object.entries(raw)){
   if(typeof value==="string"&&value.trim()&&value.length<=300)clean[key]=value.trim();
   else if(key==="features"&&Array.isArray(value)&&value.length<=12&&value.every(item=>typeof item==="string"&&item.trim().length<=100))clean[key]=value.map(item=>(item as string).trim());
   else return err("VALIDATION_ERROR","Catalog values must be bounded plain text.",400);
  }
  if(!clean.name&&!clean.title&&!clean.policy&&!clean.description)return err("VALIDATION_ERROR","A name, title, policy or description is required.",400);
  const serialised=JSON.stringify(clean);if(serialised.length>6000)return err("PAYLOAD_TOO_LARGE","Catalog record exceeds the size limit.",413);
  const recordId=id("vcat");
  await env.DB.batch([
   env.DB.prepare("INSERT INTO customer_vertical_catalog_records(id,tenant_id,vertical,record_type,record_json,created_by) VALUES(?,?,?,?,?,?)").bind(recordId,p.tenantId,vertical,recordType,serialised,p.userId),
   auditStatement(env,p,"vertical.catalog.record_created","vertical_catalog",recordId),
  ]);
  return out({created:true,recordId,providerConnected:false,liveAvailabilityVerified:false},201);
 }
 const catalogRecordMatch=path.match(/^\/api\/customer\/vertical-catalog\/([A-Za-z0-9_-]{1,100})$/);
 if(catalogRecordMatch&&method==="PATCH"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Catalog configuration denied.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body||Object.keys(body).some(key=>key!=="status")||!["active","archived"].includes(String(body.status)))return err("VALIDATION_ERROR","Status must be active or archived.",400);
  const changed=await env.DB.prepare("UPDATE customer_vertical_catalog_records SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(body.status,p.tenantId,catalogRecordMatch[1]).run();
  if(!changed.meta.changes)return err("CATALOG_RECORD_NOT_FOUND","Catalog record was not found in this workspace.",404);
  await audit(env,p,"vertical.catalog.record_status_updated","vertical_catalog",catalogRecordMatch[1]);
  return out({updated:true,status:body.status});
 }

 
 const handoffCollection="/api/customer/agent-handoffs";
 if(path===handoffCollection&&method==="GET"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Staff handoff access denied.",403);
  const rows=await env.DB.prepare("SELECT h.id,h.request_id AS requestId,h.agent_id AS agentId,h.reason,h.status,h.decision,h.assigned_staff_id AS assignedStaffId,h.created_at AS createdAt,r.vertical,r.request_type AS requestType,r.payload_json AS payload,m.user_id AS assignedUserId,u.display_name AS assignedStaffName,u.email AS assignedStaffEmail FROM customer_agent_handoffs h JOIN customer_vertical_requests r ON r.tenant_id=h.tenant_id AND r.id=h.request_id LEFT JOIN customer_memberships m ON m.tenant_id=h.tenant_id AND m.id=h.assigned_staff_id LEFT JOIN customer_users u ON u.id=m.user_id WHERE h.tenant_id=? AND (? IN ('business_owner','workspace_admin','manager') OR h.assigned_staff_id=?) ORDER BY h.created_at DESC LIMIT 100").bind(p.tenantId,p.role,p.membershipId).all();
  const events=await env.DB.prepare("SELECT e.id,e.handoff_id AS handoffId,e.action,e.details,e.created_at AS createdAt,u.display_name AS actorName,u.email AS actorEmail FROM customer_agent_handoff_events e LEFT JOIN customer_users u ON u.id=e.actor_user_id WHERE e.tenant_id=? ORDER BY e.created_at ASC LIMIT 500").bind(p.tenantId).all();
  return out({handoffs:rows.results.map((row:any)=>({...row,payload:(()=>{try{return JSON.parse(row.payload)}catch{return {}}})(),events:events.results.filter((event:any)=>event.handoffId===row.id)}))});
 }
 const handoffMatch=path.match(new RegExp("^/api/customer/agent-handoffs/([A-Za-z0-9_-]{1,100})$"));
 if(handoffMatch&&method==="PATCH"){
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,action=str(body?.action,20);
  if(!body||Object.keys(body).some(key=>!["action","assignedStaffId"].includes(key))||!["assign","accept","reject"].includes(action))return err("VALIDATION_ERROR","Provide assign, accept or reject handoff action.",400);
  const handoff=await env.DB.prepare("SELECT id,request_id AS requestId,status,decision,assigned_staff_id AS assignedStaffId FROM customer_agent_handoffs WHERE tenant_id=? AND id=?").bind(p.tenantId,handoffMatch[1]).first<{id:string;requestId:string;status:string;decision:string;assignedStaffId:string|null}>();
  if(!handoff)return err("HANDOFF_NOT_FOUND","Staff handoff was not found in this workspace.",404);
  const manager=["business_owner","workspace_admin","manager"].includes(p.role);
  if(action==="assign"){
   if(!manager)return err("FORBIDDEN","Only workspace managers can assign staff handoffs.",403);
   if(handoff.status!=="open"||handoff.decision!=="pending")return err("HANDOFF_CLOSED","Only open handoffs can be assigned.",409);
   const staffId=body.assignedStaffId===null||body.assignedStaffId===""?null:str(body.assignedStaffId,100);
   if(body.assignedStaffId!==null&&body.assignedStaffId!==""&&!staffId)return err("VALIDATION_ERROR","A valid staff membership ID is required.",400);
   if(staffId){const member=await env.DB.prepare("SELECT id FROM customer_memberships WHERE tenant_id=? AND id=? AND status='active' AND role IN ('staff','manager')").bind(p.tenantId,staffId).first();if(!member)return err("STAFF_NOT_FOUND","Choose an active staff or manager in this workspace.",404);}
   await env.DB.prepare("UPDATE customer_agent_handoffs SET assigned_staff_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='open' AND decision='pending'").bind(staffId,p.tenantId,handoff.id).run();
   await env.DB.prepare("INSERT INTO customer_agent_handoff_events(id,tenant_id,handoff_id,actor_user_id,action,details) VALUES(?,?,?,?,?,?)").bind(id("hfe"),p.tenantId,handoff.id,p.userId,staffId?"assigned":"unassigned",staffId||"").run();
   await audit(env,p,staffId?"agent.handoff.assigned":"agent.handoff.unassigned","agent_handoff",handoff.id);
   return out({updated:true,handoffId:handoff.id,assignedStaffId:staffId});
  }
  if(!manager&&(p.role!=="staff"||handoff.assignedStaffId!==p.membershipId))return err("FORBIDDEN","Only the assigned staff member or a workspace manager can accept or reject this handoff.",403);
  if(handoff.status!=="open"||handoff.decision!=="pending")return err("HANDOFF_ALREADY_DECIDED","This handoff is already closed or decided.",409);
  if(action==="accept"){
   await env.DB.prepare("UPDATE customer_agent_handoffs SET status='accepted',decision='accepted',accepted_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='open' AND decision='pending'").bind(p.userId,p.tenantId,handoff.id).run();
   await env.DB.prepare("UPDATE customer_vertical_requests SET status='in_review',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='received'").bind(p.tenantId,handoff.requestId).run();
  }else{
   await env.DB.prepare("UPDATE customer_agent_handoffs SET status='cancelled',decision='rejected',accepted_by=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='open' AND decision='pending'").bind(p.tenantId,handoff.id).run();
   await env.DB.prepare("UPDATE customer_vertical_requests SET status='rejected',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status IN ('received','in_review')").bind(p.tenantId,handoff.requestId).run();
  }
  await env.DB.prepare("INSERT INTO customer_agent_handoff_events(id,tenant_id,handoff_id,actor_user_id,action,details) VALUES(?,?,?,?,?,?)").bind(id("hfe"),p.tenantId,handoff.id,p.userId,action==="accept"?"accepted":"rejected","").run();
  await audit(env,p,"agent.handoff."+action,"agent_handoff",handoff.id);
  return out({updated:true,handoffId:handoff.id,decision:action==="accept"?"accepted":"rejected",status:action==="accept"?"accepted":"cancelled"});
 }

const verticalRequests="/api/customer/vertical-requests";
 if(path===verticalRequests&&method==="GET"){
  if(!allowed("agents:read"))return err("FORBIDDEN","Vertical request access denied.",403);
  const rows=await env.DB.prepare("SELECT r.id,r.vertical,r.request_type AS requestType,r.payload_json AS payload,r.status,r.created_at AS createdAt,h.status AS handoffStatus,h.agent_id AS agentId,h.conversation_id AS conversationId FROM customer_vertical_requests r LEFT JOIN customer_agent_handoffs h ON h.tenant_id=r.tenant_id AND h.request_id=r.id WHERE r.tenant_id=? ORDER BY r.created_at DESC LIMIT 100").bind(p.tenantId).all();
  return out({requests:rows.results.map((row:any)=>({...row,payload:(()=>{try{return JSON.parse(row.payload)}catch{return {}}})()}))});
 }
 if(path===verticalRequests&&method==="POST"){
  if(!allowed("agents:configure"))return err("FORBIDDEN","Only authorised workspace members can create a vertical request.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const vertical=str(body?.vertical,24),requestType=str(body?.requestType,32);
  const allowedTypes:Record<string,string[]>={sales:["lead"],real_estate:["property_enquiry","viewing_request"],restaurant:["reservation_request","catering_request"],ecommerce:["order_support","return_request"],local_services:["service_enquiry","booking_request"]};
  if(!body||!Object.hasOwn(allowedTypes,vertical)||!allowedTypes[vertical].includes(requestType)||!body.payload||typeof body.payload!=="object"||Array.isArray(body.payload))return err("VALIDATION_ERROR","A supported vertical, request type and payload object are required.",400);
  const payload=body.payload as Record<string,unknown>,clean:Record<string,string>={};
  const permitted:Record<string,string[]>={sales:["name","contact","interest","budgetBand","timeline","notes"],real_estate:["transactionType","propertyType","location","budgetBand","bedrooms","moveTimeline","preferredVisit","notes"],restaurant:["partySize","preferredDate","preferredTime","menuInterest","specialRequest","contact"],ecommerce:["orderReference","supportReason","productReference","issueSummary","contact"],local_services:["serviceRequested","serviceLocation","preferredDate","preferredTime","customerQuestion","contact"]};
  const keys=Object.hasOwn(permitted,vertical)?permitted[vertical]:[];
  if(Object.keys(payload).some(k=>!keys.includes(k)))return err("VALIDATION_ERROR","Payload contains fields not allowed for this request type.",400);
  for(const key of keys){const value=payload[key];if(value===undefined||value===null||value==="")continue;if(typeof value!=="string"&&typeof value!=="number")return err("VALIDATION_ERROR","Request fields must be plain text or numbers.",400);const textValue=String(value).trim();if(textValue.length>500||/(password|secret|api.?key|token|card.?number|cvv|aadhaar|pan.?number|medical.?record)/i.test(key))return err("VALIDATION_ERROR","A request field is too long or not permitted.",400);clean[key]=textValue}
  if(!Object.keys(clean).length)return err("VALIDATION_ERROR","At least one request detail is required.",400);
  const serialised=JSON.stringify(clean);if(serialised.length>4000)return err("PAYLOAD_TOO_LARGE","Vertical request exceeds the size limit.",413);
  const requestId=id("vreq");
  await env.DB.prepare("INSERT INTO customer_vertical_requests(id,tenant_id,created_by,vertical,request_type,payload_json) VALUES(?,?,?,?,?,?)").bind(requestId,p.tenantId,p.userId,vertical,requestType,serialised).run();
  await audit(env,p,"vertical.request.created","vertical_request",requestId);
  return out({created:true,requestId,status:"received",externalActionTaken:false},201);
 }


 const verticalRequestMatch=path.match(/^\/api\/customer\/vertical-requests\/([A-Za-z0-9_-]{1,100})$/);
 if(verticalRequestMatch&&method==="PATCH"){
  if(!["business_owner","workspace_admin","manager"].includes(p.role))return err("FORBIDDEN","Only workspace managers can update request status.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(body?.status,20);
  if(!["in_review","resolved","rejected"].includes(status))return err("VALIDATION_ERROR","Status must be in_review, resolved or rejected.",400);
  const changed=await env.DB.prepare("UPDATE customer_vertical_requests SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status IN ('received','in_review')").bind(status,p.tenantId,verticalRequestMatch[1]).run();
  if(!changed.meta.changes)return err("REQUEST_NOT_FOUND_OR_CLOSED","Request was not found in this workspace or is already closed.",404);
  const handoffStatus=status==="in_review"?"accepted":status==="resolved"?"resolved":"cancelled";
  await env.DB.prepare("UPDATE customer_agent_handoffs SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND request_id=?").bind(handoffStatus,p.tenantId,verticalRequestMatch[1]).run();
  await audit(env,p,"vertical.request.status_updated","vertical_request",verticalRequestMatch[1]);
  return out({updated:true,status});
 }

 if(path==="/api/customer/knowledge"&&method==="GET"){if(!allowed("knowledge:read"))return err("FORBIDDEN","Knowledge access denied.",403);const docs=await env.DB.prepare("SELECT id,file_name AS fileName,collection_id AS collectionId,media_type AS mediaType,size_bytes AS sizeBytes,status,uploaded_at AS uploadedAt FROM customer_knowledge_documents WHERE tenant_id=? AND status!='deleted' ORDER BY uploaded_at DESC LIMIT 100").bind(p.tenantId).all();return out({documents:docs.results})}
 if(path==="/api/customer/knowledge"&&method==="POST"){if(!allowed("knowledge:write"))return err("FORBIDDEN","Knowledge upload denied.",403);const limits=await planEntitlements(env,p),maxDocuments=planLimit(limits,"knowledgeDocuments");if(maxDocuments!==null){const used=await env.DB.prepare("SELECT COUNT(*) AS total FROM customer_knowledge_documents WHERE tenant_id=? AND status!='deleted'").bind(p.tenantId).first<{total:number}>();if(Number(used?.total||0)>=maxDocuments)return err("PLAN_LIMIT_REACHED","This workspace has reached its plan knowledge-document limit. Upgrade the plan or remove an existing document.",429);}if(!env.KNOWLEDGE_BUCKET)return err("STORAGE_NOT_CONFIGURED","Secure R2 document storage is not configured. Upload is disabled.",503);const form=await req.formData().catch(()=>null),file=form?.get("file");if(!(file instanceof File))return err("FILE_REQUIRED","Choose a document.",400);if(!["application/pdf","text/plain","text/markdown","application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type)||file.size<1||file.size>10*1024*1024)return err("FILE_NOT_ALLOWED","Only PDF, TXT, MD or DOCX files up to 10 MB are allowed.",400);const did=id("doc"),key=`tenant/${p.tenantId}/knowledge/${did}`;await env.KNOWLEDGE_BUCKET.put(key,file.stream(),{httpMetadata:{contentType:file.type}});try{await env.DB.prepare("INSERT INTO customer_knowledge_documents(id,tenant_id,collection_id,file_name,object_key,media_type,size_bytes,uploaded_by) VALUES(?,?,?,?,?,?,?,?)").bind(did,p.tenantId,"default",file.name.replace(/[\r\n]/g,"").slice(0,180),key,file.type,file.size,p.userId).run()}catch(e){await env.KNOWLEDGE_BUCKET.delete(key);throw e}await audit(env,p,"knowledge.uploaded","document",did);return out({uploaded:true,documentId:did,status:"pending"},201)}
 const resolutionMatch=path.match(/^\/api\/customer\/conversations\/([A-Za-z0-9_-]{1,100})\/resolution$/);
 if(resolutionMatch&&method==="PATCH"){
  if(!["business_owner","workspace_admin","manager"].includes(p.role))return err("FORBIDDEN","Conversation resolution requires a workspace manager.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const resolution=str(body?.resolution,20);
  if(!["ai","human","unresolved"].includes(resolution))return err("VALIDATION_ERROR","Resolution must be ai, human or unresolved.",400);
  const exists=await env.DB.prepare("SELECT id FROM customer_conversations WHERE tenant_id=? AND id=?").bind(p.tenantId,resolutionMatch[1]).first();
  if(!exists)return err("CONVERSATION_NOT_FOUND","Conversation not found in this workspace.",404);
  const now=new Date().toISOString();
  await env.DB.prepare("UPDATE customer_conversations SET resolution_type=?,resolved_at=?,resolved_by=? WHERE tenant_id=? AND id=?")
   .bind(resolution,resolution==="unresolved"?null:now,resolution==="unresolved"?null:p.userId,p.tenantId,resolutionMatch[1]).run();
  await audit(env,p,"conversation.resolution_recorded","conversation",resolutionMatch[1]);
  return out({updated:true,resolution,resolvedAt:resolution==="unresolved"?null:now});
 }
 if(path==="/api/customer/conversations"&&method==="GET"){if(!allowed("conversations:read"))return err("FORBIDDEN","Conversation access denied.",403);const limit=Math.min(Math.max(Number(u.searchParams.get("limit")||50),1),100),rows=await env.DB.prepare("SELECT id,agent_slug AS agentId,channel,status,resolution_type AS resolutionType,resolved_at AS resolvedAt,participant_label AS participantLabel,started_at AS startedAt,last_message_at AS lastMessageAt FROM customer_conversations WHERE tenant_id=? ORDER BY last_message_at DESC LIMIT ?").bind(p.tenantId,limit).all();return out({conversations:rows.results})}
 if(path==="/api/customer/usage"&&method==="GET"){if(!allowed("usage:read"))return err("FORBIDDEN","Usage access denied.",403);const start=u.searchParams.get("start")||new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),1)).toISOString(),end=u.searchParams.get("end")||new Date().toISOString();const startMs=Date.parse(start),endMs=Date.parse(end);if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs>=endMs||endMs-startMs>366*86400000)return err("INVALID_PERIOD","Usage period must be valid and no longer than 366 days.",400);const agentFilter=str(u.searchParams.get("agent"),80)||null,providerFilter=str(u.searchParams.get("provider"),80)||null;const [usage,byAgent,byProvider,conversations]=await Promise.all([env.DB.prepare("SELECT COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS estimatedCostMinor,MIN(currency) AS currency,COUNT(DISTINCT agent_slug) AS activeAgents FROM customer_usage_ledger WHERE tenant_id=? AND occurred_at>=? AND occurred_at<? AND (? IS NULL OR agent_slug=?) AND (? IS NULL OR provider=?)").bind(p.tenantId,start,end,agentFilter,agentFilter,providerFilter,providerFilter).first(),env.DB.prepare("SELECT agent_slug AS agentId,COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE tenant_id=? AND occurred_at>=? AND occurred_at<? AND (? IS NULL OR agent_slug=?) AND (? IS NULL OR provider=?) GROUP BY agent_slug ORDER BY recordedCostMinor DESC LIMIT 50").bind(p.tenantId,start,end,agentFilter,agentFilter,providerFilter,providerFilter).all(),env.DB.prepare("SELECT provider,COUNT(*) AS requests,COALESCE(SUM(input_tokens),0) AS inputTokens,COALESCE(SUM(output_tokens),0) AS outputTokens,COALESCE(SUM(cost_minor),0) AS recordedCostMinor,MIN(currency) AS currency FROM customer_usage_ledger WHERE tenant_id=? AND occurred_at>=? AND occurred_at<? AND (? IS NULL OR agent_slug=?) AND (? IS NULL OR provider=?) GROUP BY provider ORDER BY requests DESC LIMIT 50").bind(p.tenantId,start,end,agentFilter,agentFilter,providerFilter,providerFilter).all(),env.DB.prepare("SELECT status,COUNT(*) AS conversations FROM customer_conversations WHERE tenant_id=? AND started_at>=? AND started_at<? GROUP BY status").bind(p.tenantId,start,end).all()]);const report={periodStart:start,periodEnd:end,filters:{agent:agentFilter,provider:providerFilter},usage,byAgent:byAgent.results,byProvider:byProvider.results,conversationStatuses:conversations.results,billingStatus:"recorded_usage_estimate_only",costNote:"Ledger cost is recorded estimate, not reconciled provider invoice or customer charge."};if(u.searchParams.get("format")==="csv"){const rows:string[][]=[["section","name","requests","inputTokens","outputTokens","recordedCostMinor","currency","status"]];for(const row of byAgent.results as Array<Record<string,unknown>>)rows.push(["agent",String(row.agentId??""),String(row.requests??""),String(row.inputTokens??""),String(row.outputTokens??""),String(row.recordedCostMinor??""),String(row.currency??""),""]);for(const row of byProvider.results as Array<Record<string,unknown>>)rows.push(["provider",String(row.provider??""),String(row.requests??""),String(row.inputTokens??""),String(row.outputTokens??""),String(row.recordedCostMinor??""),String(row.currency??""),""]);for(const row of conversations.results as Array<Record<string,unknown>>)rows.push(["conversation","","","","","","",String(row.status??"")+":"+String(row.conversations??"")]);const csv=rows.map(row=>row.map(csvCell).join(",")).join("\r\n");return new Response(csv,{status:200,headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="bishora-usage-report.csv"',"cache-control":"no-store","x-content-type-options":"nosniff"}})}return out(report)}
 if(path==="/api/customer/team/accept"&&method==="POST"){
  const c=await claimsFor(req,env);if(!c||c.email_verified!==true)return err("AUTH_REQUIRED","Verified sign-in is required.",401);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,token=str(b?.token,100);if(!/^[a-f0-9]{64}$/.test(token))return err("INVALID_INVITATION","Invitation token is invalid.",400);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
  const inv=await env.DB.prepare("SELECT id,tenant_id AS tenantId,email,role,expires_at AS expiresAt FROM customer_invitations WHERE token_hash=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(hash).first<{id:string;tenantId:string;email:string;role:Principal["role"];expiresAt:string}>();
  if(!inv||Date.parse(inv.expiresAt)<=Date.now()||inv.email.toLowerCase()!==c.email.toLowerCase())return err("INVITATION_INVALID_OR_EXPIRED","Invitation is expired, used or does not match this email.",410);
  const old=await env.DB.prepare("SELECT id FROM customer_users WHERE firebase_uid=?").bind(c.sub).first<{id:string}>(),uid=old?.id||id("usr");
  const userSql=old?env.DB.prepare("UPDATE customer_users SET email=?,display_name=?,email_verified=1 WHERE id=?").bind(c.email.toLowerCase(),str(c.name,100)||null,uid):env.DB.prepare("INSERT INTO customer_users(id,firebase_uid,email,display_name,email_verified) VALUES(?,?,?,?,1)").bind(uid,c.sub,c.email.toLowerCase(),str(c.name,100)||null);
  const memberSql=env.DB.prepare("INSERT INTO customer_memberships(id,tenant_id,user_id,role,status) VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,user_id) DO UPDATE SET role=excluded.role,status=excluded.status").bind(id("mem"),inv.tenantId,uid,inv.role,"active");
  const acceptSql=env.DB.prepare("UPDATE customer_invitations SET accepted_at=? WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?").bind(new Date().toISOString(),inv.id,new Date().toISOString());
  const result=await env.DB.batch([userSql,memberSql,acceptSql]);if(!result[2]?.meta.changes)return err("INVITATION_ALREADY_USED","Invitation has already been accepted.",409);
  return out({accepted:true,tenantId:inv.tenantId},201);
 }
 if(path==="/api/customer/team"&&method==="GET"){if(!allowed("team:read"))return err("FORBIDDEN","Team access denied.",403);const members=await env.DB.prepare("SELECT m.id,u.email,u.display_name AS displayName,m.role,m.status,m.created_at AS joinedAt FROM customer_memberships m JOIN customer_users u ON u.id=m.user_id WHERE m.tenant_id=? ORDER BY m.created_at").bind(p.tenantId).all();return out({members:members.results})}
 if(path==="/api/customer/team/invitations"&&method==="POST"){if(!allowed("team:manage"))return err("FORBIDDEN","Team management denied.",403);const limits=await planEntitlements(env,p),maxMembers=planLimit(limits,"teamMembers");if(maxMembers!==null){const used=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM customer_memberships WHERE tenant_id=? AND status='active')+(SELECT COUNT(*) FROM customer_invitations WHERE tenant_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?) AS total").bind(p.tenantId,p.tenantId,new Date().toISOString()).first<{total:number}>();if(Number(used?.total||0)>=maxMembers)return err("PLAN_LIMIT_REACHED","This workspace has reached its plan team-member limit. Upgrade the plan or revoke a pending invitation.",429);}const b=await req.json().catch(()=>null) as Record<string,unknown>|null,e=str(b?.email,180).toLowerCase(),r=str(b?.role,30);if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)||!["workspace_admin","manager","staff","viewer"].includes(r))return err("INVALID_INVITATION","Valid email and role are required.",400);const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join(""),digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join(""),iid=id("inv"),expires=new Date(Date.now()+604800000).toISOString();await env.DB.prepare("INSERT INTO customer_invitations(id,tenant_id,email,role,token_hash,expires_at,created_by) VALUES(?,?,?,?,?,?,?)").bind(iid,p.tenantId,e,r,hash,expires,p.userId).run();await audit(env,p,"team.invitation.created","invitation",iid);return out({invitationId:iid,email:e,role:r,expiresAt:expires,acceptanceToken:token,delivery:"manual_secure_delivery_required"},201)}
 const mm=path.match(/^\/api\/customer\/team\/([^/]+)$/);if(mm&&method==="PATCH"){if(!allowed("team:manage"))return err("FORBIDDEN","Team management denied.",403);const b=await req.json().catch(()=>null) as Record<string,unknown>|null,r=str(b?.role,30);if(!["workspace_admin","manager","staff","viewer"].includes(r))return err("INVALID_ROLE","Choose a valid role.",400);const q=await env.DB.prepare("UPDATE customer_memberships SET role=? WHERE id=? AND tenant_id=? AND role!='business_owner' AND status='active'").bind(r,mm[1],p.tenantId).run();if(!q.meta.changes)return err("MEMBER_NOT_FOUND","Active non-owner member not found.",404);await audit(env,p,"team.role.updated","membership",mm[1]);return out({updated:true})}
 return err("NOT_FOUND","Customer workspace route not found.",404);
}
