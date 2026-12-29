type WooEnv={DB:D1Database;PROVIDER_TOKEN_ENCRYPTION_KEY?:string};
type WooPrincipal={tenantId:string;userId:string;role:string};
type WooStore={tenantId:string;storeUrl:string;encryptedConsumerKey:string;encryptedConsumerSecret:string;encryptedWebhookSecret:string|null;status:string};
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const id=(p:string)=>p+"_"+crypto.randomUUID().replace(/-/g,"");
const clean=(v:unknown,n=200)=>typeof v==="string"?v.trim().slice(0,n):"";
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
const enc=new TextEncoder(),dec=new TextDecoder();
function b64(v:Uint8Array){let s="";for(const x of v)s+=String.fromCharCode(x);return btoa(s)}
function unb64(v:string){const s=atob(v);return Uint8Array.from(s,c=>c.charCodeAt(0))}
async function cryptoKey(env:WooEnv){const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const digest=await crypto.subtle.digest("SHA-256",enc.encode(secret));return crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function seal(env:WooEnv,value:string){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},await cryptoKey(env),enc.encode(value));return "v1."+b64(iv)+"."+b64(new Uint8Array(cipher))}
async function unseal(env:WooEnv,value:string){const p=value.split(".");if(p.length!==3||p[0]!=="v1")throw new Error("CREDENTIAL_INVALID");return dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(p[1])},await cryptoKey(env),unb64(p[2])))}
function safeStoreUrl(value:string){try{const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||!u.hostname.includes(".")||u.hostname==="localhost"||u.hostname.endsWith(".local")||/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname))return null;u.pathname=u.pathname.replace(/\/+$/,"");return u.toString().replace(/\/$/,"")}catch{return null}}
async function getStore(db:D1Database,tenantId:string){return db.prepare("SELECT tenant_id AS tenantId,store_url AS storeUrl,encrypted_consumer_key AS encryptedConsumerKey,encrypted_consumer_secret AS encryptedConsumerSecret,encrypted_webhook_secret AS encryptedWebhookSecret,status FROM customer_woocommerce_store_connections WHERE tenant_id=? AND status='connected'").bind(tenantId).first<WooStore>()}
async function wooRequest(env:WooEnv,store:WooStore,path:string,method="GET",payload?:unknown){
 const [key,secret]=await Promise.all([unseal(env,store.encryptedConsumerKey),unseal(env,store.encryptedConsumerSecret)]);
 const url=new URL(store.storeUrl+"/wp-json/wc/v3/"+path.replace(/^\/+/, ""));
 const response=await fetch(url.toString(),{method,redirect:"error",headers:{"authorization":"Basic "+btoa(key+":"+secret),"accept":"application/json","content-type":"application/json"},...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
 if(response.status===401||response.status===403)throw new Error("WOOCOMMERCE_AUTH_FAILED");
 if(response.status===429||response.status>=500)throw new Error("WOOCOMMERCE_TEMPORARY_FAILURE");
 if(!response.ok)throw new Error("WOOCOMMERCE_REQUEST_REJECTED");
 return response.status===204?null:await response.json() as any;
}
async function digest(value:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value)))].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function audit(env:WooEnv,p:WooPrincipal,action:string,resource:string){await env.DB.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(id("aud"),p.tenantId,p.userId,action,"woocommerce",resource).run()}
function providerFail(cause:unknown){const code=cause instanceof Error?cause.message:"";if(code==="PROVIDER_ENCRYPTION_NOT_CONFIGURED")return fail(code,"Configure PROVIDER_TOKEN_ENCRYPTION_KEY as a Worker secret (32+ characters).",503);if(code==="WOOCOMMERCE_AUTH_FAILED")return fail(code,"WooCommerce rejected the REST API credentials. Check the key permissions.",502);if(code==="WOOCOMMERCE_TEMPORARY_FAILURE")return fail(code,"WooCommerce is temporarily unavailable. Retry later.",503);if(code==="WOOCOMMERCE_REFUND_REJECTED")return fail(code,"WooCommerce rejected the refund request. No successful refund was recorded.",409);return fail("WOOCOMMERCE_PROVIDER_ERROR","The WooCommerce store could not complete this request.",502)}
export async function handleWooCommerceRoutes(req:Request,env:WooEnv,p:WooPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/customer/ecommerce/woocommerce/store"&&method==="GET"){
  if(!canRead)return fail("FORBIDDEN","Store settings access denied.",403);
  const store=await getStore(env.DB,p.tenantId);return out({provider:"woocommerce",store:store?{storeUrl:store.storeUrl,status:store.status}:null});
 }
 if(path==="/api/customer/ecommerce/woocommerce/store"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can connect WooCommerce.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,storeUrl=safeStoreUrl(clean(b?.storeUrl,500)),consumerKey=clean(b?.consumerKey,300),consumerSecret=clean(b?.consumerSecret,300),webhookSecret=clean(b?.webhookSecret,300);
  if(!b||Object.keys(b).some(k=>!["storeUrl","consumerKey","consumerSecret","webhookSecret"].includes(k))||!storeUrl||!consumerKey.startsWith("ck_")||!consumerSecret.startsWith("cs_"))return fail("VALIDATION_ERROR","Provide an HTTPS store URL and WooCommerce REST API consumer key/secret.",400);
  try{
   const candidate:WooStore={tenantId:p.tenantId,storeUrl,encryptedConsumerKey:await seal(env,consumerKey),encryptedConsumerSecret:await seal(env,consumerSecret),encryptedWebhookSecret:webhookSecret?await seal(env,webhookSecret):null,status:"connected"};
   const probe=await wooRequest(env,candidate,"products?per_page=1");
   if(!Array.isArray(probe))throw new Error("WOOCOMMERCE_REQUEST_REJECTED");
   await env.DB.prepare("INSERT INTO customer_woocommerce_store_connections(id,tenant_id,store_url,encrypted_consumer_key,encrypted_consumer_secret,encrypted_webhook_secret,status,connected_by) VALUES(?,?,?,?,?,?,'connected',?) ON CONFLICT(tenant_id) DO UPDATE SET store_url=excluded.store_url,encrypted_consumer_key=excluded.encrypted_consumer_key,encrypted_consumer_secret=excluded.encrypted_consumer_secret,encrypted_webhook_secret=excluded.encrypted_webhook_secret,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("woo"),p.tenantId,storeUrl,candidate.encryptedConsumerKey,candidate.encryptedConsumerSecret,candidate.encryptedWebhookSecret,p.userId).run();
   await audit(env,p,"ecommerce.woocommerce.connected",storeUrl);return out({connected:true,provider:"woocommerce",storeUrl},201);
  }catch(cause){return providerFail(cause)}
 }
 if(path==="/api/customer/ecommerce/woocommerce/store"&&method==="DELETE"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can disconnect WooCommerce.",403);
  await env.DB.prepare("UPDATE customer_woocommerce_store_connections SET status='disconnected',encrypted_consumer_key='',encrypted_consumer_secret='',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=?").bind(p.tenantId).run();await audit(env,p,"ecommerce.woocommerce.disconnected",p.tenantId);return out({disconnected:true});
 }
 const store=await getStore(env.DB,p.tenantId);if(!store)return null;
 if(path==="/api/customer/ecommerce/woocommerce/products/search"&&method==="POST"){
  if(!canRead)return fail("FORBIDDEN","Product search access denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,q=clean(b?.query,100);
  if(!b||Object.keys(b).some(k=>k!=="query")||q.length<2)return fail("VALIDATION_ERROR","Search query must contain 2–100 characters.",400);
  try{const rows=await wooRequest(env,store,"products?search="+encodeURIComponent(q)+"&per_page=20");return out({provider:"woocommerce",products:(Array.isArray(rows)?rows:[]).map((x:any)=>({id:x.id,name:x.name,description:String(x.short_description||x.description||"").replace(/<[^>]*>/g,"").slice(0,1200),sku:x.sku,price:x.price,regularPrice:x.regular_price,stockStatus:x.stock_status,permalink:x.permalink,images:(x.images||[]).slice(0,3).map((i:any)=>i.src)}))})}catch(cause){return providerFail(cause)}
 }
 if(path==="/api/customer/ecommerce/woocommerce/orders/lookup"&&method==="POST"){
  if(!canRead)return fail("FORBIDDEN","Order lookup access denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,orderId=clean(b?.orderId,30),email=clean(b?.email,180).toLowerCase(),postcode=clean(b?.postcode,20).toUpperCase().replace(/\s+/g,"");
  if(!b||Object.keys(b).some(k=>!["orderId","email","postcode"].includes(k))||!/^\d+$/.test(orderId)||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)||postcode.length<3)return fail("VALIDATION_ERROR","Order ID, customer email and billing postcode are required.",400);
  try{const rows=await wooRequest(env,store,"orders/"+encodeURIComponent(orderId));if(String(rows.id)!==orderId||String(rows.billing?.email||"").toLowerCase()!==email||String(rows.billing?.postcode||"").toUpperCase().replace(/\s+/g,"")!==postcode)return fail("ORDER_NOT_FOUND","No matching order was found for those verification details.",404);return out({verified:true,provider:"woocommerce",order:{id:rows.id,number:rows.number,status:rows.status,dateCreated:rows.date_created,total:rows.total,currency:rows.currency,items:(rows.line_items||[]).map((x:any)=>({id:x.id,name:x.name,sku:x.sku,quantity:x.quantity,total:x.total})),shipping:(rows.shipping_lines||[]).map((x:any)=>({method:x.method_title,tracking:[]})),customerNote:rows.customer_note||""}})}catch(cause){if(cause instanceof Error&&cause.message==="WOOCOMMERCE_REQUEST_REJECTED")return fail("ORDER_NOT_FOUND","Order could not be found.",404);return providerFail(cause)}
 }
 const cancel=path.match(/^\/api\/customer\/ecommerce\/woocommerce\/orders\/(\d+)\/cancel$/);
 if(cancel&&method==="POST"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only managers can cancel WooCommerce orders.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,key=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!b||Object.keys(b).some(k=>!["email","postcode","confirm","idempotencyKey"].includes(k))||b.confirm!==true||key.length<8)return fail("EXPLICIT_CONFIRMATION_REQUIRED","Explicit customer confirmation and an idempotency key are required.",400);
  const email=clean(b.email,180).toLowerCase(),postcode=clean(b.postcode,20).toUpperCase().replace(/\s+/g,"");
  try{
   const action=await env.DB.prepare("SELECT id,status,result_json AS result FROM customer_woocommerce_action_log WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
   if(action){let result:any={};try{result=JSON.parse(action.result||"{}")}catch{}return out({cancelled:action.status==="succeeded",replayed:true,...result})}
   const order=await wooRequest(env,store,"orders/"+cancel[1]);if(String(order.billing?.email||"").toLowerCase()!==email||String(order.billing?.postcode||"").toUpperCase().replace(/\s+/g,"")!==postcode)return fail("ORDER_VERIFICATION_FAILED","Order verification failed.",403);
   if(!["pending","processing","on-hold"].includes(order.status))return fail("ORDER_NOT_CANCELLABLE","Only pending or processing orders can be cancelled.",409);
   const actionId=id("wooact");await env.DB.prepare("INSERT INTO customer_woocommerce_action_log(id,tenant_id,action,external_order_id,idempotency_key,status,created_by) VALUES(?,?, 'order_cancel',?,?,'started',?)").bind(actionId,p.tenantId,String(order.id),key,p.userId).run();
   const result=await wooRequest(env,store,"orders/"+cancel[1],"PUT",{status:"cancelled"});
   await env.DB.prepare("UPDATE customer_woocommerce_action_log SET status='succeeded',result_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(JSON.stringify({orderId:result.id,status:result.status}),actionId).run();await audit(env,p,"ecommerce.woocommerce.order.cancelled",String(order.id));return out({cancelled:true,orderId:result.id,status:result.status});
  }catch(cause){return providerFail(cause)}
 }

 // Customer return intake: verify ownership against the live WooCommerce order.
 if(path==="/api/customer/ecommerce/woocommerce/returns"&&method==="POST"){
  if(!canRead)return fail("FORBIDDEN","Return request access denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const orderId=clean(b?.orderId,30),email=clean(b?.email,180).toLowerCase(),postcode=clean(b?.postcode,20).toUpperCase().replace(/\s+/g,""),reason=clean(b?.reason,80),note=clean(b?.note,500),key=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  const items=Array.isArray(b?.items)?b.items:[],cleanItems=items.map((x:any)=>({itemId:String(x?.itemId||""),quantity:Number(x?.quantity)}));
  if(!b||Object.keys(b).some(k=>!["orderId","email","postcode","reason","note","items","idempotencyKey"].includes(k))||!/^[0-9]+$/.test(orderId)||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)||postcode.length<3||reason.length<3||key.length<8||cleanItems.length<1||cleanItems.length>20||cleanItems.some(x=>!/^\d+$/.test(x.itemId)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>100))return fail("VALIDATION_ERROR","Verified order details, a reason, one or more valid line items and an idempotency key are required.",400);
  try{
   const prior=await env.DB.prepare("SELECT id,status,order_id AS orderId FROM customer_woocommerce_return_requests WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
   if(prior)return out({created:false,replayed:true,returnRequest:{id:prior.id,status:prior.status,orderId:prior.orderId}});
   const order=await wooRequest(env,store,"orders/"+encodeURIComponent(orderId));
   if(String(order.id)!==orderId||String(order.billing?.email||"").toLowerCase()!==email||String(order.billing?.postcode||"").toUpperCase().replace(/\s+/g,"")!==postcode)return fail("ORDER_NOT_FOUND","No matching order was found for those verification details.",404);
   if(!["completed","processing"].includes(String(order.status)))return fail("ORDER_NOT_RETURNABLE","Only completed or processing orders can be submitted for return review.",409);
   const selected=[] as Array<{itemId:string;productId:number;name:string;quantity:number;refundAmount:string}>;
   for(const item of cleanItems){
    const line=(order.line_items||[]).find((x:any)=>String(x.id)===item.itemId);
    if(!line||item.quantity>Number(line.quantity||0)-Number(line.refunded_quantity||0))return fail("RETURN_QUANTITY_INVALID","A requested item or quantity is not eligible for return.",409);
    const lineTotal=Number(line.total||0),remaining=Number(line.quantity||0)-Number(line.refunded_quantity||0);
    if(!Number.isFinite(lineTotal)||remaining<1)return fail("RETURN_AMOUNT_UNAVAILABLE","The eligible return amount could not be verified.",409);
    selected.push({itemId:item.itemId,productId:Number(line.product_id||0),name:String(line.name||"").slice(0,160),quantity:item.quantity,refundAmount:(lineTotal/remaining*item.quantity).toFixed(2)});
   }
   const returnId=id("wooret");
   await env.DB.prepare("INSERT INTO customer_woocommerce_return_requests(id,tenant_id,order_id,order_number,customer_email_hash,items_json,reason,customer_note,status,idempotency_key,created_by) VALUES(?,?,?,?,?,?,?,?,'requested',?,?)").bind(returnId,p.tenantId,orderId,String(order.number||orderId),await digest(email),JSON.stringify(selected),reason,note,key,p.userId).run();
   await audit(env,p,"ecommerce.woocommerce.return.requested",returnId);
   return out({created:true,returnRequest:{id:returnId,status:"requested",orderId,orderNumber:order.number,items:selected.map(x=>({name:x.name,quantity:x.quantity})),reason}},201);
  }catch(cause){return providerFail(cause)}
 }
 if(path==="/api/customer/ecommerce/woocommerce/returns"&&method==="GET"){
  if(!canRead)return fail("FORBIDDEN","Return request access denied.",403);
  const status=clean(url.searchParams.get("status"),20);
  if(status&&!["requested","approved","rejected","refunded"].includes(status))return fail("VALIDATION_ERROR","Return status is invalid.",400);
  const rows=status?await env.DB.prepare("SELECT id,order_id AS orderId,order_number AS orderNumber,items_json AS items,reason,customer_note AS customerNote,status,created_at AS createdAt,reviewed_at AS reviewedAt FROM customer_woocommerce_return_requests WHERE tenant_id=? AND status=? ORDER BY created_at DESC LIMIT 100").bind(p.tenantId,status).all<any>():await env.DB.prepare("SELECT id,order_id AS orderId,order_number AS orderNumber,items_json AS items,reason,customer_note AS customerNote,status,created_at AS createdAt,reviewed_at AS reviewedAt FROM customer_woocommerce_return_requests WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100").bind(p.tenantId).all<any>();
  return out({returns:rows.results.map((x:any)=>({...x,items:JSON.parse(x.items||"[]")}))});
 }
 const reviewReturn=path.match(/^\/api\/customer\/ecommerce\/woocommerce\/returns\/([A-Za-z0-9_-]+)$/);
 if(reviewReturn&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can approve or reject returns.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=clean(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["approved","rejected"].includes(status))return fail("VALIDATION_ERROR","Return status must be approved or rejected.",400);
  const changed=await env.DB.prepare("UPDATE customer_woocommerce_return_requests SET status=?,reviewed_by=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='requested'").bind(status,p.userId,p.tenantId,reviewReturn[1]).run();
  if(!changed.meta.changes)return fail("RETURN_NOT_FOUND_OR_REVIEWED","Return request was not found or already reviewed.",404);
  await audit(env,p,"ecommerce.woocommerce.return."+status,reviewReturn[1]);return out({updated:true,status});
 }
 const refundReturn=path.match(/^\/api\/customer\/ecommerce\/woocommerce\/returns\/([A-Za-z0-9_-]+)\/refund$/);
 if(refundReturn&&method==="POST"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can issue WooCommerce refunds.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,key=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!b||Object.keys(b).some(k=>k!=="idempotencyKey")||key.length<8)return fail("IDEMPOTENCY_KEY_REQUIRED","A unique idempotency key of at least 8 characters is required.",400);
  try{
   const prior=await env.DB.prepare("SELECT id,status,refund_id AS refundId,result_json AS result FROM customer_woocommerce_refund_actions WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
   if(prior)return out({refunded:prior.status==="succeeded",replayed:true,refundId:prior.refundId||null,result:JSON.parse(prior.result||"{}")});
   const row=await env.DB.prepare("SELECT id,order_id AS orderId,items_json AS items,reason,status FROM customer_woocommerce_return_requests WHERE tenant_id=? AND id=?").bind(p.tenantId,refundReturn[1]).first<any>();
   if(!row)return fail("RETURN_NOT_FOUND","Return request not found.",404);
   if(row.status!=="approved")return fail("RETURN_NOT_APPROVED","A manager must approve this return before issuing a refund.",409);
   const items=JSON.parse(row.items||"[]") as Array<{itemId:string;quantity:number;refundAmount:string}>,amount=items.reduce((sum,x)=>sum+Number(x.refundAmount),0);
   if(!Number.isFinite(amount)||amount<=0)return fail("REFUND_AMOUNT_UNAVAILABLE","A safe refund amount could not be calculated.",409);
   const actionId=id("woorefnd");
   await env.DB.prepare("INSERT INTO customer_woocommerce_refund_actions(id,tenant_id,return_id,order_id,idempotency_key,status,created_by) VALUES(?,?,?,?,?,'started',?)").bind(actionId,p.tenantId,row.id,row.orderId,key,p.userId).run();
   const result=await wooRequest(env,store,"orders/"+encodeURIComponent(row.orderId)+"/refunds","POST",{amount:amount.toFixed(2),reason:"Approved BISHORA return: "+String(row.reason).slice(0,80),line_items:items.map(x=>({id:Number(x.itemId),quantity:x.quantity,refund_total:x.refundAmount})),api_refund:true});
   if(!result?.id)throw new Error("WOOCOMMERCE_REFUND_REJECTED");
   await env.DB.batch([
    env.DB.prepare("UPDATE customer_woocommerce_refund_actions SET status='succeeded',refund_id=?,result_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(String(result.id),JSON.stringify({amount:amount.toFixed(2),currency:result.currency||null}),actionId),
    env.DB.prepare("UPDATE customer_woocommerce_return_requests SET status='refunded',refund_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='approved'").bind(String(result.id),p.tenantId,row.id),
   ]);
   await audit(env,p,"ecommerce.woocommerce.refund.created",row.id);
   return out({refunded:true,refundId:result.id,amount:amount.toFixed(2),currency:result.currency||null});
  }catch(cause){return providerFail(cause)}
 }

 return null;
}


/** Accept signed WooCommerce webhooks into the shared tenant-scoped event inbox. */
export async function handleWooCommerceWebhook(req:Request,env:WooEnv):Promise<Response|null>{
 const url=new URL(req.url);if(url.pathname!=="/api/webhooks/woocommerce"||req.method!=="POST")return null;
 const source=clean(req.headers.get("X-WC-Webhook-Source"),500),eventId=clean(req.headers.get("X-WC-Webhook-ID"),200),topic=clean(req.headers.get("X-WC-Webhook-Topic"),100),signature=req.headers.get("X-WC-Webhook-Signature")||"";
 const storeUrl=safeStoreUrl(source);
 if(!storeUrl||!eventId||!/^order\.(created|updated|deleted)$/.test(topic)||!signature)return fail("WEBHOOK_INVALID","WooCommerce webhook headers are invalid.",401);
 const store=await env.DB.prepare("SELECT tenant_id AS tenantId,encrypted_webhook_secret AS secret FROM customer_woocommerce_store_connections WHERE store_url=? AND status='connected'").bind(storeUrl).first<{tenantId:string;secret:string|null}>();
 if(!store?.secret)return fail("WEBHOOK_NOT_CONFIGURED","Configure a WooCommerce webhook secret in the connected store settings.",503);
 let bytes:Uint8Array;
 try{if(!req.body)return fail("INVALID_WEBHOOK","Webhook body is required.",400);const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>30000){await reader.cancel();return fail("PAYLOAD_TOO_LARGE","Webhook payload exceeds the encrypted storage limit.",413)}chunks.push(value)}bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}}catch{return fail("INVALID_WEBHOOK","Webhook body could not be read.",400)}
 try{
  const secret=await unseal(env,store.secret),key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]),rawBody=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,expected=new Uint8Array(await crypto.subtle.sign("HMAC",key,rawBody));
  let supplied:Uint8Array;try{const raw=atob(signature);supplied=Uint8Array.from(raw,x=>x.charCodeAt(0))}catch{return fail("WEBHOOK_SIGNATURE_INVALID","WooCommerce webhook signature is invalid.",401)}
  if(expected.length!==supplied.length||!expected.every((x,i)=>x===supplied[i]))return fail("WEBHOOK_SIGNATURE_INVALID","WooCommerce webhook signature is invalid.",401);
  let payload:any;try{payload=JSON.parse(dec.decode(bytes))}catch{return fail("INVALID_JSON","Webhook payload must be valid JSON.",400)}
  if(!payload||typeof payload!=="object"||Array.isArray(payload))return fail("INVALID_WEBHOOK","Webhook payload must be an object.",400);
  const serialised=JSON.stringify(payload);if(serialised.length>21000)return fail("PAYLOAD_TOO_LARGE","Webhook payload exceeds 30 KB.",413);const encryptedPayload=await seal(env,serialised);
  await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_webhook_events(id,tenant_id,provider,external_event_id,topic,payload_json,processing_status) VALUES(?,?,'woocommerce',?,?,?,'received')").bind(id("woo_wh"),store.tenantId,eventId,topic,encryptedPayload).run();
  return out({accepted:true,duplicateSafe:true,topic});
 }catch(cause){return providerFail(cause)}
}
