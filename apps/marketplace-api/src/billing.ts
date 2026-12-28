interface BillingEnv { DB: D1Database; FIREBASE_PROJECT_ID?: string; BILLING_INTERNAL_TOKEN?: string }
type BillingClaims = { aud:string; iss:string; sub:string; email:string; email_verified?:boolean; exp:number; iat:number; auth_time:number };
type BillingPrincipal = { userId:string; tenantId:string; role:string };
type PlanRow = { id:string; name:string; currency:string; amount_minor:number; billing_interval:string; entitlements_json:string; active:number };
let signingKeys: {keys:JsonWebKey[];until:number}|null=null;
const json = (data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const error = (code:string,message:string,status:number)=>json({error:{code,message}},status);
const makeId=(prefix:string)=>prefix+"_"+crypto.randomUUID().replace(/-/g,"");
function decode(value:string){const s=value.replace(/-/g,"+").replace(/_/g,"/");const b=atob(s+"=".repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function verifiedClaims(req:Request,env:BillingEnv):Promise<BillingClaims|null>{
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+([\w.-]+)$/i)?.[1],project=env.FIREBASE_PROJECT_ID?.trim();if(!token||!project)return null;
 const parts=token.split(".");if(parts.length!==3)return null;
 try{
  const h=JSON.parse(new TextDecoder().decode(decode(parts[0]))) as {alg?:string;kid?:string};
  const c=JSON.parse(new TextDecoder().decode(decode(parts[1]))) as BillingClaims,now=Math.floor(Date.now()/1000);
  if(h.alg!=="RS256"||!h.kid||c.aud!==project||c.iss!==`https://securetoken.google.com/${project}`||!c.sub||!c.email||c.email_verified!==true||c.exp<=now||c.iat>now+60||c.auth_time>now+60)return null;
  if(!signingKeys||signingKeys.until<Date.now()){const r=await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");if(!r.ok)return null;signingKeys={keys:(await r.json() as {keys:JsonWebKey[]}).keys,until:Date.now()+3600000}}
  const key=signingKeys.keys.find(k=>(k as JsonWebKey&{kid?:string}).kid===h.kid);if(!key)return null;
  const pk=await crypto.subtle.importKey("jwk",key,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",pk,decode(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]))?c:null;
 }catch{return null}
}
async function principal(req:Request,env:BillingEnv):Promise<BillingPrincipal|null>{
 const c=await verifiedClaims(req,env);if(!c)return null;
 const u=await env.DB.prepare("SELECT id FROM customer_users WHERE firebase_uid=?").bind(c.sub).first<{id:string}>();if(!u)return null;
 const tenantId=new URL(req.url).searchParams.get("tenantId")||req.headers.get("X-Bishora-Tenant")||"";
 if(!tenantId)return null;
 const m=await env.DB.prepare("SELECT m.id,m.tenant_id AS tenantId,m.role FROM customer_memberships m JOIN customer_tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.status='active' AND t.status='active'").bind(u.id,tenantId).first<{id:string;tenantId:string;role:string}>();
 return m?{userId:u.id,tenantId:m.tenantId,role:m.role}:null;
}
const canManage=(p:BillingPrincipal)=>["business_owner","workspace_admin"].includes(p.role);
async function audit(env:BillingEnv,p:BillingPrincipal,action:string,resource:string){await env.DB.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId("aud"),p.tenantId,p.userId,action,"billing",resource).run()}
function plan(row:PlanRow){let entitlements:Record<string,unknown>={};try{entitlements=JSON.parse(row.entitlements_json)}catch{}return{id:row.id,name:row.name,currency:row.currency,amountMinor:row.amount_minor,billingInterval:row.billing_interval,entitlements}}
export function nextBillingPeriod(start:Date,interval:string):string{
 const next=new Date(start);
 const originalDay=next.getUTCDate();
 const monthOffset=interval==="yearly"?0:1;
 const targetMonth=next.getUTCMonth()+monthOffset;
 const targetYear=next.getUTCFullYear()+(interval==="yearly"?1:0)+Math.floor(targetMonth/12);
 const normalizedMonth=((targetMonth%12)+12)%12;
 next.setUTCDate(1);
 next.setUTCFullYear(targetYear,normalizedMonth,1);
 const lastDay=new Date(Date.UTC(targetYear,normalizedMonth+1,0)).getUTCDate();
 next.setUTCDate(Math.min(originalDay,lastDay));
 return next.toISOString();
}

/**
 * Hourly, idempotent billing housekeeping. This does not charge cards or
 * renew paid subscriptions: it only expires elapsed trials, honours an
 * already-requested cancellation, and applies a previously scheduled
 * downgrade at its effective period boundary.
 */
export async function processBillingLifecycle(env:BillingEnv,now=new Date()):Promise<{schemaReady:boolean;expiredTrials:number;cancelledSubscriptions:number;appliedDowngrades:number}>{
 const stamp=now.toISOString();
 const schema=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='billing_plan_change_requests'").first<{name:string}>();
 if(!schema)return {schemaReady:false,expiredTrials:0,cancelledSubscriptions:0,appliedDowngrades:0};

 const cancellations=await env.DB.prepare("UPDATE platform_subscriptions SET status='cancelled',cancel_at_period_end=0,next_plan_id=NULL,updated_at=? WHERE status IN ('trialing','active','past_due','paused') AND cancel_at_period_end=1 AND COALESCE(current_period_end,ends_at,trial_ends_at)<=?")
  .bind(stamp,stamp).run();
 const trials=await env.DB.prepare("UPDATE platform_subscriptions SET status='expired',updated_at=? WHERE status='trialing' AND trial_ends_at IS NOT NULL AND trial_ends_at<=? AND cancel_at_period_end=0")
  .bind(stamp,stamp).run();

 const due=await env.DB.prepare("SELECT s.id AS subscriptionId,s.next_plan_id AS nextPlanId,s.current_period_end AS periodEnd,p.billing_interval AS billingInterval FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.next_plan_id WHERE s.next_plan_id IS NOT NULL AND s.status IN ('trialing','active','past_due') AND s.cancel_at_period_end=0 AND COALESCE(s.current_period_end,s.ends_at)<=? AND EXISTS (SELECT 1 FROM billing_plan_change_requests r WHERE r.subscription_id=s.id AND r.to_plan_id=s.next_plan_id AND r.change_type='downgrade' AND r.status IN ('requested','scheduled') AND r.effective_at<=?)")
  .bind(stamp,stamp).all<{subscriptionId:string;nextPlanId:string;periodEnd:string|null;billingInterval:string}>();
 let applied=0;
 for(const item of due.results){
  const previousPeriodEnd=item.periodEnd&&Number.isFinite(Date.parse(item.periodEnd))?new Date(item.periodEnd):now;
  const periodEnd=nextBillingPeriod(previousPeriodEnd,item.billingInterval);
  const periodStart=previousPeriodEnd.toISOString();
  const results=await env.DB.batch([
   env.DB.prepare("UPDATE platform_subscriptions SET plan_id=?,next_plan_id=NULL,current_period_start=?,current_period_end=?,ends_at=?,updated_at=? WHERE id=? AND next_plan_id=? AND cancel_at_period_end=0 AND status IN ('trialing','active','past_due') AND COALESCE(current_period_end,ends_at)<=?")
    .bind(item.nextPlanId,periodStart,periodEnd,periodEnd,stamp,item.subscriptionId,item.nextPlanId,stamp),
   env.DB.prepare("UPDATE billing_plan_change_requests SET status='applied' WHERE subscription_id=? AND to_plan_id=? AND change_type='downgrade' AND status IN ('requested','scheduled') AND effective_at<=? AND EXISTS (SELECT 1 FROM platform_subscriptions s WHERE s.id=? AND s.plan_id=? AND s.next_plan_id IS NULL)")
    .bind(item.subscriptionId,item.nextPlanId,stamp,item.subscriptionId,item.nextPlanId),
  ]);
  if(Number(results[0]?.meta?.changes||0)>0)applied+=1;
 }
 return {schemaReady:true,expiredTrials:Number(trials.meta.changes||0),cancelledSubscriptions:Number(cancellations.meta.changes||0),appliedDowngrades:applied};
}


async function internalAuthorized(req:Request,env:BillingEnv):Promise<boolean>{
 const expected=env.BILLING_INTERNAL_TOKEN?.trim()||"";
 const supplied=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]||"";
 if(expected.length<32||!supplied)return false;
 const [a,b]=await Promise.all([expected,supplied].map(v=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))));
 const x=new Uint8Array(a),y=new Uint8Array(b);let diff=x.length^y.length;
 for(let i=0;i<Math.max(x.length,y.length);i++)diff|=(x[i]||0)^(y[i]||0);
 return diff===0;
}

