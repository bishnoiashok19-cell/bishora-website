import { hashProviderEventId, normalizeDeliveryStatus, verifyHmacWebhook } from "./channel-webhooks";
type WebhookEnv={DB:D1Database;META_WEBHOOK_APP_SECRET?:string;EMAIL_WEBHOOK_SECRET?:string};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function handleProviderWebhook(request:Request,env:WebhookEnv):Promise<Response|null>{
 const path=new URL(request.url).pathname;
 const channel=path==="/api/webhooks/whatsapp"?"whatsapp":path==="/api/webhooks/email"?"email":null;
 if(!channel)return null;
 if(request.method!=="POST")return json({error:"METHOD_NOT_ALLOWED"},405);
 const raw=await request.text();
 if(raw.length>256_000)return json({error:"PAYLOAD_TOO_LARGE"},413);
 const secret=channel==="whatsapp"?env.META_WEBHOOK_APP_SECRET:env.EMAIL_WEBHOOK_SECRET;
 const signature=request.headers.get(channel==="whatsapp"?"x-hub-signature-256":"x-bishora-signature");
 if(!await verifyHmacWebhook(raw,signature,secret))return json({error:"INVALID_SIGNATURE"},401);
 let body:unknown;
 try{body=JSON.parse(raw);}catch{return json({error:"INVALID_JSON"},400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"INVALID_EVENT"},400);
 const event=body as Record<string,unknown>;
 // Providers must be configured to deliver this normalized, minimal event envelope.
 const eventId=typeof event.eventId==="string"?event.eventId:"";
 const providerMessageId=typeof event.providerMessageId==="string"?event.providerMessageId:"";
 const status=normalizeDeliveryStatus(event.status);
 if(!eventId||!providerMessageId||!status||eventId.length>200||providerMessageId.length>200)return json({error:"INVALID_EVENT"},400);
 const eventHash=await hashProviderEventId(eventId);
 const inserted=await env.DB.prepare("INSERT OR IGNORE INTO clinic_provider_webhook_events(id,channel,provider_event_hash) VALUES(?,?,?)")
  .bind("evt_"+eventHash.slice(0,40),channel,eventHash).run();
 if((inserted.meta?.changes??0)!==1)return json({accepted:true,duplicate:true});
 const update=await env.DB.prepare("UPDATE clinic_message_outbox SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE channel=? AND provider_message_id=? AND status IN ('sent','delivered')")
  .bind(status==="read"?"delivered":status==="undeliverable"?"failed":status,channel,providerMessageId).run();
 await env.DB.prepare("UPDATE clinic_message_delivery_logs SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE channel=? AND provider_message_id=?")
  .bind(status,channel,providerMessageId).run();
 return json({accepted:true,matched: update.meta?.changes??0});
}
