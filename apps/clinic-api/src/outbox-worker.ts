import { nextDeliveryRetry, safeProviderErrorCode } from "../../agent-runtime/src/channels";

type Env = {
  DB: D1Database;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  META_WHATSAPP_TOKEN?: string;
  META_PHONE_NUMBER_ID?: string;
  META_GRAPH_VERSION?: string;
};
type OutboxRow = {
  id:string; tenant_id:string; channel:"email"|"whatsapp"; purpose:"transactional"|"marketing"|"support";
  recipient_ref:string; template_id:string|null; payload_json:string; idempotency_key:string;
  attempts:number; provider_message_id:string|null;
};
const encoder = new TextEncoder();
async function hash(value:string):Promise<string>{
  const bytes=await crypto.subtle.digest("SHA-256",encoder.encode(value.trim().toLowerCase()));
  return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
}
function safeCode(value:unknown):string {
  if(value instanceof Error) return safeProviderErrorCode(value.message);
  return "PROVIDER_ERROR";
}
async function sendEmail(env:Env,row:OutboxRow,payload:Record<string,unknown>):Promise<string>{
  if(!env.RESEND_API_KEY||!env.RESEND_FROM) throw new Error("EMAIL_PROVIDER_NOT_CONFIGURED");
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",
    headers:{"authorization":"Bearer "+env.RESEND_API_KEY,"content-type":"application/json","idempotency-key":row.idempotency_key},
    body:JSON.stringify({from:env.RESEND_FROM,to:[row.recipient_ref],subject:String(payload.subject||"Clinic update").slice(0,180),text:String(payload.text||"").slice(0,8000),html:typeof payload.html==="string"?payload.html.slice(0,12000):undefined}),
    signal:AbortSignal.timeout(15000),
  });
  const data=await response.json().catch(()=>({})) as {id?:string};
  if(!response.ok||!data.id) throw new Error("EMAIL_PROVIDER_"+response.status);
  return data.id;
}
async function sendWhatsApp(env:Env,row:OutboxRow,payload:Record<string,unknown>):Promise<string>{
  if(!env.META_WHATSAPP_TOKEN||!env.META_PHONE_NUMBER_ID) throw new Error("WHATSAPP_PROVIDER_NOT_CONFIGURED");
  const templateName=typeof payload.providerTemplateName==="string"?payload.providerTemplateName:"";
  if(!templateName||!Array.isArray(payload.components)) throw new Error("WHATSAPP_APPROVED_TEMPLATE_REQUIRED");
  const version=env.META_GRAPH_VERSION||"v23.0";
  const response=await fetch("https://graph.facebook.com/"+version+"/"+encodeURIComponent(env.META_PHONE_NUMBER_ID)+"/messages",{
    method:"POST",
    headers:{"authorization":"Bearer "+env.META_WHATSAPP_TOKEN,"content-type":"application/json"},
    body:JSON.stringify({messaging_product:"whatsapp",to:row.recipient_ref.replace(/\\D/g,""),type:"template",template:{name:templateName,language:{code:String(payload.languageCode||"en")},components:payload.components}}),
    signal:AbortSignal.timeout(15000),
  });
  const data=await response.json().catch(()=>({})) as {messages?:Array<{id?:string}>};
  const providerId=data.messages?.[0]?.id;
  if(!response.ok||!providerId) throw new Error("WHATSAPP_PROVIDER_"+response.status);
  return providerId;
}
async function processOne(env:Env,row:OutboxRow):Promise<void>{
  const recipientHash=await hash(row.recipient_ref);
  const consent=await env.DB.prepare("SELECT transactional_allowed,marketing_allowed,revoked_at FROM clinic_channel_consents WHERE tenant_id=? AND recipient_hash=? AND channel=?")
    .bind(row.tenant_id,recipientHash,row.channel).first<{transactional_allowed:number;marketing_allowed:number;revoked_at:string|null}>();
  const allowed=!!consent&&!consent.revoked_at&&(row.purpose==="marketing"?consent.marketing_allowed===1:consent.transactional_allowed===1);
  if(!allowed){
    await env.DB.prepare("UPDATE clinic_message_outbox SET status='cancelled',last_error_code='CONSENT_NOT_GRANTED',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='sending'").bind(row.id).run();
    return;
  }
  if(row.template_id){
    const template=await env.DB.prepare("SELECT channel,purpose,approved,active FROM clinic_message_templates WHERE tenant_id=? AND id=?")
      .bind(row.tenant_id,row.template_id).first<{channel:string;purpose:string;approved:number;active:number}>();
    if(!template||template.channel!==row.channel||template.purpose!==row.purpose||template.active!==1||(row.channel==="whatsapp"&&template.approved!==1)){
      await env.DB.prepare("UPDATE clinic_message_outbox SET status='dead_letter',last_error_code='TEMPLATE_NOT_APPROVED_OR_INVALID',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='sending'").bind(row.id).run();
      return;
    }
  }
  let payload:Record<string,unknown>;
  try{const parsed=JSON.parse(row.payload_json) as unknown;if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error();payload=parsed as Record<string,unknown>;}
  catch{
    await env.DB.prepare("UPDATE clinic_message_outbox SET status='dead_letter',last_error_code='INVALID_PAYLOAD',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(row.id).run();return;
  }
  try{
    const providerId=row.channel==="email"?await sendEmail(env,row,payload):await sendWhatsApp(env,row,payload);
    await env.DB.batch([
      env.DB.prepare("UPDATE clinic_message_outbox SET status='sent',provider_message_id=?,last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='sending'").bind(providerId,row.id),
      env.DB.prepare("UPDATE clinic_message_delivery_logs SET status='sent',provider_message_id=?,failure_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND idempotency_key=?").bind(providerId,row.tenant_id,row.idempotency_key),
    ]);
  }catch(error){
    const code=safeCode(error);
    const retry=nextDeliveryRetry(row.attempts);
    const status=retry.deadLetter?"dead_letter":"queued";
    await env.DB.batch([
      env.DB.prepare("UPDATE clinic_message_outbox SET status=?,next_attempt_at=?,last_error_code=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='sending'")
        .bind(status,retry.nextAttemptAt,code,row.id),
      env.DB.prepare("UPDATE clinic_message_delivery_logs SET status='failed',failure_code=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND idempotency_key=?")
        .bind(code,row.tenant_id,row.idempotency_key),
    ]);
  }
}
/** Scheduled, bounded worker. No provider is called unless its secrets and recipient consent exist. */
export async function dispatchDueMessages(env:Env):Promise<void>{
  const due=await env.DB.prepare("SELECT id,tenant_id,channel,purpose,recipient_ref,template_id,payload_json,idempotency_key,attempts,provider_message_id FROM clinic_message_outbox WHERE status='queued' AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY created_at LIMIT 10")
    .all<OutboxRow>();
  for(const row of due.results){
    const claim=await env.DB.prepare("UPDATE clinic_message_outbox SET status='sending',attempts=attempts+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='queued'").bind(row.id).run();
    if((claim.meta?.changes??0)!==1) continue;
    await processOne(env,{...row,attempts:row.attempts+1});
  }
}