export async function handleInternalBillingUsage(req:Request,env:BillingEnv):Promise<Response|null>{
 const path=new URL(req.url).pathname;
 if(!path.startsWith("/api/internal/billing/usage/"))return null;
 if(req.method!=="POST")return error("METHOD_NOT_ALLOWED","Use POST for internal usage operations.",405);
 if(!await internalAuthorized(req,env))return error("INTERNAL_AUTH_REQUIRED","Trusted runtime credentials are required.",401);
 const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
 if(path==="/api/internal/billing/usage/reserve"){
  const tenantId=typeof body?.tenantId==="string"?body.tenantId.trim():"";
  const agentId=typeof body?.agentId==="string"?body.agentId.trim():"";
  const requestKey=typeof body?.requestId==="string"?body.requestId.trim():"";
  if(!tenantId||tenantId.length>120||!agentId||agentId.length>100||!requestKey||requestKey.length>160)return error("VALIDATION_ERROR","Tenant, agent and unique requestId are required.",400);
  const now=new Date(),stamp=now.toISOString(),periodStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString();
  const current=await env.DB.prepare("SELECT pl.entitlements_json AS entitlementsJson FROM platform_subscriptions s JOIN platform_plans pl ON pl.id=s.plan_id WHERE s.tenant_id=? AND s.status IN ('trialing','active','past_due') AND (s.ends_at IS NULL OR s.ends_at>?) ORDER BY s.updated_at DESC LIMIT 1").bind(tenantId,stamp).first<{entitlementsJson:string}>();
  const fallback=current?null:await env.DB.prepare("SELECT entitlements_json AS entitlementsJson FROM platform_plans WHERE id='plan_free_inr' AND active=1 LIMIT 1").first<{entitlementsJson:string}>();
  let quota:unknown;
  try{quota=JSON.parse((current||fallback)?.entitlementsJson||"{}").monthlyMessages}catch{return error("PLAN_QUOTA_NOT_CONFIGURED","Monthly message quota is not configured for this workspace.",503)}
  if(typeof quota!=="number"||!Number.isSafeInteger(quota)||quota<0)return error("PLAN_QUOTA_NOT_CONFIGURED","Monthly message quota is missing or invalid.",503);
  const reservationId=makeId("msgres");
  await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO billing_message_reservations(id,tenant_id,request_key,agent_id,period_start,status,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?)").bind(reservationId,tenantId,requestKey,agentId,periodStart,stamp,stamp),
   env.DB.prepare("INSERT INTO billing_message_usage(tenant_id,period_start,used_messages,reserved_messages,updated_at) SELECT ?,?,0,1,? WHERE ? > 0 AND EXISTS(SELECT 1 FROM billing_message_reservations WHERE id=? AND status='pending') ON CONFLICT(tenant_id,period_start) DO UPDATE SET reserved_messages=billing_message_usage.reserved_messages+1,updated_at=excluded.updated_at WHERE billing_message_usage.used_messages+billing_message_usage.reserved_messages < ?").bind(tenantId,periodStart,stamp,quota,reservationId,quota),
   env.DB.prepare("UPDATE billing_message_reservations SET status=CASE WHEN changes()=1 THEN 'reserved' ELSE 'denied' END,updated_at=? WHERE id=? AND status='pending'").bind(stamp,reservationId),
  ]);
  const saved=await env.DB.prepare("SELECT id,status,period_start AS periodStart FROM billing_message_reservations WHERE tenant_id=? AND request_key=?").bind(tenantId,requestKey).first<{id:string;status:string;periodStart:string}>();
  if(!saved)return error("USAGE_RESERVATION_FAILED","The quota reservation could not be persisted.",500);
  if(saved.status==="denied")return error("MONTHLY_MESSAGE_QUOTA_REACHED","This workspace has reached its monthly message limit.",429);
  if(saved.status!=="reserved"&&saved.status!=="committed")return error("USAGE_RESERVATION_PENDING","The usage reservation is not ready; retry with the same requestId.",409);
  const usage=await env.DB.prepare("SELECT used_messages AS used,reserved_messages AS reserved FROM billing_message_usage WHERE tenant_id=? AND period_start=?").bind(tenantId,saved.periodStart).first<{used:number;reserved:number}>();
  return json({reserved:true,reservationId:saved.id,periodStart:saved.periodStart,usedMessages:Number(usage?.used||0),reservedMessages:Number(usage?.reserved||0),monthlyLimit:quota},201);
 }
 if(path==="/api/internal/billing/usage/settle"){
  const reservationId=typeof body?.reservationId==="string"?body.reservationId.trim():"";
  const outcome=body?.outcome;
  if(!reservationId||reservationId.length>140||!(outcome==="commit"||outcome==="release"))return error("VALIDATION_ERROR","reservationId and commit/release outcome are required.",400);
  const stamp=new Date().toISOString(),status=outcome==="commit"?"committed":"released";
  const results=await env.DB.batch([
   env.DB.prepare("UPDATE billing_message_reservations SET status=?,updated_at=? WHERE id=? AND status='reserved'").bind(status,stamp,reservationId),
   env.DB.prepare("UPDATE billing_message_usage SET reserved_messages=MAX(0,reserved_messages-1),used_messages=used_messages+?,updated_at=? WHERE changes()=1 AND tenant_id=(SELECT tenant_id FROM billing_message_reservations WHERE id=? AND status=?) AND period_start=(SELECT period_start FROM billing_message_reservations WHERE id=? AND status=?)").bind(outcome==="commit"?1:0,stamp,reservationId,status,reservationId,status),
  ]);
  const saved=await env.DB.prepare("SELECT status FROM billing_message_reservations WHERE id=?").bind(reservationId).first<{status:string}>();
  if(!saved)return error("RESERVATION_NOT_FOUND","Usage reservation was not found.",404);
  return json({settled:Number(results[0]?.meta?.changes||0)===1,status:saved.status,alreadySettled:saved.status==="committed"||saved.status==="released"});
 }
 return error("NOT_FOUND","Internal usage route not found.",404);
}

