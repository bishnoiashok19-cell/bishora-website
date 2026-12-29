type WorkerEnv={DB:D1Database;PROVIDER_TOKEN_ENCRYPTION_KEY?:string};
const encoder=new TextEncoder();
const id=(p:string)=>p+"_"+crypto.randomUUID().replace(/-/g,"");
const b64=(v:Uint8Array)=>{let s="";for(const x of v)s+=String.fromCharCode(x);return btoa(s)};
function bytes(v:string):ArrayBuffer{const raw=atob(v),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out.buffer}
async function unseal(env:WorkerEnv,value:string){const p=value.split(".");if(p.length!==3||p[0]!=="v1")throw new Error("CREDENTIAL_INVALID");const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const digest=await crypto.subtle.digest("SHA-256",encoder.encode(secret));const key=await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["decrypt"]);return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(p[1])},key,bytes(p[2])))}
async function seal(env:WorkerEnv,value:string){const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const digest=await crypto.subtle.digest("SHA-256",encoder.encode(secret));const key=await crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(value));return "v1."+b64(iv)+"."+b64(new Uint8Array(cipher))}
const clean=(v:unknown,max=180)=>typeof v==="string"?v.trim().slice(0,max):"";
function orderProjection(provider:"shopify"|"woocommerce",payload:any){
 const woo=provider==="woocommerce";
 const orderId=String(woo?payload.id:payload.admin_graphql_api_id||payload.id||"").slice(0,180);
 const orderNumber=String(woo?payload.number:payload.name||payload.order_number||payload.id||"").slice(0,80);
 const status=String(woo?payload.status:payload.cancelled_at?"cancelled":payload.fulfillment_status||payload.financial_status||"open").slice(0,80);
 const email=clean(woo?payload.billing?.email:payload.email,180).toLowerCase();
 const phone=clean(woo?payload.billing?.phone:payload.phone,40);
 const fulfillment=woo?String(payload.status||""):String(payload.fulfillment_status||"unfulfilled");
 const tracking=woo?(payload.shipping_lines||[]).flatMap((x:any)=>(x.meta_data||[]).filter((m:any)=>/tracking/i.test(String(m.key))).map((m:any)=>({value:String(m.value).slice(0,200)}))):(payload.fulfillments||[]).flatMap((x:any)=>(x.tracking_numbers||[]).map((number:string)=>({number:String(number).slice(0,120),url:(x.tracking_urls||[])[0]||null,company:x.tracking_company||null})));
 return {orderId,orderNumber,status,financialStatus:clean(woo?payload.transaction_id?payload.status:payload.status:payload.financial_status,80),fulfillmentStatus:fulfillment,estimatedDeliveryAt:clean(payload.estimated_delivery_at,80)||null,tracking:JSON.stringify(tracking).slice(0,3000),email,phone,updatedAt:clean(woo?payload.date_modified:payload.updated_at,80)||null};
}
/** Project verified webhook inbox events into tenant-scoped order snapshots and notification outbox records. */
export async function processEcommerceWebhookEvents(env:WorkerEnv,limit=25){
 const rows=await env.DB.prepare("SELECT id,tenant_id AS tenantId,provider,external_event_id AS eventId,topic,payload_json AS payloadJson FROM customer_ecommerce_webhook_events WHERE processing_status IN ('received','failed') AND attempts<8 ORDER BY received_at LIMIT ?").bind(Math.min(Math.max(limit,1),100)).all<any>();
 let processed=0,ignored=0,failed=0;
 for(const row of rows.results){
  const claim=await env.DB.prepare("UPDATE customer_ecommerce_webhook_events SET processing_status='failed',attempts=attempts+1,last_error_code=NULL WHERE id=? AND processing_status IN ('received','failed') AND attempts<8").bind(row.id).run();
  if(!claim.meta.changes)continue;
  try{
   const payload=JSON.parse(await unseal(env,row.payloadJson)),provider=row.provider as "shopify"|"woocommerce";
   if((provider!=="shopify"&&provider!=="woocommerce")||!payload||typeof payload!=="object"||Array.isArray(payload))throw new Error("WEBHOOK_PAYLOAD_INVALID");
   const projected=orderProjection(provider,payload);
   if(!projected.orderId||!projected.orderNumber){await env.DB.prepare("UPDATE customer_ecommerce_webhook_events SET processing_status='ignored',processed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(row.id).run();ignored++;continue}
   const emailCipher=projected.email?await seal(env,projected.email):null,phoneCipher=projected.phone?await seal(env,projected.phone):null;
   await env.DB.prepare("INSERT INTO customer_ecommerce_order_snapshots(id,tenant_id,provider,external_order_id,order_number,status,financial_status,fulfillment_status,estimated_delivery_at,tracking_json,encrypted_customer_email,encrypted_customer_phone,last_event_id,provider_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,provider,external_order_id) DO UPDATE SET order_number=excluded.order_number,status=excluded.status,financial_status=excluded.financial_status,fulfillment_status=excluded.fulfillment_status,estimated_delivery_at=excluded.estimated_delivery_at,tracking_json=excluded.tracking_json,encrypted_customer_email=COALESCE(excluded.encrypted_customer_email,customer_ecommerce_order_snapshots.encrypted_customer_email),encrypted_customer_phone=COALESCE(excluded.encrypted_customer_phone,customer_ecommerce_order_snapshots.encrypted_customer_phone),last_event_id=excluded.last_event_id,provider_updated_at=excluded.provider_updated_at,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("eos"),row.tenantId,provider,projected.orderId,projected.orderNumber,projected.status,projected.financialStatus,projected.fulfillmentStatus,projected.estimatedDeliveryAt,projected.tracking,emailCipher,phoneCipher,row.eventId,projected.updatedAt).run();
   const cancelled=provider==="shopify"?row.topic==="orders/cancelled"||!!payload.cancelled_at:row.topic==="order.deleted"||payload.status==="cancelled";
   if(cancelled&&(emailCipher||phoneCipher)){
    const eventKey=provider+":"+row.eventId;
    const message="Order "+projected.orderNumber+" has been cancelled. If you did not request this, please contact the store.";
    if(emailCipher)await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_notification_outbox(id,tenant_id,event_key,event_type,channel,encrypted_recipient,payload_json) VALUES(?,?,?,'ecommerce.order.cancelled','email',?,?)").bind(id("enot"),row.tenantId,eventKey,emailCipher,JSON.stringify({orderName:projected.orderNumber,status:"cancelled",subject:"Order cancelled — "+projected.orderNumber,message})).run();
    if(phoneCipher)await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_notification_outbox(id,tenant_id,event_key,event_type,channel,encrypted_recipient,payload_json) VALUES(?,?,?,'ecommerce.order.cancelled','whatsapp',?,?)").bind(id("enot"),row.tenantId,eventKey,phoneCipher,JSON.stringify({orderName:projected.orderNumber,status:"cancelled",message})).run();
   }
   await env.DB.prepare("UPDATE customer_ecommerce_webhook_events SET processing_status='processed',processed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(row.id).run();processed++;
  }catch{
   // Keep the event retryable without storing provider response bodies or customer payload in logs.
   await env.DB.prepare("UPDATE customer_ecommerce_webhook_events SET processing_status='failed',last_error_code='WEBHOOK_PROCESSING_FAILED' WHERE id=? AND processing_status='failed'").bind(row.id).run();failed++;
  }
 }
 return {processed,ignored,failed};
}
