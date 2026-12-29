import { getClinicPhase10Analytics } from "./phase10-analytics";
type ClinicEnv = { DB: D1Database; PATIENT_RECORDS?: R2Bucket; FIREBASE_PROJECT_ID?: string; APP_ENV?: string };
type Claims = { sub:string; email:string; email_verified?:boolean; name?:string; aud:string; iss:string; exp:number; iat:number; auth_time:number };
type Staff = { id:string; tenantId:string; role:"clinic_admin"|"doctor"|"receptionist"; doctorId:string|null; displayName:string };
let jwks:{keys:JsonWebKey[];expires:number}|null=null;
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(code:string,message:string,status:number)=>reply({error:{code,message}},status);
const makeId=(prefix:string)=>prefix+"_"+crypto.randomUUID().replace(/-/g,"");
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
function decode(value:string):Uint8Array{const s=value.replace(/-/g,"+").replace(/_/g,"/");const raw=atob(s+"=".repeat((4-s.length%4)%4));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
async function verify(req:Request,env:ClinicEnv):Promise<Claims|null>{
 const token=(req.headers.get("Authorization")||"").match(/^Bearer\s+([\w.-]+)$/i)?.[1],project=env.FIREBASE_PROJECT_ID?.trim();
 if(!token||!project)return null;const parts=token.split(".");if(parts.length!==3)return null;
 try{
  const header=JSON.parse(new TextDecoder().decode(decode(parts[0]))) as {alg:string;kid:string};
  const c=JSON.parse(new TextDecoder().decode(decode(parts[1]))) as Claims,now=Math.floor(Date.now()/1000);
  if(header.alg!=="RS256"||!header.kid||c.aud!==project||c.iss!==`https://securetoken.google.com/${project}`||!c.sub||!c.email||c.email_verified!==true||c.exp<=now||c.iat>now+60||c.auth_time>now+60)return null;
  if(!jwks||jwks.expires<Date.now()){const r=await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");if(!r.ok)return null;jwks={keys:(await r.json() as {keys:JsonWebKey[]}).keys,expires:Date.now()+3600000}}
  const key=jwks.keys.find(k=>(k as JsonWebKey&{kid?:string}).kid===header.kid);if(!key)return null;
  const publicKey=await crypto.subtle.importKey("jwk",key,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",publicKey,new Uint8Array(decode(parts[2])).buffer as ArrayBuffer,new TextEncoder().encode(parts[0]+"."+parts[1]))?c:null;
 }catch{return null}
}
async function activeStaff(req:Request,env:ClinicEnv):Promise<{claims:Claims;staff:Staff}|null>{
 const claims=await verify(req,env);if(!claims)return null;
 const url=new URL(req.url),tenantId=url.searchParams.get("tenantId")||req.headers.get("X-Bishora-Tenant")||"";
 if(!tenantId)return null;
 const staff=await env.DB.prepare("SELECT id,tenant_id AS tenantId,role,doctor_id AS doctorId,display_name AS displayName FROM clinic_staff WHERE tenant_id=? AND identity_subject=? AND status='active'").bind(tenantId,claims.sub).first<Staff>();
 return staff?{claims,staff}:null;
}
async function audit(env:ClinicEnv,staff:Staff,action:string,type:string,resource:string){
 await env.DB.prepare("INSERT INTO clinic_audit_events(id,tenant_id,actor_staff_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId("caud"),staff.tenantId,staff.id,action,type,resource).run();
}
const MAX_CLINIC_JSON_BODY_BYTES = 64 * 1024;

/** Read bounded JSON bodies; never trust Content-Length as the only size guard. */
async function body(req:Request):Promise<Record<string,unknown>|null>{
 const contentType=(req.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
 if(contentType!=="application/json"&&!contentType.endsWith("+json"))return null;
 const declared=req.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared.trim())||Number(declared)>MAX_CLINIC_JSON_BODY_BYTES))return null;
 if(!req.body)return null;
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>MAX_CLINIC_JSON_BODY_BYTES){await reader.cancel();return null;}
   chunks.push(value);
  }
 }catch{await reader.cancel().catch(()=>undefined);return null;}
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{
  const value:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
 }catch{return null;}
}
const admin=(s:Staff)=>s.role==="clinic_admin";
function localDateTimeToUtc(date:string,time:string,timezone:string):Date|null{
 const [year,month,day]=date.split("-").map(Number),[hour,minute]=time.split(":").map(Number);
 if(!year||!month||!day||!Number.isInteger(hour)||!Number.isInteger(minute))return null;
 const target=Date.UTC(year,month-1,day,hour,minute,0),formatter=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
 let candidate=target;
 for(let i=0;i<4;i++){
  const parts=Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(p=>[p.type,p.value]));
  const represented=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
  const delta=target-represented;if(delta===0)return new Date(candidate);candidate+=delta;
 }
 return null;
}
export async function handleClinicManagement(req:Request,env:ClinicEnv):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/clinic/onboarding"&&method==="POST"){
  const claims=await verify(req,env);if(!claims)return fail("AUTH_REQUIRED","Verified Firebase sign-in is required.",401);
  const b=await body(req);if(!b)return fail("INVALID_BODY","A JSON object is required.",400);
  const name=clean(b.clinicName,140),timezone=clean(b.timezone,80)||"Asia/Kolkata",address=clean(b.address,300),phone=clean(b.contactPhone,25),description=clean(b.description,1000);
  if(name.length<2||phone&&!/^\+?[0-9 ()-]{7,20}$/.test(phone))return fail("VALIDATION_ERROR","Valid clinic name and contact phone are required.",400);
  const prior=await env.DB.prepare("SELECT t.id,t.slug,s.id AS staffId FROM tenants t JOIN clinic_staff s ON s.tenant_id=t.id WHERE s.identity_subject=? AND s.role='clinic_admin' AND s.status='active' LIMIT 1").bind(claims.sub).first<{id:string;slug:string;staffId:string}>();
  if(prior)return reply({tenantId:prior.id,slug:prior.slug,staffId:prior.staffId,alreadyOnboarded:true});
  const tenantId=makeId("clinic"),staffId=makeId("staff"),base=name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,48)||"clinic",slug=base+"-"+crypto.randomUUID().slice(0,8);
  await env.DB.batch([
   env.DB.prepare("INSERT INTO tenants(id,slug,name,timezone,status) VALUES(?,?,?,?,'active')").bind(tenantId,slug,name,timezone),
   env.DB.prepare("INSERT INTO clinic_profiles(tenant_id,legal_name,address,contact_email,contact_phone,public_description,booking_enabled) VALUES(?,?,?,?,?,?,0)").bind(tenantId,name,address||null,claims.email,phone||null,description||null),
   env.DB.prepare("INSERT INTO clinic_staff(id,tenant_id,identity_subject,display_name,email,role,status) VALUES(?,?,?,?,?,'clinic_admin','active')").bind(staffId,tenantId,claims.sub,clean(claims.name,100)||claims.email,claims.email)
  ]);
  return reply({created:true,tenantId,slug,staffId,bookingEnabled:false},201);
 }
 if(path==="/api/clinic/staff/invitations/accept"&&method==="POST"){
  const claims=await verify(req,env);if(!claims)return fail("AUTH_REQUIRED","Verified Firebase sign-in is required.",401);
  const b=await body(req),token=clean(b?.token,128);if(!/^[a-f0-9]{64}$/.test(token))return fail("INVALID_INVITATION","Invitation token is invalid.",400);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
  const invite=await env.DB.prepare("SELECT id,tenant_id AS tenantId,email,role,doctor_id AS doctorId,expires_at AS expiresAt FROM clinic_staff_invitations WHERE token_hash=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(hash).first<{id:string;tenantId:string;email:string;role:"doctor"|"receptionist";doctorId:string|null;expiresAt:string}>();
  if(!invite||Date.parse(invite.expiresAt)<=Date.now()||invite.email.toLowerCase()!==claims.email.toLowerCase())return fail("INVITATION_INVALID_OR_EXPIRED","Invitation is expired, used or does not match this verified email.",410);
  const staffId=makeId("staff");
  await env.DB.batch([
   env.DB.prepare("INSERT INTO clinic_staff(id,tenant_id,identity_subject,display_name,email,role,doctor_id,status) VALUES(?,?,?,?,?,?,?,'active')").bind(staffId,invite.tenantId,claims.sub,clean(claims.name,100)||claims.email,claims.email,invite.role,invite.doctorId),
   env.DB.prepare("UPDATE clinic_staff_invitations SET accepted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(invite.id)
  ]);
  return reply({accepted:true,tenantId:invite.tenantId,role:invite.role},201);
 }
 if(!path.startsWith("/api/clinic/"))return null;
 if(path==="/api/clinic/session"&&method==="GET"){
  const claims=await verify(req,env);if(!claims)return fail("AUTH_REQUIRED","Firebase session is invalid or expired.",401);
  const rows=await env.DB.prepare("SELECT s.id AS staffId,s.tenant_id AS tenantId,t.slug,t.name AS clinicName,s.role,s.doctor_id AS doctorId FROM clinic_staff s JOIN tenants t ON t.id=s.tenant_id WHERE s.identity_subject=? AND s.status='active' AND t.status='active' ORDER BY t.name").bind(claims.sub).all();
  return reply({clinics:rows.results});
 }
 const context=await activeStaff(req,env);if(!context)return fail("CLINIC_ACCESS_REQUIRED","Sign in with an active clinic staff account and select a clinic.",401);
 const {staff}=context;
 if(path==="/api/clinic/analytics"&&method==="GET"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can view tenant analytics.",403);}
  const start=url.searchParams.get("start")||new Date(Date.now()-30*86400000).toISOString();
  const end=url.searchParams.get("end")||new Date().toISOString();
  try{
   const analytics=await getClinicPhase10Analytics(env.DB,{
    userId:staff.id,tenantId:staff.tenantId,membershipId:staff.id,role:"clinic_admin",doctorId:null,authenticated:true
   },{start,end});
   return reply({analytics});
  }catch(cause){
   if(cause instanceof Error&&cause.message==="ANALYTICS_PERIOD_INVALID")return fail("INVALID_PERIOD","Analytics period must be valid and no longer than 366 days.",400);
   throw cause;
  }
 }
 if(path==="/api/clinic/message-templates"&&(method==="GET"||method==="POST")){
  if(!admin(staff)&&method!=="GET"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can manage message templates.",403);}
  if(method==="GET"){
   const rows=await env.DB.prepare("SELECT id,channel,name,locale,purpose,body,provider_template_id AS providerTemplateId,approved,active,created_at AS createdAt,updated_at AS updatedAt FROM clinic_message_templates WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 200").bind(staff.tenantId).all();
   return reply({templates:rows.results});
  }
  const b=await body(req),channel=clean(b?.channel,20),name=clean(b?.name,100),locale=clean(b?.locale,20)||"en",purpose=clean(b?.purpose,20),templateBody=clean(b?.body,4000);
  if(!["web_widget","whatsapp","email"].includes(channel)||name.length<2||!["transactional","marketing","support"].includes(purpose)||!templateBody)return fail("VALIDATION_ERROR","Valid channel, name, purpose and template body are required.",400);
  if(channel==="whatsapp"&&purpose==="marketing"&&!b?.marketingConsentRequired)return fail("CONSENT_POLICY_REQUIRED","WhatsApp marketing templates must declare an explicit consent requirement.",400);
  const id=makeId("ctpl");
  try{await env.DB.prepare("INSERT INTO clinic_message_templates(id,tenant_id,channel,name,locale,purpose,body,approved,active,created_by_staff_id) VALUES(?,?,?,?,?,?,?,0,1,?)").bind(id,staff.tenantId,channel,name,locale,purpose,templateBody,staff.id).run()}catch{return fail("TEMPLATE_CONFLICT","Template could not be created; check duplicate name and migration status.",409)}
  await audit(env,staff,"message_template.created","clinic_message_template",id);
  return reply({created:true,id,approved:false,active:true,deliveryEnabled:false},201);
 }
 const templateMatch=path.match(/^\/api\/clinic\/message-templates\/([A-Za-z0-9_-]{1,100})$/);
 if(templateMatch&&method==="PATCH"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can update message templates.",403);}
  const b=await body(req);if(typeof b?.active!=="boolean")return fail("VALIDATION_ERROR","An active boolean is required.",400);
  const result=await env.DB.prepare("UPDATE clinic_message_templates SET active=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(b.active?1:0,staff.tenantId,templateMatch[1]).run();
  if(!result.meta.changes)return fail("TEMPLATE_NOT_FOUND","Template not found.",404);
  await audit(env,staff,"message_template.status_changed","clinic_message_template",templateMatch[1]);
  return reply({updated:true,active:b.active});
 }
 if(path==="/api/clinic/message-delivery-logs"&&method==="GET"){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can view delivery logs.",403);}
  const rows=await env.DB.prepare("SELECT id,channel,purpose,status,provider_message_id AS providerMessageId,failure_code AS failureCode,created_at AS createdAt,updated_at AS updatedAt FROM clinic_message_delivery_logs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 200").bind(staff.tenantId).all();
  return reply({logs:rows.results,liveDeliveryConfigured:false});
 }
 // Channel consent and outbound queue: clinic staff identity and tenant are server-derived.
 if(path==="/api/clinic/channel-consents"&&(method==="GET"||method==="POST")){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can manage channel consent.",403);}
  if(method==="GET"){
   const rows=await env.DB.prepare("SELECT channel,recipient_hash AS recipientHash,transactional_allowed AS transactionalAllowed,marketing_allowed AS marketingAllowed,captured_at AS capturedAt,source,revoked_at AS revokedAt FROM clinic_channel_consents WHERE tenant_id=? ORDER BY captured_at DESC LIMIT 200").bind(staff.tenantId).all();
   return reply({consents:rows.results});
  }
  const b=await body(req),channel=clean(b?.channel,20),recipient=clean(b?.recipient,254),source=clean(b?.source,30)||"staff_record",evidenceRef=clean(b?.evidenceRef,200);
  const transactional=b?.transactionalAllowed===true,marketing=b?.marketingAllowed===true;
  if(!["email","whatsapp"].includes(channel)||!["web_form","provider_opt_in","staff_record"].includes(source)||(!transactional&&!marketing)||evidenceRef.length<3)return fail("VALIDATION_ERROR","Choose a valid channel, consent purpose and evidence reference (e.g. signed form or opt-in timestamp).",400);
  if(channel==="email"&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return fail("INVALID_RECIPIENT","Enter a valid email address.",400);
  if(channel==="whatsapp"&&!/^\+?[1-9][0-9]{6,14}$/.test(recipient))return fail("INVALID_RECIPIENT","Enter a phone number in international format.",400);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(recipient.trim().toLowerCase()));
  const recipientHash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  await env.DB.prepare("INSERT INTO clinic_channel_consents(tenant_id,recipient_hash,channel,transactional_allowed,marketing_allowed,captured_at,source,revoked_at,evidence_ref) VALUES(?,?,?,?,?,?,?,NULL,?) ON CONFLICT(tenant_id,recipient_hash,channel) DO UPDATE SET transactional_allowed=excluded.transactional_allowed,marketing_allowed=excluded.marketing_allowed,captured_at=excluded.captured_at,source=excluded.source,revoked_at=NULL,evidence_ref=excluded.evidence_ref")
   .bind(staff.tenantId,recipientHash,channel,transactional?1:0,marketing?1:0,new Date().toISOString(),source,evidenceRef).run();
  await audit(env,staff,"channel.consent.recorded","channel_consent",recipientHash.slice(0,24));
  return reply({saved:true,channel,transactionalAllowed:transactional,marketingAllowed:marketing},201);
 }
 const consentRevoke=path.match(/^\/api\/clinic\/channel-consents\/([a-f0-9]{64})\/(revoke)$/);
 if(consentRevoke&&method==="POST"){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can revoke channel consent.",403);}
  const result=await env.DB.prepare("UPDATE clinic_channel_consents SET transactional_allowed=0,marketing_allowed=0,revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND recipient_hash=?").bind(staff.tenantId,consentRevoke[1]).run();
  if(!result.meta.changes)return fail("CONSENT_NOT_FOUND","Consent record not found.",404);
  await audit(env,staff,"channel.consent.revoked","channel_consent",consentRevoke[1].slice(0,24));
  return reply({revoked:true});
 }
 if(path==="/api/clinic/message-outbox"&&method==="POST"){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can enqueue outbound messages.",403);}
  const b=await body(req),channel=clean(b?.channel,20),purpose=clean(b?.purpose,20),recipient=clean(b?.recipient,254),templateId=clean(b?.templateId,100),idempotencyKey=clean(b?.idempotencyKey,120);
  const payload=b?.payload&&typeof b.payload==="object"&&!Array.isArray(b.payload)?b.payload as Record<string,unknown>:null;
  if(!["email","whatsapp"].includes(channel)||!["transactional","marketing","support"].includes(purpose)||!recipient||!idempotencyKey||!/^[A-Za-z0-9_-]{12,120}$/.test(idempotencyKey)||!payload)return fail("VALIDATION_ERROR","Valid channel, purpose, recipient, idempotencyKey and payload are required.",400);
  if(JSON.stringify(payload).length>7000)return fail("PAYLOAD_TOO_LARGE","Message payload is too large.",413);
  if(channel==="email"&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return fail("INVALID_RECIPIENT","Enter a valid email address.",400);
  if(channel==="whatsapp"&&!/^\+?[1-9][0-9]{6,14}$/.test(recipient))return fail("INVALID_RECIPIENT","Enter a phone number in international format.",400);
  const template=await env.DB.prepare("SELECT id,channel,purpose,approved,active FROM clinic_message_templates WHERE tenant_id=? AND id=?").bind(staff.tenantId,templateId).first<{id:string;channel:string;purpose:string;approved:number;active:number}>();
  if(!template||template.channel!==channel||template.purpose!==purpose||template.active!==1||(channel==="whatsapp"&&template.approved!==1))return fail("TEMPLATE_NOT_SENDABLE","An active tenant-owned matching template is required; WhatsApp templates must be provider-approved.",409);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(recipient.trim().toLowerCase()));
  const recipientHash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  const consent=await env.DB.prepare("SELECT transactional_allowed,marketing_allowed,revoked_at FROM clinic_channel_consents WHERE tenant_id=? AND recipient_hash=? AND channel=?").bind(staff.tenantId,recipientHash,channel).first<{transactional_allowed:number;marketing_allowed:number;revoked_at:string|null}>();
  if(!consent||consent.revoked_at||(purpose==="marketing"?consent.marketing_allowed!==1:consent.transactional_allowed!==1))return fail("CONSENT_REQUIRED","A current, purpose-matched recipient consent is required.",403);
  const outboxId=makeId("msg"),logId=makeId("mdel");
  try{
   await env.DB.batch([
    env.DB.prepare("INSERT INTO clinic_message_outbox(id,tenant_id,channel,purpose,recipient_ref,template_id,payload_json,idempotency_key) VALUES(?,?,?,?,?,?,?,?)").bind(outboxId,staff.tenantId,channel,purpose,recipient,templateId,JSON.stringify(payload),idempotencyKey),
    env.DB.prepare("INSERT INTO clinic_message_delivery_logs(id,tenant_id,template_id,channel,purpose,status,idempotency_key) VALUES(?,?,?,?,?,'queued',?)").bind(logId,staff.tenantId,templateId,channel,purpose,idempotencyKey)
   ]);
  }catch{return fail("IDEMPOTENCY_CONFLICT","This idempotency key has already been used or the outbox schema is not applied.",409)}
  await audit(env,staff,"message.outbox.queued","clinic_message_outbox",outboxId);
  return reply({queued:true,messageId:outboxId,status:"queued",delivery:"scheduled_worker"},202);
 }
 const handoffMatch=path.match(/^\/api\/clinic\/chat\/conversations\/([A-Za-z0-9_-]{1,100})\/(handoff|claim|resolve)$/);
 if(handoffMatch&&method==="POST"){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can manage handoff.",403);}
  const sessionId=handoffMatch[1],action=handoffMatch[2];
  const session=await env.DB.prepare("SELECT id,handoff_status,assigned_staff_id AS assignedStaffId FROM clinic_chat_sessions WHERE tenant_id=? AND id=? AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(staff.tenantId,sessionId).first<{id:string;handoff_status:string;assignedStaffId:string|null}>();
  if(!session)return fail("CHAT_NOT_FOUND","Active chat conversation was not found.",404);
  if(action==="handoff"){
   const b=await body(req),reason=clean(b?.reason,120)||"staff_requested";
   if(session.handoff_status==="resolved")return fail("HANDOFF_RESOLVED","A resolved handoff cannot be reopened from this action.",409);
   await env.DB.prepare("UPDATE clinic_chat_sessions SET handoff_status='requested',handoff_reason=?,status='waiting_for_human',assigned_staff_id=NULL,claimed_at=NULL,resolved_at=NULL WHERE tenant_id=? AND id=?").bind(reason,staff.tenantId,sessionId).run();
   await audit(env,staff,"chat.handoff.requested","clinic_chat_session",sessionId);
   return reply({handoffStatus:"requested"},200);
  }
  if(action==="claim"){
   const result=await env.DB.prepare("UPDATE clinic_chat_sessions SET handoff_status='claimed',assigned_staff_id=?,claimed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND handoff_status='requested' AND assigned_staff_id IS NULL").bind(staff.id,staff.tenantId,sessionId).run();
   if(!result.meta.changes)return fail("HANDOFF_ALREADY_CLAIMED","This handoff is no longer available to claim.",409);
   await audit(env,staff,"chat.handoff.claimed","clinic_chat_session",sessionId);
   return reply({handoffStatus:"claimed",assignedStaffId:staff.id},200);
  }
  if(action==="resolve"){
   const result=await env.DB.prepare("UPDATE clinic_chat_sessions SET handoff_status='resolved',resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND handoff_status='claimed' AND (assigned_staff_id=? OR ?=1)").bind(staff.tenantId,sessionId,staff.id,admin(staff)?1:0).run();
   if(!result.meta.changes)return fail("HANDOFF_NOT_CLAIMED","Claim the handoff first; only its owner or a clinic admin can resolve it.",409);
   await audit(env,staff,"chat.handoff.resolved","clinic_chat_session",sessionId);
   return reply({handoffStatus:"resolved"},200);
  }
 }
 if(path==="/api/clinic/chat/conversations"&&method==="GET"){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can access the chat inbox.",403);}
  const rows=await env.DB.prepare(`
   SELECT s.id,s.status,s.handoff_status AS handoffStatus,s.assigned_staff_id AS assignedStaffId,s.handoff_reason AS handoffReason,s.created_at AS createdAt,s.last_message_at AS lastMessageAt,
    (SELECT body FROM clinic_chat_messages m WHERE m.tenant_id=s.tenant_id AND m.session_id=s.id ORDER BY m.created_at DESC LIMIT 1) AS lastMessage
   FROM clinic_chat_sessions s WHERE s.tenant_id=? AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
   ORDER BY COALESCE(s.last_message_at,s.created_at) DESC LIMIT 100
  `).bind(staff.tenantId).all();
  return reply({conversations:rows.results});
 }
 const chatMessagesMatch=path.match(/^\/api\/clinic\/chat\/conversations\/([A-Za-z0-9_-]{1,100})\/messages$/);
 if(chatMessagesMatch&&(method==="GET"||method==="POST")){
  if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and receptionists can access the chat inbox.",403);}
  const sessionId=chatMessagesMatch[1];
  const session=await env.DB.prepare("SELECT id,status FROM clinic_chat_sessions WHERE tenant_id=? AND id=? LIMIT 1").bind(staff.tenantId,sessionId).first<{id:string;status:string}>();
  if(!session)return fail("CHAT_NOT_FOUND","Chat conversation was not found.",404);
  if(method==="GET"){
   const rows=await env.DB.prepare("SELECT id,direction,body,created_at AS createdAt FROM clinic_chat_messages WHERE tenant_id=? AND session_id=? ORDER BY created_at ASC LIMIT 200").bind(staff.tenantId,sessionId).all();
   return reply({messages:rows.results,status:session.status});
  }
  const b=await body(req),message=clean(b?.message,2000);
  if(!message)return fail("INVALID_MESSAGE","A message of up to 2,000 characters is required.",400);
  const messageId=makeId("chatmsg");
  await env.DB.batch([
   env.DB.prepare("INSERT INTO clinic_chat_messages(id,tenant_id,session_id,direction,body) VALUES(?,?,?,'staff',?)").bind(messageId,staff.tenantId,sessionId,message),
   env.DB.prepare("UPDATE clinic_chat_sessions SET status='open',last_message_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(staff.tenantId,sessionId),
  ]);
  await audit(env,staff,"chat.staff_reply","clinic_chat_session",sessionId);
  return reply({sent:true,messageId,status:"saved"},201);
 }
 if(path==="/api/clinic/staff/invitations"&&method==="POST"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can invite clinic staff.",403);}
  const b=await body(req),email=clean(b?.email,180).toLowerCase(),role=clean(b?.role,20),doctorId=clean(b?.doctorId,100);
  if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)||!["doctor","receptionist"].includes(role))return fail("VALIDATION_ERROR","A valid email and doctor or receptionist role are required.",400);
  if(role==="doctor"&&(!doctorId||!await env.DB.prepare("SELECT 1 FROM doctors WHERE tenant_id=? AND id=? AND active=1").bind(staff.tenantId,doctorId).first()))return fail("DOCTOR_REQUIRED","Select an active doctor profile for this invitation.",400);
  const random=new Uint8Array(32);crypto.getRandomValues(random);const token=[...random].map(x=>x.toString(16).padStart(2,"0")).join("");
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)),hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join(""),inviteId=makeId("cinv");
  await env.DB.prepare("INSERT INTO clinic_staff_invitations(id,tenant_id,email,role,doctor_id,token_hash,expires_at,invited_by_staff_id) VALUES(?,?,?,?,?,?,?,?)").bind(inviteId,staff.tenantId,email,role,role==="doctor"?doctorId:null,hash,new Date(Date.now()+7*86400000).toISOString(),staff.id).run();
  await audit(env,staff,"staff.invited","clinic_staff_invitation",inviteId);
  return reply({created:true,invitationToken:token,expiresInDays:7,delivery:"manual_until_email_provider_is_configured"},201);
 }
 const clinicMatch=path.match(/^\/api\/clinic\/(profile|doctors|services|schedules(?:\/(?:generate|exceptions))?|appointments|patients(?:\/records(?:\/[a-f0-9_-]+)?)?|knowledge(?:\/search|\/[a-f0-9_-]+)?)$/);
 if(!clinicMatch)return fail("NOT_FOUND","Clinic route not found.",404);
 const resource=clinicMatch[1];
 if(resource==="knowledge"&&method==="POST"&&path==="/api/clinic/knowledge"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can manage clinic knowledge.",403);}
  const b=await body(req),title=clean(b?.title,160),source=clean(b?.source,240)||"clinic_admin",content=typeof b?.content==="string"?b.content.replace(/\r\n/g,"\n").trim():"";
  if(title.length<2||content.length<20||content.length>50000)return fail("VALIDATION_ERROR","Provide a title and 20–50,000 characters of approved clinic information.",400);
  const id=makeId("ckb"),normalized=content.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"");
  const chunks:string[]=[];for(let start=0;start<normalized.length;){let end=Math.min(start+1800,normalized.length);if(end<normalized.length){const boundary=normalized.lastIndexOf("\n",end);if(boundary>start+900)end=boundary+1;}const part=normalized.slice(start,end).trim();if(part)chunks.push(part);if(end>=normalized.length)break;start=Math.max(start+1,end-160);}
  if(chunks.length>40)return fail("DOCUMENT_TOO_LARGE","Document creates too many chunks; split it into smaller clinic documents.",413);
  await env.DB.batch([
   env.DB.prepare("INSERT INTO clinic_knowledge_documents(id,tenant_id,title,source,content,created_by_staff_id) VALUES(?,?,?,?,?,?)").bind(id,staff.tenantId,title,source,normalized,staff.id),
   ...chunks.map((chunk,index)=>env.DB.prepare("INSERT INTO clinic_knowledge_chunks(id,tenant_id,document_id,chunk_index,chunk_text) VALUES(?,?,?,?,?)").bind(makeId("ckc"),staff.tenantId,id,index,chunk))
  ]);
  await audit(env,staff,"clinic.knowledge.created","clinic_knowledge_document",id);return reply({created:true,documentId:id,chunks:chunks.length},201);
 }
 if(resource==="knowledge"&&method==="GET"&&path==="/api/clinic/knowledge"){
  const rows=await env.DB.prepare("SELECT id,title,source,created_at AS createdAt FROM clinic_knowledge_documents WHERE tenant_id=? AND status='active' ORDER BY created_at DESC LIMIT 100").bind(staff.tenantId).all();return reply({documents:rows.results});
 }
 if(resource==="knowledge"&&method==="GET"&&path==="/api/clinic/knowledge/search"){
  const query=clean(url.searchParams.get("q"),300);if(query.length<2)return fail("QUERY_REQUIRED","Provide at least two search characters.",400);
  const rows=await env.DB.prepare("SELECT c.document_id AS documentId,d.title,c.chunk_text AS text,c.chunk_index AS chunkIndex FROM clinic_knowledge_chunks c JOIN clinic_knowledge_documents d ON d.tenant_id=c.tenant_id AND d.id=c.document_id WHERE c.tenant_id=? AND d.status='active' AND c.chunk_text LIKE ? ORDER BY d.created_at DESC,c.chunk_index LIMIT 8").bind(staff.tenantId,"%"+query+"%").all();return reply({chunks:rows.results,mode:"lexical"});
 }
 const knowledgeMatch=path.match(/^\/api\/clinic\/knowledge\/([a-z0-9_-]+)$/);
 if(resource==="knowledge"&&knowledgeMatch&&method==="DELETE"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can delete clinic knowledge.",403);}
  const id=knowledgeMatch[1],row=await env.DB.prepare("SELECT id FROM clinic_knowledge_documents WHERE tenant_id=? AND id=? AND status='active'").bind(staff.tenantId,id).first();if(!row)return fail("NOT_FOUND","Knowledge document not found.",404);
  await env.DB.batch([env.DB.prepare("UPDATE clinic_knowledge_documents SET status='deleted',deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(staff.tenantId,id),env.DB.prepare("DELETE FROM clinic_knowledge_chunks WHERE tenant_id=? AND document_id=?").bind(staff.tenantId,id)]);
  await audit(env,staff,"clinic.knowledge.deleted","clinic_knowledge_document",id);return reply({deleted:true,documentId:id});
 }

 if(resource==="profile"&&method==="GET"){
  const profile=await env.DB.prepare("SELECT t.id AS tenantId,t.slug,t.name,t.timezone,p.legal_name AS legalName,p.address,p.contact_email AS contactEmail,p.contact_phone AS contactPhone,p.public_description AS description,p.booking_enabled AS bookingEnabled FROM tenants t LEFT JOIN clinic_profiles p ON p.tenant_id=t.id WHERE t.id=?").bind(staff.tenantId).first();
  return reply({profile});
 }
 if(resource==="profile"&&method==="PATCH"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can update clinic settings.",403);}
  const b=await body(req);if(!b)return fail("INVALID_BODY","A JSON object is required.",400);
  const name=clean(b.name,140),tz=clean(b.timezone,80),address=clean(b.address,300),email=clean(b.contactEmail,180).toLowerCase(),phone=clean(b.contactPhone,25),description=clean(b.description,1000),enabled=b.bookingEnabled===true?1:b.bookingEnabled===false?0:null;
  if(name.length<2||!tz||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)||phone&&!/^\+?[0-9 ()-]{7,20}$/.test(phone)||enabled===null)return fail("VALIDATION_ERROR","Clinic profile fields are invalid.",400);
  await env.DB.batch([
   env.DB.prepare("UPDATE tenants SET name=?,timezone=? WHERE id=?").bind(name,tz,staff.tenantId),
   env.DB.prepare("INSERT INTO clinic_profiles(tenant_id,legal_name,address,contact_email,contact_phone,public_description,booking_enabled,updated_at) VALUES(?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(tenant_id) DO UPDATE SET legal_name=excluded.legal_name,address=excluded.address,contact_email=excluded.contact_email,contact_phone=excluded.contact_phone,public_description=excluded.public_description,booking_enabled=excluded.booking_enabled,updated_at=excluded.updated_at").bind(staff.tenantId,name,address||null,email||null,phone||null,description||null,enabled)
  ]);
  await audit(env,staff,"clinic.profile.updated","clinic",staff.tenantId);return reply({updated:true});
 }
 if(resource==="doctors"&&method==="GET"){
  const rows=await env.DB.prepare("SELECT id,name,specialty,active FROM doctors WHERE tenant_id=? ORDER BY name").bind(staff.tenantId).all();return reply({doctors:rows.results});
 }
 if(resource==="doctors"&&method==="POST"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can add doctors.",403);}
  const b=await body(req),name=clean(b?.name,120),specialty=clean(b?.specialty,120);if(name.length<2)return fail("VALIDATION_ERROR","Doctor name is required.",400);
  const doctorId=makeId("doc");await env.DB.prepare("INSERT INTO doctors(id,tenant_id,name,specialty,active) VALUES(?,?,?,?,1)").bind(doctorId,staff.tenantId,name,specialty||null).run();await audit(env,staff,"doctor.created","doctor",doctorId);return reply({doctorId},201);
 }
 if(resource==="doctors"&&method==="PATCH"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can update doctors.",403);}
  const b=await body(req),doctorId=clean(b?.doctorId,100),name=clean(b?.name,120),specialty=clean(b?.specialty,120),active=b?.active===false?0:1;
  if(!doctorId||name.length<2)return fail("VALIDATION_ERROR","doctorId and doctor name are required.",400);
  const r=await env.DB.prepare("UPDATE doctors SET name=?,specialty=?,active=? WHERE tenant_id=? AND id=?").bind(name,specialty||null,active,staff.tenantId,doctorId).run();if(!r.meta.changes)return fail("NOT_FOUND","Doctor not found.",404);await audit(env,staff,"doctor.updated","doctor",doctorId);return reply({updated:true});
 }
 if(resource==="services"&&method==="GET"){
  const rows=await env.DB.prepare("SELECT id,name,duration_minutes AS durationMinutes,fee_minor AS feeMinor,currency,active FROM services WHERE tenant_id=? ORDER BY name").bind(staff.tenantId).all();return reply({services:rows.results});
 }
 if(resource==="services"&&(method==="POST"||method==="PATCH")){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can manage services and fees.",403);}
  const b=await body(req),name=clean(b?.name,120),duration=Number(b?.durationMinutes),fee=Number(b?.feeMinor),currency=clean(b?.currency,3).toUpperCase()||"INR";
  if(name.length<2||!Number.isInteger(duration)||duration<5||duration>480||!Number.isInteger(fee)||fee<0||currency.length!==3)return fail("VALIDATION_ERROR","Service name, duration, fee and currency are invalid.",400);
  if(method==="POST"){const serviceId=makeId("svc");await env.DB.prepare("INSERT INTO services(id,tenant_id,name,duration_minutes,fee_minor,currency,active) VALUES(?,?,?,?,?,?,1)").bind(serviceId,staff.tenantId,name,duration,fee,currency).run();await audit(env,staff,"service.created","service",serviceId);return reply({serviceId},201)}
  const serviceId=clean(b?.serviceId,100),active=b?.active===false?0:1;if(!serviceId)return fail("VALIDATION_ERROR","serviceId is required.",400);
  const r=await env.DB.prepare("UPDATE services SET name=?,duration_minutes=?,fee_minor=?,currency=?,active=? WHERE tenant_id=? AND id=?").bind(name,duration,fee,currency,active,staff.tenantId,serviceId).run();if(!r.meta.changes)return fail("NOT_FOUND","Service not found.",404);await audit(env,staff,"service.updated","service",serviceId);return reply({updated:true});
 }
 if(resource==="schedules"&&method==="POST"&&url.pathname==="/api/clinic/schedules/generate"){
  if(!admin(staff)){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins can generate appointment slots.",403);}
  const b=await body(req),from=clean(b?.dateFrom,10),to=clean(b?.dateTo,10);
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(from)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(to)||Date.parse(to+"T00:00:00Z")<Date.parse(from+"T00:00:00Z")||Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z")>31*86400000)return fail("INVALID_DATE_RANGE","Provide a valid date range of at most 32 calendar days.",400);
  const clinic=await env.DB.prepare("SELECT timezone FROM tenants WHERE id=?").bind(staff.tenantId).first<{timezone:string}>();if(!clinic)return fail("NOT_FOUND","Clinic not found.",404);
  const rules=await env.DB.prepare("SELECT r.id,r.doctor_id AS doctorId,r.service_id AS serviceId,r.weekday,r.starts_local AS startsLocal,r.ends_local AS endsLocal,r.slot_interval_minutes AS intervalMinutes,sv.duration_minutes AS durationMinutes FROM doctor_schedule_rules r JOIN services sv ON sv.tenant_id=r.tenant_id AND sv.id=r.service_id AND sv.active=1 JOIN doctors d ON d.tenant_id=r.tenant_id AND d.id=r.doctor_id AND d.active=1 WHERE r.tenant_id=? AND r.active=1 AND (r.effective_from IS NULL OR r.effective_from<=?) AND (r.effective_until IS NULL OR r.effective_until>=?)").bind(staff.tenantId,to,from).all<any>();
  let created=0,skipped=0;
  for(let day=Date.parse(from+"T00:00:00Z");day<=Date.parse(to+"T00:00:00Z");day+=86400000){
   const date=new Date(day).toISOString().slice(0,10),weekday=new Date(day).getUTCDay();
   for(const rule of rules.results){
    if(rule.weekday!==weekday)continue;
    const [sh,sm]=rule.startsLocal.split(":").map(Number),[eh,em]=rule.endsLocal.split(":").map(Number);
    const shiftStart=sh*60+sm,shiftEnd=eh*60+em;
    for(let minute=shiftStart;minute+rule.durationMinutes<=shiftEnd;minute+=rule.intervalMinutes){
     const startTime=String(Math.floor(minute/60)).padStart(2,"0")+":"+String(minute%60).padStart(2,"0"),endMinute=minute+rule.durationMinutes,endTime=String(Math.floor(endMinute/60)).padStart(2,"0")+":"+String(endMinute%60).padStart(2,"0");
     const starts=localDateTimeToUtc(date,startTime,clinic.timezone),ends=localDateTimeToUtc(date,endTime,clinic.timezone);if(!starts||!ends||ends<=starts||starts.getTime()<=Date.now()){skipped++;continue}
     const exception=await env.DB.prepare("SELECT 1 FROM doctor_schedule_exceptions WHERE tenant_id=? AND doctor_id=? AND (service_id IS NULL OR service_id=?) AND starts_at<? AND ends_at>? AND kind IN ('leave','blocked') LIMIT 1").bind(staff.tenantId,rule.doctorId,rule.serviceId,ends.toISOString(),starts.toISOString()).first();
     if(exception){skipped++;continue}
     const result=await env.DB.prepare("INSERT OR IGNORE INTO appointment_slots(id,tenant_id,doctor_id,service_id,starts_at,ends_at,status) VALUES(?,?,?,?,?,?,'open')").bind(makeId("slot"),staff.tenantId,rule.doctorId,rule.serviceId,starts.toISOString(),ends.toISOString()).run();
     if(result.meta.changes)created++;else skipped++;
    }
   }
  }
  await audit(env,staff,"schedule.slots.generated","appointment_slots",from+"_"+to);return reply({created,skipped,dateFrom:from,dateTo:to,timezone:clinic.timezone});
 }
 if(resource==="schedules"&&method==="GET"&&url.pathname==="/api/clinic/schedules/exceptions"){
  const doctorId=staff.role==="doctor"?staff.doctorId:clean(url.searchParams.get("doctorId"),100);
  const rows=await env.DB.prepare("SELECT id,doctor_id AS doctorId,service_id AS serviceId,starts_at AS startsAt,ends_at AS endsAt,kind,reason FROM doctor_schedule_exceptions WHERE tenant_id=? AND (? IS NULL OR doctor_id=?) ORDER BY starts_at DESC LIMIT 200").bind(staff.tenantId,doctorId,doctorId).all();return reply({exceptions:rows.results});
 }
 if(resource==="schedules"&&method==="POST"&&url.pathname==="/api/clinic/schedules/exceptions"){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins or doctors can add schedule exceptions.",403);}
  const b=await body(req),doctorId=staff.role==="doctor"?staff.doctorId:clean(b?.doctorId,100),serviceId=clean(b?.serviceId,100),starts=clean(b?.startsAt,40),ends=clean(b?.endsAt,40),kind=clean(b?.kind,20),reason=clean(b?.reason,300);
  if(!doctorId||!Number.isFinite(Date.parse(starts))||!Number.isFinite(Date.parse(ends))||Date.parse(ends)<=Date.parse(starts)||!["leave","blocked","extra_hours"].includes(kind))return fail("VALIDATION_ERROR","Schedule exception fields are invalid.",400);
  const doctor=await env.DB.prepare("SELECT 1 FROM doctors WHERE tenant_id=? AND id=? AND active=1").bind(staff.tenantId,doctorId).first();if(!doctor)return fail("NOT_FOUND","Active doctor not found.",404);
  if(serviceId&&!await env.DB.prepare("SELECT 1 FROM services WHERE tenant_id=? AND id=?").bind(staff.tenantId,serviceId).first())return fail("NOT_FOUND","Service not found.",404);
  const exceptionId=makeId("exc");await env.DB.prepare("INSERT INTO doctor_schedule_exceptions(id,tenant_id,doctor_id,service_id,starts_at,ends_at,kind,reason,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(exceptionId,staff.tenantId,doctorId,serviceId||null,new Date(starts).toISOString(),new Date(ends).toISOString(),kind,reason||null,staff.id).run();await audit(env,staff,"schedule.exception.created","schedule_exception",exceptionId);return reply({exceptionId},201);
 }
 if(resource==="schedules"&&method==="GET"){
  if(staff.role==="doctor"&&!staff.doctorId){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Doctor account is not linked to a doctor profile.",403);}
  const doctorId=staff.role==="doctor"?staff.doctorId:clean(url.searchParams.get("doctorId"),100);
  const rows=await env.DB.prepare("SELECT id,doctor_id AS doctorId,service_id AS serviceId,weekday,starts_local AS startsLocal,ends_local AS endsLocal,slot_interval_minutes AS slotIntervalMinutes,effective_from AS effectiveFrom,effective_until AS effectiveUntil,active FROM doctor_schedule_rules WHERE tenant_id=? AND (? IS NULL OR doctor_id=?) ORDER BY weekday,starts_local").bind(staff.tenantId,doctorId,doctorId).all();return reply({schedules:rows.results});
 }
 if(resource==="schedules"&&(method==="POST"||method==="PATCH")){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins or doctors can manage schedules.",403);}
  const b=await body(req),doctorId=staff.role==="doctor"?staff.doctorId:clean(b?.doctorId,100),serviceId=clean(b?.serviceId,100),weekday=Number(b?.weekday),start=clean(b?.startsLocal,5),end=clean(b?.endsLocal,5),interval=Number(b?.slotIntervalMinutes),active=b?.active===false?0:1;
  if(!doctorId||!serviceId||!Number.isInteger(weekday)||weekday<0||weekday>6||!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start||!Number.isInteger(interval)||interval<5||interval>240)return fail("VALIDATION_ERROR","Schedule fields are invalid.",400);
  const owns=await env.DB.prepare("SELECT 1 FROM doctors WHERE tenant_id=? AND id=? AND active=1").bind(staff.tenantId,doctorId).first();const service=await env.DB.prepare("SELECT 1 FROM services WHERE tenant_id=? AND id=? AND active=1").bind(staff.tenantId,serviceId).first();if(!owns||!service)return fail("NOT_FOUND","Active doctor or service not found in this clinic.",404);
  if(method==="POST"){const scheduleId=makeId("sch");await env.DB.prepare("INSERT INTO doctor_schedule_rules(id,tenant_id,doctor_id,service_id,weekday,starts_local,ends_local,slot_interval_minutes,effective_from,effective_until,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(scheduleId,staff.tenantId,doctorId,serviceId,weekday,start,end,interval,clean(b?.effectiveFrom,10)||null,clean(b?.effectiveUntil,10)||null,active).run();await audit(env,staff,"schedule.created","schedule",scheduleId);return reply({scheduleId},201)}
  const scheduleId=clean(b?.scheduleId,100);if(!scheduleId)return fail("VALIDATION_ERROR","scheduleId is required.",400);const r=await env.DB.prepare("UPDATE doctor_schedule_rules SET doctor_id=?,service_id=?,weekday=?,starts_local=?,ends_local=?,slot_interval_minutes=?,effective_from=?,effective_until=?,active=? WHERE tenant_id=? AND id=?").bind(doctorId,serviceId,weekday,start,end,interval,clean(b?.effectiveFrom,10)||null,clean(b?.effectiveUntil,10)||null,active,staff.tenantId,scheduleId).run();if(!r.meta.changes)return fail("NOT_FOUND","Schedule not found.",404);await audit(env,staff,"schedule.updated","schedule",scheduleId);return reply({updated:true});
 }
 if(resource==="appointments"&&method==="GET"){
  const limit=Math.min(Math.max(Number(url.searchParams.get("limit")||50),1),100);
  const doctorId=staff.role==="doctor"?staff.doctorId:null;
  const rows=await env.DB.prepare("SELECT a.id,a.status,a.approval_status AS approvalStatus,a.created_at AS createdAt,a.slot_id AS slotId,a.doctor_id AS doctorId,a.service_id AS serviceId,s.starts_at AS startsAt,s.ends_at AS endsAt,d.name AS doctorName,sv.name AS serviceName,p.id AS patientId,p.name AS patientName,p.phone AS patientPhone FROM appointments a JOIN appointment_slots s ON s.tenant_id=a.tenant_id AND s.id=a.slot_id JOIN doctors d ON d.tenant_id=a.tenant_id AND d.id=a.doctor_id JOIN services sv ON sv.tenant_id=a.tenant_id AND sv.id=a.service_id JOIN patients p ON p.tenant_id=a.tenant_id AND p.id=a.patient_id WHERE a.tenant_id=? AND (? IS NULL OR a.doctor_id=?) ORDER BY s.starts_at DESC LIMIT ?").bind(staff.tenantId,doctorId,doctorId,limit).all();return reply({appointments:rows.results});
 }
 if(resource==="appointments"&&method==="PATCH"){
  if(staff.role==="doctor"&&!staff.doctorId){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Doctor account is not linked to a doctor profile.",403);}
  const b=await body(req),appointmentId=clean(b?.appointmentId,100),action=clean(b?.action,20),reason=clean(b?.reason,300);
  if(!appointmentId||!["approve","reject","cancel","complete","no_show","reschedule"].includes(action))return fail("VALIDATION_ERROR","Appointment and supported action are required.",400);
  const appt=await env.DB.prepare("SELECT id,doctor_id AS doctorId,slot_id AS slotId,status,approval_status AS approvalStatus FROM appointments WHERE tenant_id=? AND id=?").bind(staff.tenantId,appointmentId).first<{id:string;doctorId:string;slotId:string;status:string;approvalStatus:string}>();if(!appt)return fail("NOT_FOUND","Appointment not found.",404);
  if(action==="approve"||action==="reject"){
   if(!admin(staff)&&staff.role!=="receptionist"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins or receptionists can approve or reject appointment requests.",403);}
   if(appt.approvalStatus!=="pending")return fail("CONFLICT","This appointment request has already been reviewed.",409);
   if(action==="approve"){
    const updated=await env.DB.prepare("UPDATE appointments SET approval_status='approved' WHERE tenant_id=? AND id=? AND approval_status='pending'").bind(staff.tenantId,appointmentId).run();
    if(!updated.meta.changes)return fail("CONFLICT","This appointment request has already been reviewed.",409);
    await audit(env,staff,"appointment.approved","appointment",appointmentId);
    return reply({updated:true,status:"approved",appointmentId});
   }
   const updated=await env.DB.prepare("UPDATE appointments SET approval_status='rejected',status='cancelled' WHERE tenant_id=? AND id=? AND approval_status='pending' AND status='confirmed'").bind(staff.tenantId,appointmentId).run();
   if(!updated.meta.changes)return fail("CONFLICT","This appointment request could not be rejected because it has already changed.",409);
   await audit(env,staff,"appointment.rejected","appointment",appointmentId);
   return reply({updated:true,status:"rejected",appointmentId});
  }
  if(appt.status!=="confirmed"||appt.approvalStatus!=="approved")return fail("CONFLICT","Only an approved, confirmed appointment can be changed.",409);
  if(staff.role==="doctor"&&appt.doctorId!==staff.doctorId){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Doctors can only manage their own appointments.",403);}
  if(action==="reschedule"){
   const newSlotId=clean(b?.newSlotId,100);if(!newSlotId||newSlotId===appt.slotId)return fail("VALIDATION_ERROR","Choose a different appointment slot.",400);
   const replacementId=makeId("appt"),rescheduleId=makeId("resh"),idempotency=makeId("idem");
   let batchResults;
   try{batchResults=await env.DB.batch([
    env.DB.prepare("UPDATE appointments SET status='cancelled' WHERE tenant_id=? AND id=? AND status='confirmed' AND NOT EXISTS(SELECT 1 FROM appointment_reschedule_history h WHERE h.tenant_id=appointments.tenant_id AND h.appointment_id=appointments.id)").bind(staff.tenantId,appointmentId),
    env.DB.prepare("INSERT INTO appointments(id,tenant_id,slot_id,doctor_id,service_id,patient_id,source,idempotency_key) SELECT ?,a.tenant_id,?,a.doctor_id,a.service_id,a.patient_id,'staff',? FROM appointments a WHERE a.tenant_id=? AND a.id=? AND a.status='cancelled' AND NOT EXISTS(SELECT 1 FROM appointment_reschedule_history h WHERE h.tenant_id=a.tenant_id AND h.appointment_id=a.id)").bind(replacementId,newSlotId,idempotency,staff.tenantId,appointmentId),
    env.DB.prepare("INSERT INTO appointment_reschedule_history(id,tenant_id,appointment_id,previous_slot_id,new_slot_id,reason,actor_staff_id) SELECT ?,?,?, ?,?,?,? WHERE EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=? AND a.id=? AND a.status='cancelled') AND NOT EXISTS(SELECT 1 FROM appointment_reschedule_history h WHERE h.tenant_id=? AND h.appointment_id=?)").bind(rescheduleId,staff.tenantId,appointmentId,appt.slotId,newSlotId,reason||null,staff.id,staff.tenantId,appointmentId,staff.tenantId,appointmentId)
   ])}catch{return fail("SLOT_UNAVAILABLE","New slot is unavailable; the appointment was not rescheduled.",409)}
   if(!batchResults[1]?.meta?.changes)return fail("CONFLICT","Appointment was already changed or rescheduled. Refresh the appointment list.",409);
   await audit(env,staff,"appointment.rescheduled","appointment",appointmentId);return reply({rescheduled:true,replacementAppointmentId:replacementId});
  }
  if(action==="cancel"||action==="complete"||action==="no_show"){
   if(action!=="cancel"&&!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins or the assigned doctor can complete appointments.",403);}
   const status=action==="cancel"?"cancelled":action==="complete"?"completed":"no_show";
   const r=await env.DB.prepare("UPDATE appointments SET status=? WHERE tenant_id=? AND id=? AND status='confirmed'").bind(status,staff.tenantId,appointmentId).run();if(!r.meta.changes)return fail("CONFLICT","Appointment is no longer confirmed.",409);
   await env.DB.prepare("UPDATE appointment_status_history SET reason=?,actor_staff_id=? WHERE tenant_id=? AND appointment_id=? AND id=(SELECT id FROM appointment_status_history WHERE tenant_id=? AND appointment_id=? ORDER BY created_at DESC LIMIT 1)").bind(reason||null,staff.id,staff.tenantId,appointmentId,staff.tenantId,appointmentId).run();
   await audit(env,staff,"appointment."+action,"appointment",appointmentId);return reply({updated:true,status});
  }
 }
 if(resource==="patients"&&url.pathname==="/api/clinic/patients/records"&&method==="POST"){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and doctors can upload patient records.",403);}
  if(!env.PATIENT_RECORDS)return fail("STORAGE_NOT_CONFIGURED","Private patient-record storage is not configured.",503);
  const patientId=clean(url.searchParams.get("patientId"),100),recordType=clean(req.headers.get("X-Record-Type"),32)||"document",displayName=clean(req.headers.get("X-Display-Name"),120),mediaType=(req.headers.get("Content-Type")||"").split(";")[0].toLowerCase();
  if(!patientId||!["document","lab_report","prescription_reference","other"].includes(recordType)||!displayName||!["application/pdf","image/jpeg","image/png"].includes(mediaType))return fail("VALIDATION_ERROR","Patient, record type, display name and PDF/JPEG/PNG content type are required.",400);
  const patient=await env.DB.prepare("SELECT id FROM patients WHERE tenant_id=? AND id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=patients.tenant_id AND a.patient_id=patients.id AND a.doctor_id=?))").bind(staff.tenantId,patientId,staff.role==="doctor"?staff.doctorId:null,staff.role==="doctor"?staff.doctorId:null).first();
  if(!patient)return fail("NOT_FOUND","Patient not found in your permitted clinic scope.",404);
  const bytes=await req.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>10*1024*1024)return fail("FILE_SIZE_INVALID","File must be between 1 byte and 10 MB.",413);
  const head=new Uint8Array(bytes.slice(0,8)),valid=mediaType==="application/pdf"?head[0]===37&&head[1]===80&&head[2]===68&&head[3]===70:mediaType==="image/jpeg"?head[0]===255&&head[1]===216&&head[2]===255:head[0]===137&&head[1]===80&&head[2]===78&&head[3]===71;
  if(!valid)return fail("FILE_TYPE_MISMATCH","File signature does not match the declared content type.",415);
  const id=makeId("prec"),key=staff.tenantId+"/"+patientId+"/"+id;await env.PATIENT_RECORDS.put(key,bytes,{httpMetadata:{contentType:mediaType,cacheControl:"private, no-store"},customMetadata:{tenantId:staff.tenantId,patientId,recordId:id}});
  try{await env.DB.prepare("INSERT INTO clinic_patient_record_refs(id,tenant_id,patient_id,object_key,record_type,display_name,media_type,size_bytes,uploaded_by_staff_id) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,staff.tenantId,patientId,key,recordType,displayName,mediaType,bytes.byteLength,staff.id).run()}catch{await env.PATIENT_RECORDS.delete(key);return fail("RECORD_SAVE_FAILED","Record metadata could not be saved.",500)}
  await audit(env,staff,"patient.record.uploaded","patient_record",id);return reply({recordId:id,displayName,mediaType,sizeBytes:bytes.byteLength},201);
 }
 if(resource==="patients"&&url.pathname==="/api/clinic/patients/records"&&method==="GET"){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and doctors can view patient records.",403);}
  const patientId=clean(url.searchParams.get("patientId"),100);if(!patientId)return fail("PATIENT_ID_REQUIRED","A patientId is required.",400);
  const rows=await env.DB.prepare("SELECT id,record_type AS recordType,display_name AS displayName,media_type AS mediaType,size_bytes AS sizeBytes,created_at AS createdAt FROM clinic_patient_record_refs r WHERE tenant_id=? AND patient_id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=r.tenant_id AND a.patient_id=r.patient_id AND a.doctor_id=?)) ORDER BY created_at DESC LIMIT 100").bind(staff.tenantId,patientId,staff.role==="doctor"?staff.doctorId:null,staff.role==="doctor"?staff.doctorId:null).all();
  await audit(env,staff,"patient.records.listed","patient",patientId);return reply({records:rows.results});
 }
 const recordMatch=url.pathname.match(/^\/api\/clinic\/patients\/records\/([a-f0-9_-]+)$/);
 if(resource==="patients"&&recordMatch&&method==="DELETE"){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and doctors can delete patient records.",403);}
  if(!env.PATIENT_RECORDS)return fail("STORAGE_NOT_CONFIGURED","Private patient-record storage is not configured.",503);
  const row=await env.DB.prepare("SELECT id,patient_id AS patientId,object_key AS objectKey FROM clinic_patient_record_refs WHERE tenant_id=? AND id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=clinic_patient_record_refs.tenant_id AND a.patient_id=clinic_patient_record_refs.patient_id AND a.doctor_id=?))").bind(staff.tenantId,recordMatch[1],staff.role==="doctor"?staff.doctorId:null,staff.role==="doctor"?staff.doctorId:null).first<{id:string;patientId:string;objectKey:string}>();
  if(!row)return fail("NOT_FOUND","Patient record not found in your permitted clinic scope.",404);
  await env.PATIENT_RECORDS.delete(row.objectKey);
  const removed=await env.DB.prepare("DELETE FROM clinic_patient_record_refs WHERE tenant_id=? AND id=?").bind(staff.tenantId,row.id).run();
  if(!removed.meta.changes)return fail("DELETE_FAILED","Record metadata could not be removed.",500);
  await audit(env,staff,"patient.record.deleted","patient_record",row.id);
  return reply({deleted:true,recordId:row.id});
 }
 if(resource==="patients"&&recordMatch&&method==="GET"){
  if(!admin(staff)&&staff.role!=="doctor"){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Only clinic admins and doctors can download patient records.",403);}
  if(!env.PATIENT_RECORDS)return fail("STORAGE_NOT_CONFIGURED","Private patient-record storage is not configured.",503);
  const row=await env.DB.prepare("SELECT id,patient_id AS patientId,object_key AS objectKey,display_name AS displayName,media_type AS mediaType FROM clinic_patient_record_refs WHERE tenant_id=? AND id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=clinic_patient_record_refs.tenant_id AND a.patient_id=clinic_patient_record_refs.patient_id AND a.doctor_id=?))").bind(staff.tenantId,recordMatch[1],staff.role==="doctor"?staff.doctorId:null,staff.role==="doctor"?staff.doctorId:null).first<{id:string;patientId:string;objectKey:string;displayName:string;mediaType:string}>();
  if(!row)return fail("NOT_FOUND","Patient record not found in your permitted clinic scope.",404);
  const object=await env.PATIENT_RECORDS.get(row.objectKey);if(!object)return fail("NOT_FOUND","Stored patient record is unavailable.",404);
  await audit(env,staff,"patient.record.downloaded","patient_record",row.id);
  return new Response(object.body,{headers:{"content-type":row.mediaType,"content-disposition":`attachment; filename*=UTF-8''${encodeURIComponent(row.displayName)}`,"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
 }
 if(resource==="patients"&&method==="GET"){
  if(staff.role==="doctor"&&!staff.doctorId){await audit(env,staff,"access.denied","authorization",path);return fail("FORBIDDEN","Doctor account is not linked to a doctor profile.",403);}
  const patientId=clean(url.searchParams.get("patientId"),100);if(!patientId)return fail("PATIENT_ID_REQUIRED","A patientId is required.",400);
  const patient=await env.DB.prepare("SELECT id,name,phone,created_at AS createdAt FROM patients WHERE tenant_id=? AND id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.tenant_id=patients.tenant_id AND a.patient_id=patients.id AND a.doctor_id=?))").bind(staff.tenantId,patientId,staff.role==="doctor"?staff.doctorId:null,staff.role==="doctor"?staff.doctorId:null).first();
  if(!patient)return fail("NOT_FOUND","Patient not found in your permitted clinic scope.",404);
  await audit(env,staff,"patient.record.viewed","patient",patientId);return reply({patient});
 }
 return fail("METHOD_NOT_ALLOWED","Method not allowed for this clinic resource.",405);
}