export async function handleBilling(req:Request,env:BillingEnv):Promise<Response|null>{
 const u=new URL(req.url),path=u.pathname;if(!path.startsWith("/api/customer/billing/"))return null;
 const p=await principal(req,env);if(!p)return error("BILLING_AUTH_REQUIRED","Verified sign-in and an active workspace are required.",401);
 if(path==="/api/customer/billing/plans"&&req.method==="GET"){
  const rows=await env.DB.prepare("SELECT id,name,currency,amount_minor,billing_interval,entitlements_json,active FROM platform_plans WHERE active=1 ORDER BY amount_minor ASC,name ASC").all<PlanRow>();
  return json({plans:rows.results.map(plan)});
 }
 if(path==="/api/customer/billing/overview"&&req.method==="GET"){
  const quotaSchema=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='billing_message_usage'").first<{name:string}>();
  const [sub,inv,pay,changes,usageRow]=await Promise.all([
   env.DB.prepare("SELECT s.id,s.status,s.starts_at AS startsAt,s.ends_at AS endsAt,s.trial_ends_at AS trialEndsAt,s.current_period_start AS periodStart,s.current_period_end AS periodEnd,s.cancel_at_period_end AS cancelAtPeriodEnd,s.provider,p.name AS planName,p.amount_minor AS amountMinor,p.currency,p.billing_interval AS billingInterval,p.entitlements_json AS entitlementsJson FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.plan_id WHERE s.tenant_id=? ORDER BY s.created_at DESC LIMIT 1").bind(p.tenantId).first<Record<string,unknown>>(),
   env.DB.prepare("SELECT id,invoice_number AS invoiceNumber,status,currency,total_minor AS totalMinor,issued_at AS issuedAt,due_at AS dueAt,paid_at AS paidAt,created_at AS createdAt FROM billing_invoices WHERE tenant_id=? ORDER BY created_at DESC LIMIT 20").bind(p.tenantId).all(),
   env.DB.prepare("SELECT id,provider,amount_minor AS amountMinor,currency,status,failure_code AS failureCode,failure_message_safe AS failureMessage,created_at AS createdAt FROM billing_payment_attempts WHERE tenant_id=? ORDER BY created_at DESC LIMIT 20").bind(p.tenantId).all(),
   env.DB.prepare("SELECT id,change_type AS changeType,status,effective_at AS effectiveAt,created_at AS createdAt FROM billing_plan_change_requests WHERE tenant_id=? ORDER BY created_at DESC LIMIT 10").bind(p.tenantId).all(),
   quotaSchema?env.DB.prepare("SELECT used_messages AS usedMessages,reserved_messages AS reservedMessages,period_start AS periodStart,updated_at AS updatedAt FROM billing_message_usage WHERE tenant_id=? AND period_start=? LIMIT 1").bind(p.tenantId,new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),1)).toISOString()).first<{usedMessages:number;reservedMessages:number;periodStart:string;updatedAt:string}>():Promise.resolve(null)
  ]);
  let entitlements:Record<string,unknown>={};try{entitlements=JSON.parse(String(sub?.entitlementsJson||"{}"))}catch{}
  if(!sub||!["trialing","active","past_due"].includes(String(sub.status))){
   const freePlan=await env.DB.prepare("SELECT entitlements_json AS entitlementsJson FROM platform_plans WHERE id='plan_free_inr' AND active=1 LIMIT 1").first<{entitlementsJson:string}>();
   try{entitlements=JSON.parse(String(freePlan?.entitlementsJson||"{}"))}catch{entitlements={}}
  }
  const messageLimit=Number(entitlements.monthlyMessages||0);
  const usage=usageRow?{...usageRow,monthlyLimit:messageLimit,remainingMessages:Math.max(0,messageLimit-Number(usageRow.usedMessages||0)-Number(usageRow.reservedMessages||0))}:{usedMessages:0,reservedMessages:0,monthlyLimit:messageLimit,remainingMessages:messageLimit,periodStart:new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),1)).toISOString(),updatedAt:null};
  return json({subscription:sub?{...sub,entitlements}:null,usage,invoices:inv.results,payments:pay.results,planChanges:changes.results,paymentGateway:{configured:false,provider:null},note:"No payment gateway is configured. Amounts and records shown here are persisted billing records only."});
 }
 if(path==="/api/customer/billing/trial"&&req.method==="POST"){
  if(!canManage(p))return error("FORBIDDEN","Only the business owner or workspace admin can start a trial.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,planId=typeof body?.planId==="string"?body.planId:"plan_free_inr";
  const selected=await env.DB.prepare("SELECT id,name,currency,amount_minor,billing_interval,entitlements_json,active FROM platform_plans WHERE id=? AND active=1").bind(planId).first<PlanRow>();
  if(!selected)return error("PLAN_NOT_FOUND","Choose an active plan.",404);
  const existing=await env.DB.prepare("SELECT id,status FROM platform_subscriptions WHERE tenant_id=? AND status IN ('trialing','active','past_due','paused') LIMIT 1").bind(p.tenantId).first<{id:string;status:string}>();
  if(existing)return error("SUBSCRIPTION_EXISTS","This workspace already has a current subscription.",409);
  const prior=await env.DB.prepare("SELECT id FROM platform_subscriptions WHERE tenant_id=? AND trial_ends_at IS NOT NULL LIMIT 1").bind(p.tenantId).first();
  if(prior)return error("TRIAL_ALREADY_USED","A trial has already been used by this workspace.",409);
  let days=0;try{const e=JSON.parse(selected.entitlements_json) as Record<string,unknown>;if(Number.isInteger(e.trialDays))days=Math.min(Math.max(Number(e.trialDays),1),30)}catch{}
  if(days<1)return error("TRIAL_NOT_AVAILABLE","This plan does not include a configured trial.",409);
  const now=new Date(),start=now.toISOString(),end=new Date(now.getTime()+days*86400000).toISOString(),sid=makeId("sub");
  try {
   await env.DB.prepare("INSERT INTO platform_subscriptions(id,tenant_id,plan_id,status,starts_at,ends_at,trial_ends_at,current_period_start,current_period_end,provider,created_by,updated_by) VALUES(?,?,?,'trialing',?,?,?,?,?,'none',?,?)").bind(sid,p.tenantId,selected.id,start,end,end,start,end,p.userId,p.userId).run();
  } catch (cause) {
   const concurrentTrial=await env.DB.prepare("SELECT id FROM platform_subscriptions WHERE tenant_id=? AND trial_ends_at IS NOT NULL LIMIT 1").bind(p.tenantId).first();
   if(concurrentTrial)return error("TRIAL_ALREADY_USED","A trial has already been used by this workspace.",409);
   throw cause;
  }
  await audit(env,p,"billing.trial.started",sid);return json({started:true,subscriptionId:sid,status:"trialing",trialEndsAt:end,plan:plan(selected)},201);
 }
 if(path==="/api/customer/billing/checkout"&&req.method==="POST"){
  if(!canManage(p))return error("FORBIDDEN","Only the business owner or workspace admin can start checkout.",403);
  return error("PAYMENT_GATEWAY_NOT_CONFIGURED","Checkout is not available yet. Configure and approve a payment provider before accepting payments.",503);
 }
 if(path==="/api/customer/billing/change-plan"&&req.method==="POST"){
  if(!canManage(p))return error("FORBIDDEN","Only the business owner or workspace admin can request a plan change.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,planId=typeof body?.planId==="string"?body.planId:"";
  const sub=await env.DB.prepare("SELECT id,plan_id AS planId,current_period_end AS periodEnd,status FROM platform_subscriptions WHERE tenant_id=? AND status IN ('trialing','active','past_due') ORDER BY created_at DESC LIMIT 1").bind(p.tenantId).first<{id:string;planId:string;periodEnd:string|null;status:string}>();
  if(!sub)return error("SUBSCRIPTION_REQUIRED","Start a trial or activate a subscription before changing plans.",409);
  const target=await env.DB.prepare("SELECT id,name,currency,amount_minor,billing_interval,entitlements_json,active FROM platform_plans WHERE id=? AND active=1").bind(planId).first<PlanRow>();
  if(!target)return error("PLAN_NOT_FOUND","Choose an active plan.",404);if(target.id===sub.planId)return error("SAME_PLAN","This plan is already active.",409);
  const current=await env.DB.prepare("SELECT amount_minor FROM platform_plans WHERE id=?").bind(sub.planId).first<{amount_minor:number}>();
  const type=target.amount_minor>Number(current?.amount_minor||0)?"upgrade":"downgrade";
  const effective=type==="upgrade"?new Date().toISOString():(sub.periodEnd||new Date().toISOString());
  const changeId=makeId("chg");
  await env.DB.prepare("INSERT INTO billing_plan_change_requests(id,tenant_id,subscription_id,from_plan_id,to_plan_id,change_type,effective_at,status,requested_by) VALUES(?,?,?,?,?,?,?,'requested',?)").bind(changeId,p.tenantId,sub.id,sub.planId,target.id,type,effective,p.userId).run();
  if(type==="downgrade")await env.DB.prepare("UPDATE platform_subscriptions SET next_plan_id=?,cancel_at_period_end=0,updated_at=? WHERE id=?").bind(target.id,new Date().toISOString(),sub.id).run();
  await audit(env,p,"billing.plan_change.requested",changeId);
  return json({requested:true,changeId,changeType:type,effectiveAt:effective,requiresPayment:type==="upgrade",note:type==="upgrade"?"Upgrade is pending payment-provider setup and confirmation; current plan remains active.":"Downgrade is recorded for the current period end; no plan change is applied automatically yet."},201);
 }
 if(path==="/api/customer/billing/cancel"&&req.method==="POST"){
  if(!canManage(p))return error("FORBIDDEN","Only the business owner or workspace admin can change subscription cancellation.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,cancel=body?.cancelAtPeriodEnd;
  if(typeof cancel!=="boolean")return error("VALIDATION_ERROR","cancelAtPeriodEnd must be true or false.",400);
  const sub=await env.DB.prepare("SELECT id FROM platform_subscriptions WHERE tenant_id=? AND status IN ('trialing','active','past_due') ORDER BY created_at DESC LIMIT 1").bind(p.tenantId).first<{id:string}>();
  if(!sub)return error("SUBSCRIPTION_REQUIRED","No current subscription was found.",409);
  await env.DB.prepare("UPDATE platform_subscriptions SET cancel_at_period_end=?,updated_at=? WHERE id=?").bind(cancel?1:0,new Date().toISOString(),sub.id).run();
  await audit(env,p,cancel?"billing.cancel_scheduled":"billing.cancel_revoked",sub.id);return json({updated:true,cancelAtPeriodEnd:cancel,note:"Cancellation is recorded; access is not changed until a verified billing lifecycle event is processed."});
 }
 return error("NOT_FOUND","Billing route not found.",404);
}
