type EcommerceEnv = {
 DB:D1Database;
 PROVIDER_TOKEN_ENCRYPTION_KEY?:string;
 SHOPIFY_API_VERSION?:string; SHOPIFY_WEBHOOK_SECRET?:string;
 RESEND_API_KEY?:string; EMAIL_FROM?:string; WHATSAPP_TEMPLATE_NAME?:string; WHATSAPP_TEMPLATE_LANGUAGE?:string; WHATSAPP_GRAPH_API_VERSION?:string;
};
type EcommercePrincipal={tenantId:string;userId:string;role:string};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const error=(code:string,message:string,status:number)=>json({error:{code,message}},status);
const makeId=(prefix:string)=>prefix+"_"+crypto.randomUUID().replace(/-/g,"");
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
const enc=new TextEncoder(),dec=new TextDecoder();
function toB64(v:Uint8Array){let s="";for(const b of v)s+=String.fromCharCode(b);return btoa(s)}
function fromB64(v:string){const s=atob(v);return Uint8Array.from(s,c=>c.charCodeAt(0))}
async function key(env:EcommerceEnv){const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const digest=await crypto.subtle.digest("SHA-256",enc.encode(secret));return crypto.subtle.importKey("raw",digest,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function encrypt(env:EcommerceEnv,value:string){const k=await key(env),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,enc.encode(value));return "v1."+toB64(iv)+"."+toB64(new Uint8Array(cipher))}
async function decrypt(env:EcommerceEnv,value:string){const p=value.split(".");if(p.length!==3||p[0]!=="v1")throw new Error("STORE_TOKEN_INVALID");const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromB64(p[1])},await key(env),fromB64(p[2]));return dec.decode(plain)}
async function sha(value:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value)))].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function stableUuid(value:string){const h=(await sha(value)).slice(0,32);return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)}
const clean=(v:unknown,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
function validShop(value:string){return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(value)}
type Store={tenantId:string;shopDomain:string;encryptedAdminToken:string;apiVersion:string;status:string};
async function storeFor(db:D1Database,tenantId:string){return db.prepare("SELECT tenant_id AS tenantId,shop_domain AS shopDomain,encrypted_admin_token AS encryptedAdminToken,api_version AS apiVersion,status FROM customer_ecommerce_store_connections WHERE tenant_id=? AND status='connected'").bind(tenantId).first<Store>()}
async function shopify(env:EcommerceEnv,store:Store,query:string,variables:Record<string,unknown>){
 const token=await decrypt(env,store.encryptedAdminToken);
 const response=await fetch("https://"+store.shopDomain+"/admin/api/"+store.apiVersion+"/graphql.json",{method:"POST",headers:{"content-type":"application/json","x-shopify-access-token":token},body:JSON.stringify({query,variables})});
 if(response.status===401||response.status===403)throw new Error("SHOPIFY_AUTH_FAILED");
 if(response.status===429||response.status>=500)throw new Error("SHOPIFY_TEMPORARY_FAILURE");
 if(!response.ok)throw new Error("SHOPIFY_REQUEST_REJECTED");
 const body=await response.json() as {data?:Record<string,any>;errors?:Array<{message?:string}>};
 if(body.errors?.length)throw new Error("SHOPIFY_GRAPHQL_ERROR");
 return body.data||{};
}
function providerError(cause:unknown){const code=cause instanceof Error?cause.message:"";if(code==="PROVIDER_ENCRYPTION_NOT_CONFIGURED")return error("PROVIDER_ENCRYPTION_NOT_CONFIGURED","Set PROVIDER_TOKEN_ENCRYPTION_KEY (32+ characters) before connecting a store.",503);if(code==="SHOPIFY_AUTH_FAILED")return error("SHOPIFY_AUTH_FAILED","Shopify rejected the Admin API token. Reconnect the store with the required scopes.",502);if(code.startsWith("SHOPIFY_SCOPES_MISSING:"))return error("SHOPIFY_SCOPES_MISSING","Grant the missing Shopify Admin API scopes: "+code.slice("SHOPIFY_SCOPES_MISSING:".length)+".",403);if(code==="SHOPIFY_TEMPORARY_FAILURE")return error("SHOPIFY_TEMPORARY_FAILURE","Shopify is temporarily unavailable. Retry shortly.",503);return error("STORE_PROVIDER_ERROR","The connected store could not complete this request.",502)}
async function verifyShopifyScopes(env:EcommerceEnv,store:Store){
 const body=await shopify(env,store,"query BishoraAccessScopes{currentAppInstallation{accessScopes{handle}}}",{});
 const granted=new Set((body.currentAppInstallation?.accessScopes||[]).map((x:any)=>x.handle||""));
 const required=["read_products","read_orders","write_orders","read_returns","write_returns"],missing=required.filter(x=>!granted.has(x));
 if(missing.length)throw new Error("SHOPIFY_SCOPES_MISSING:"+missing.join(","));
 return required;
}
async function queueNotifications(env:EcommerceEnv,tenantId:string,eventKey:string,eventType:string,emailCipher:string|null,phoneCipher:string|null,payload:Record<string,string>){
 const serialised=JSON.stringify(payload).slice(0,3000),uniqueEventKey=eventKey+":"+eventType;
 if(emailCipher)await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_notification_outbox(id,tenant_id,event_key,event_type,channel,encrypted_recipient,payload_json) VALUES(?,?,?,?, 'email',?,?)").bind(makeId("enot"),tenantId,uniqueEventKey,eventType,emailCipher,serialised).run();
 if(phoneCipher)await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_notification_outbox(id,tenant_id,event_key,event_type,channel,encrypted_recipient,payload_json) VALUES(?,?,?,?, 'whatsapp',?,?)").bind(makeId("enot"),tenantId,uniqueEventKey,eventType,phoneCipher,serialised).run();
}
async function deliverEcommerceNotification(env:EcommerceEnv,item:any){
 const recipient=await decrypt(env,item.encryptedRecipient),payload=JSON.parse(item.payloadJson||"{}") as Record<string,string>;
 if(item.channel==="email"){
  if(!env.RESEND_API_KEY||!env.EMAIL_FROM)throw new Error("EMAIL_PROVIDER_NOT_CONFIGURED");
  const subject=payload.subject||"BISHORA order update",message=payload.message||"Your order request has been updated.";
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"authorization":"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:env.EMAIL_FROM,to:[recipient],subject,text:message})});
  if(!response.ok)throw new Error(response.status===429||response.status>=500?"EMAIL_PROVIDER_TEMPORARY_FAILURE":"EMAIL_PROVIDER_REJECTED");
  return;
 }
 if(!env.WHATSAPP_TEMPLATE_NAME)throw new Error("WHATSAPP_TEMPLATE_NOT_CONFIGURED");
 const connection=await env.DB.prepare("SELECT encrypted_access_token AS encryptedAccessToken,account_id AS phoneNumberId FROM customer_provider_connections WHERE tenant_id=? AND provider='whatsapp' AND status='connected'").bind(item.tenantId).first<any>();
 if(!connection?.encryptedAccessToken||!connection.phoneNumberId)throw new Error("WHATSAPP_PROVIDER_NOT_CONNECTED");
 const token=await decrypt(env,connection.encryptedAccessToken),version=env.WHATSAPP_GRAPH_API_VERSION||"v23.0";
 const params=[payload.orderName||"",payload.status||payload.event||"",payload.reason||"",payload.message||"Your order request has been updated."].map(value=>({type:"text",text:String(value).slice(0,180)}));
 const response=await fetch("https://graph.facebook.com/"+version+"/"+connection.phoneNumberId+"/messages",{method:"POST",headers:{"authorization":"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:recipient.replace(/[^0-9]/g,""),type:"template",template:{name:env.WHATSAPP_TEMPLATE_NAME,language:{code:env.WHATSAPP_TEMPLATE_LANGUAGE||"en"},components:[{type:"body",parameters:params}]}})});
 if(!response.ok)throw new Error(response.status===429||response.status>=500?"WHATSAPP_PROVIDER_TEMPORARY_FAILURE":"WHATSAPP_PROVIDER_REJECTED");
}
export async function processEcommerceNotifications(env:EcommerceEnv,limit=20){
 const rows=await env.DB.prepare("SELECT id,tenant_id AS tenantId,event_type AS eventType,channel,encrypted_recipient AS encryptedRecipient,payload_json AS payloadJson,attempts FROM customer_ecommerce_notification_outbox WHERE ((((status IN ('queued','failed') AND attempts<8) OR status='blocked') AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) ORDER BY created_at LIMIT ?").bind(Math.min(Math.max(limit,1),50)).all<any>();
 let sent=0,blocked=0,failed=0;
 for(const item of rows.results){
  const claim=await env.DB.prepare("UPDATE customer_ecommerce_notification_outbox SET status='processing',attempts=CASE WHEN status='blocked' THEN attempts ELSE attempts+1 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status IN ('queued','failed','blocked') OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes')))").bind(item.id).run();
  if(!claim.meta.changes)continue;
  try{await deliverEcommerceNotification(env,item);await env.DB.prepare("UPDATE customer_ecommerce_notification_outbox SET status='sent',last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(item.id).run();sent++}
  catch(cause){const code=cause instanceof Error?cause.message:"NOTIFICATION_FAILED",isBlocked=["EMAIL_PROVIDER_NOT_CONFIGURED","WHATSAPP_TEMPLATE_NOT_CONFIGURED","WHATSAPP_PROVIDER_NOT_CONNECTED","PROVIDER_ENCRYPTION_NOT_CONFIGURED"].includes(code);const delay=Math.min(21600,30*Math.pow(2,Math.max(0,Number(item.attempts||0))));await env.DB.prepare("UPDATE customer_ecommerce_notification_outbox SET status=?,last_error_code=?,next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now',?),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(isBlocked?"blocked":"failed",code,"+"+delay+" seconds",item.id).run();if(isBlocked)blocked++;else failed++}
 }
 return {sent,blocked,failed};
}
function userErrors(value:any){const errors=Array.isArray(value?.userErrors)?value.userErrors:[];return errors.length?errors.map((x:any)=>String(x.message||"Provider rejected the action.")).slice(0,5):[]}
const ORDER_QUERY=`query BishoraOrderLookup($query:String!){orders(first:10,query:$query,sortKey:PROCESSED_AT,reverse:true){nodes{id name email phone customer{phone} shippingAddress{zip} createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} transactions(first:10){id gateway kind status} fulfillments{status createdAt estimatedDeliveryAt trackingInfo{company number url} fulfillmentLineItems(first:50){nodes{id quantity lineItem{id}}}} lineItems(first:50){nodes{id title sku quantity currentQuantity refundableQuantity originalUnitPriceSet{shopMoney{amount currencyCode}} discountedUnitPriceAfterAllDiscountsSet{shopMoney{amount currencyCode}}}}}}}}`;
function orderView(order:any){return {id:order.id,name:order.name,createdAt:order.createdAt,cancelled:!!order.cancelledAt,financialStatus:order.displayFinancialStatus,fulfillmentStatus:order.displayFulfillmentStatus,total:order.currentTotalPriceSet?.shopMoney||null,estimatedDeliveryAt:(order.fulfillments||[]).map((f:any)=>f.estimatedDeliveryAt).find(Boolean)||null,tracking:(order.fulfillments||[]).flatMap((f:any)=>(f.trackingInfo||[]).map((t:any)=>({company:t.company||null,number:t.number||null,url:t.url||null,status:f.status||null}))),items:(order.lineItems?.nodes||[]).map((x:any)=>({id:x.id,title:x.title,sku:x.sku,quantity:x.quantity,currentQuantity:x.currentQuantity,refundableQuantity:x.refundableQuantity,unitPrice:x.discountedUnitPriceAfterAllDiscountsSet?.presentmentMoney||null,returnableFulfillmentItems:(order.fulfillments||[]).flatMap((fulfillment:any)=>fulfillment.fulfillmentLineItems?.nodes||[]).filter((f:any)=>f.lineItem?.id===x.id&&Number(f.quantity)>0).map((f:any)=>({id:f.id,quantity:f.quantity}))}))}}
async function verifiedOrder(env:EcommerceEnv,store:Store,orderName:string,email:string,postalCode:string){
 const searchName=orderName.replace(/[^a-zA-Z0-9#_-]/g,"").slice(0,40),normalized=email.trim().toLowerCase(),zip=postalCode.trim().toUpperCase().replace(/\s+/g,"");
 if(!searchName||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)||zip.length<3||zip.length>16)throw new Error("ORDER_VERIFICATION_REQUIRED");
 const data=await shopify(env,store,ORDER_QUERY,{query:"name:"+searchName.replace(/^#/,"")});
 const nodes=data.orders?.nodes||[],order=nodes.find((x:any)=>String(x.name).replace(/^#/,"").toLowerCase()===searchName.replace(/^#/,"").toLowerCase()&&String(x.email||"").toLowerCase()===normalized&&String(x.shippingAddress?.zip||"").toUpperCase().replace(/\s+/g,"")===zip);
 if(!order)throw new Error("ORDER_NOT_FOUND_OR_VERIFICATION_FAILED");
 return order;
}
function maskEmail(email:string){const [name,domain]=email.split("@");return (name.slice(0,1)+"***@"+domain)}
async function audit(db:D1Database,p:EcommercePrincipal,action:string,type:string,resource:string){await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId("aud"),p.tenantId,p.userId,action,type,resource).run()}
async function actionStart(db:D1Database,p:EcommercePrincipal,action:string,orderGid:string,keyValue:string){
 const idempotency=clean(keyValue,160);if(idempotency.length<8)throw new Error("IDEMPOTENCY_KEY_REQUIRED");
 const existing=await db.prepare("SELECT id,action,order_gid AS orderGid,status,result_json AS result FROM customer_ecommerce_action_log WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,idempotency).first<any>();
 if(existing){if(existing.action!==action||existing.orderGid!==orderGid)throw new Error("IDEMPOTENCY_CONFLICT");return {id:existing.id,replay:existing}}
 const id=makeId("eact");await db.prepare("INSERT INTO customer_ecommerce_action_log(id,tenant_id,action,order_gid,idempotency_key,status,created_by) VALUES(?,?,?,?,?,'started',?)").bind(id,p.tenantId,action,orderGid,idempotency,p.userId).run();return {id,replay:null}
}
async function actionFinish(db:D1Database,id:string,status:"succeeded"|"failed",result:unknown){await db.prepare("UPDATE customer_ecommerce_action_log SET status=?,result_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,JSON.stringify(result).slice(0,4000),id).run()}
function knownFailure(cause:unknown){return cause instanceof Error?cause.message:""}
export async function handleEcommerceRoutes(req:Request,env:EcommerceEnv,p:EcommercePrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/customer/ecommerce/store"&&method==="GET"){
  if(!canRead)return error("FORBIDDEN","Store settings access denied.",403);
  const s=await storeFor(env.DB,p.tenantId);return json({store:s?{provider:"shopify",shopDomain:s.shopDomain,apiVersion:s.apiVersion,status:s.status}:null,provider:"shopify",requiresOwnerConfiguredAdminToken:true});
 }
 if(path==="/api/customer/ecommerce/store"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can connect the store.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,domain=clean(b?.shopDomain,255).toLowerCase(),token=clean(b?.adminApiToken,1000),version=clean(b?.apiVersion,20)||env.SHOPIFY_API_VERSION||"2026-10";
  if(!b||Object.keys(b).some(k=>!["shopDomain","adminApiToken","apiVersion"].includes(k))||!validShop(domain)||token.length<20||!/^[0-9]{4}-[0-9]{2}$/.test(version))return error("VALIDATION_ERROR","Provide a valid *.myshopify.com domain, Admin API token and API version.",400);
  try{
   const encrypted=await encrypt(env,token),probeStore:Store={tenantId:p.tenantId,shopDomain:domain,encryptedAdminToken:encrypted,apiVersion:version,status:"connected"};
   const probe=await shopify(env,probeStore,"query BishoraShopProbe{shop{name myshopifyDomain}}",{});
   if(!probe.shop?.myshopifyDomain)throw new Error("SHOPIFY_SHOP_VERIFICATION_FAILED");
   const verifiedScopes=await verifyShopifyScopes(env,probeStore);
   await env.DB.prepare("INSERT INTO customer_ecommerce_store_connections(id,tenant_id,shop_domain,encrypted_admin_token,api_version,scopes,status,connected_by) VALUES(?,?,?,?,?,?, 'connected',?) ON CONFLICT(tenant_id,provider) DO UPDATE SET shop_domain=excluded.shop_domain,encrypted_admin_token=excluded.encrypted_admin_token,api_version=excluded.api_version,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(makeId("estore"),p.tenantId,domain,encrypted,version,verifiedScopes.join(","),p.userId).run();
   await audit(env.DB,p,"ecommerce.store.connected","ecommerce_store",domain);return json({connected:true,shopDomain:domain,provider:"shopify"});
  }catch(cause){return providerError(cause)}
 }
 if(path==="/api/customer/ecommerce/store"&&method==="DELETE"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can disconnect the store.",403);
  await env.DB.prepare("UPDATE customer_ecommerce_store_connections SET status='disconnected',encrypted_admin_token='',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=?").bind(p.tenantId).run();await audit(env.DB,p,"ecommerce.store.disconnected","ecommerce_store",p.tenantId);return json({disconnected:true});
 }
 if(path==="/api/customer/ecommerce/returns"&&method==="GET"){
  if(!canRead)return error("FORBIDDEN","Return request access denied.",403);
  const rows=await env.DB.prepare("SELECT id,order_name AS orderName,customer_email_masked AS customerEmail,reason,customer_note AS customerNote,line_items_json AS lineItems,status,external_return_gid AS externalReturnId,external_refund_gid AS externalRefundId,refund_amount AS refundAmount,refund_currency AS refundCurrency,created_at AS createdAt,reviewed_at AS reviewedAt FROM customer_ecommerce_return_requests WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100").bind(p.tenantId).all();
  return json({returns:rows.results.map((x:any)=>({...x,lineItems:(()=>{try{return JSON.parse(x.lineItems)}catch{return []}})()}))});
 }
 const store=await storeFor(env.DB,p.tenantId);
 if(!store)return null;
 if(path==="/api/customer/ecommerce/products/search"&&method==="POST"){
  if(!canRead)return error("FORBIDDEN","Product search access denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,term=clean(b?.query,100);
  if(!b||Object.keys(b).some(k=>k!=="query")||term.length<2)return error("VALIDATION_ERROR","Provide a product search query of 2–100 characters.",400);
  try{const result=await shopify(env,store,`query BishoraProducts($query:String!){products(first:20,query:$query,sortKey:RELEVANCE){nodes{id title description productType vendor status onlineStoreUrl featuredImage{url} variants(first:10){nodes{id title sku price availableForSale}}}}}`,{query:"title:"+term.replace(/[^a-zA-Z0-9 -]/g,"").trim()});return json({products:(result.products?.nodes||[]).map((x:any)=>({id:x.id,title:x.title,description:x.description,category:x.productType,vendor:x.vendor,status:x.status,url:x.onlineStoreUrl,image:x.featuredImage?.url||null,variants:x.variants?.nodes||[]})),provider:"shopify",observedAt:new Date().toISOString()})}catch(cause){return providerError(cause)}
 }
 if(path==="/api/customer/ecommerce/orders/lookup"&&method==="POST"){
  if(!canRead)return error("FORBIDDEN","Order lookup access denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,name=clean(b?.orderName,50),email=clean(b?.email,180).toLowerCase(),postalCode=clean(b?.postalCode,20);
  if(!b||Object.keys(b).some(k=>!["orderName","email","postalCode"].includes(k))||!name||!email||!postalCode)return error("VALIDATION_ERROR","Order name and customer email are required for verification.",400);
  try{const order=await verifiedOrder(env,store,name,email,postalCode);return json({order:orderView(order),verified:true,provider:"shopify",observedAt:new Date().toISOString()})}
  catch(cause){if(knownFailure(cause)==="ORDER_NOT_FOUND_OR_VERIFICATION_FAILED")return error("ORDER_NOT_FOUND","No matching order was found for those verification details.",404);return providerError(cause)}
 }
 const cancel=path.match(/^\/api\/customer\/ecommerce\/orders\/([A-Za-z0-9_%:-]+)\/cancel$/);
 if(cancel&&method==="POST"){
  if(!canConfigure)return error("FORBIDDEN","Order cancellation requires an authenticated workspace action.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,name=clean(b?.orderName,50),email=clean(b?.email,180).toLowerCase(),postalCode=clean(b?.postalCode,20),keyValue=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!b||Object.keys(b).some(k=>!["orderName","email","postalCode","confirm","idempotencyKey"].includes(k))||b.confirm!==true)return error("EXPLICIT_CONFIRMATION_REQUIRED","Set confirm=true after the customer has explicitly requested cancellation.",400);
  try{
   const order=await verifiedOrder(env,store,name,email,postalCode);if(order.id!==decodeURIComponent(cancel[1]))return error("ORDER_VERIFICATION_FAILED","Order verification did not match the requested order.",403);
   if(order.cancelledAt||order.displayFulfillmentStatus!=="UNFULFILLED")return error("ORDER_NOT_CANCELLABLE","Only an unfulfilled, active order can be cancelled through this workflow.",409);
   const action=await actionStart(env.DB,p,"order_cancel",order.id,keyValue);if(action.replay){let result={};try{result=JSON.parse(action.replay.result||"{}")}catch{}return json({cancelled:action.replay.status==="succeeded",replayed:true,result})}
   try{const result=await shopify(env,store,`mutation BishoraCancel($orderId:ID!){orderCancel(orderId:$orderId,reason:CUSTOMER,notifyCustomer:true,refund:false,restock:true){job{id} userErrors{field message}}}`,{orderId:order.id});const errs=userErrors(result.orderCancel);if(errs.length)throw new Error("SHOPIFY_ACTION_REJECTED");await actionFinish(env.DB,action.id,"succeeded",{jobId:result.orderCancel?.job?.id||null});await audit(env.DB,p,"ecommerce.order.cancelled","shopify_order",order.id);await queueNotifications(env,p.tenantId,keyValue,"ecommerce.order.cancelled",await encrypt(env,email),order.phone||order.customer?.phone?await encrypt(env,String(order.phone||order.customer.phone)):null,{orderName:order.name,status:"cancelled",message:"Your order cancellation request has been processed by the store.",subject:"Order cancelled — "+order.name});return json({cancelled:true,provider:"shopify",jobId:result.orderCancel?.job?.id||null})}
   catch(cause){await actionFinish(env.DB,action.id,"failed",{code:knownFailure(cause)});throw cause}
  }catch(cause){const code=knownFailure(cause);if(code==="ORDER_NOT_CANCELLABLE")return error(code,"This order is already fulfilled, cancelled or cannot be cancelled automatically.",409);if(code==="ORDER_VERIFICATION_FAILED")return error(code,"Order identity verification failed.",403);if(code==="ORDER_NOT_FOUND_OR_VERIFICATION_FAILED")return error("ORDER_NOT_FOUND","No matching order was found.",404);return providerError(cause)}
 }
 if(path==="/api/customer/ecommerce/returns"&&method==="POST"){
  if(!canConfigure)return error("FORBIDDEN","Return request creation requires an authenticated workflow.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,name=clean(b?.orderName,50),email=clean(b?.email,180).toLowerCase(),postalCode=clean(b?.postalCode,20),reason=clean(b?.reason,80),note=clean(b?.customerNote,500),keyValue=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160),requested=Array.isArray(b?.lineItems)?b!.lineItems as any[]:[];
  if(!b||Object.keys(b).some(k=>!["orderName","email","postalCode","reason","customerNote","lineItems","idempotencyKey"].includes(k))||!name||!email||!postalCode||reason.length<3||requested.length<1||requested.length>20||keyValue.length<8)return error("VALIDATION_ERROR","Provide order verification, reason, 1–20 return line items and an idempotency key.",400);
  try{
   const order=await verifiedOrder(env,store,name,email,postalCode);if(order.cancelledAt||!["FULFILLED","PARTIALLY_FULFILLED"].includes(order.displayFulfillmentStatus))return error("RETURN_NOT_ELIGIBLE","Only fulfilled, active orders can enter the return workflow.",409);
   const eligible:any[]=[];
   for(const item of requested){const lineId=clean(item?.lineItemId,180),qty=Number(item?.quantity),line=(order.lineItems?.nodes||[]).find((x:any)=>x.id===lineId);if(!line||!Number.isInteger(qty)||qty<1||qty>Number(line.refundableQuantity||0))return error("RETURN_LINE_NOT_ELIGIBLE","A selected item or quantity is not eligible for return.",409);const fulfillments=(order.fulfillments||[]).flatMap((fulfillment:any)=>fulfillment.fulfillmentLineItems?.nodes||[]).filter((x:any)=>x.lineItem?.id===line.id&&Number(x.quantity)>0);let remaining=qty;for(const fulfillment of fulfillments){if(remaining<=0)break;const take=Math.min(remaining,Number(fulfillment.quantity));if(take>0){eligible.push({lineItemId:line.id,fulfillmentLineItemId:fulfillment.id,quantity:take,title:line.title,unitPrice:line.discountedUnitPriceAfterAllDiscountsSet?.presentmentMoney||null});remaining-=take}}if(remaining>0)return error("RETURN_FULFILLMENT_NOT_FOUND","The selected quantity exceeds the quantity Shopify has fulfilled.",409)}
   const hash=await sha(email),masked=maskEmail(email),existing=await env.DB.prepare("SELECT id,order_gid AS orderGid,line_items_json AS lineItems,reason,status FROM customer_ecommerce_return_requests WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,keyValue).first<any>();
   if(existing){if(existing.orderGid!==order.id||existing.reason!==reason||existing.lineItems!==JSON.stringify(eligible))return error("IDEMPOTENCY_CONFLICT","This idempotency key was used for a different return request.",409);return json({created:false,returnId:existing.id,status:existing.status},200)}
   const returnId=makeId("eret");
   await env.DB.prepare("INSERT INTO customer_ecommerce_return_requests(id,tenant_id,order_gid,order_name,customer_email_hash,customer_email_masked,encrypted_customer_email,encrypted_customer_phone,line_items_json,reason,customer_note,idempotency_key,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(returnId,p.tenantId,order.id,order.name,hash,masked,await encrypt(env,email),order.phone||order.customer?.phone?await encrypt(env,String(order.phone||order.customer.phone)):null,JSON.stringify(eligible),reason,note,keyValue,p.userId).run();
   await audit(env.DB,p,"ecommerce.return.requested","ecommerce_return",returnId);await queueNotifications(env,p.tenantId,returnId,"ecommerce.return.requested",await encrypt(env,email),order.phone||order.customer?.phone?await encrypt(env,String(order.phone||order.customer.phone)):null,{orderName:order.name,status:"requested",reason,message:"We received your return request. Our staff will review it.",subject:"Return request received — "+order.name});return json({created:true,returnId,status:"requested",staffApprovalRequired:true,externalActionTaken:false},201);
  }catch(cause){if(knownFailure(cause)==="ORDER_NOT_FOUND_OR_VERIFICATION_FAILED")return error("ORDER_NOT_FOUND","No matching order was found for those verification details.",404);return providerError(cause)}
 }
 const review=path.match(/^\/api\/customer\/ecommerce\/returns\/([A-Za-z0-9_-]+)$/);
 if(review&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can approve or reject returns.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=clean(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["approved","rejected"].includes(status))return error("VALIDATION_ERROR","Return status must be approved or rejected.",400);
  const requestRow=await env.DB.prepare("SELECT order_name AS orderName,encrypted_customer_email AS emailCipher,encrypted_customer_phone AS phoneCipher FROM customer_ecommerce_return_requests WHERE tenant_id=? AND id=? AND status='requested'").bind(p.tenantId,review[1]).first<any>();if(!requestRow)return error("RETURN_NOT_FOUND_OR_REVIEWED","Return request was not found or already reviewed.",404);
  const changed=await env.DB.prepare("UPDATE customer_ecommerce_return_requests SET status=?,reviewed_by=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='requested'").bind(status,p.userId,p.tenantId,review[1]).run();
  if(!changed.meta.changes)return error("RETURN_NOT_FOUND_OR_REVIEWED","Return request was not found or already reviewed.",404);
  await audit(env.DB,p,"ecommerce.return."+status,"ecommerce_return",review[1]);await queueNotifications(env,p.tenantId,review[1],"ecommerce.return."+status,requestRow.emailCipher,requestRow.phoneCipher,{orderName:requestRow.orderName,status,message:status==="approved"?"Your return request has been approved and is awaiting store submission.":"Your return request was not approved. Please contact the store for help.",subject:"Return "+status+" — "+requestRow.orderName});return json({updated:true,status});
 }
 const submit=path.match(/^\/api\/customer\/ecommerce\/returns\/([A-Za-z0-9_-]+)\/submit$/);
 if(submit&&method==="POST"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can submit approved returns to Shopify.",403);
  const row=await env.DB.prepare("SELECT id,order_gid AS orderGid,order_name AS orderName,reason,line_items_json AS lineItems,status,external_return_gid AS externalReturnId,encrypted_customer_email AS emailCipher,encrypted_customer_phone AS phoneCipher FROM customer_ecommerce_return_requests WHERE tenant_id=? AND id=?").bind(p.tenantId,submit[1]).first<any>();
  if(!row)return error("RETURN_NOT_FOUND","Return request not found.",404);if(row.status==="submitted_to_store"||row.status==="refunded")return json({submitted:true,replayed:true,externalReturnId:row.externalReturnId||null});
  if(row.status!=="approved")return error("RETURN_NOT_APPROVED","A manager must approve this return before submitting it to Shopify.",409);
  try{const items=JSON.parse(row.lineItems) as any[],result=await shopify(env,store,`mutation BishoraReturnCreate($input:ReturnInput!,$idempotencyKey:String!){returnCreate(returnInput:$input) @idempotent(key:$idempotencyKey){return{id status} userErrors{field message}}}`,{input:{orderId:row.orderGid,returnLineItems:items.map(x=>({fulfillmentLineItemId:x.fulfillmentLineItemId,quantity:x.quantity,returnReasonNote:row.reason+" — "+x.title}))},idempotencyKey:await stableUuid(row.id+":return")});const errs=userErrors(result.returnCreate);if(errs.length||!result.returnCreate?.return?.id)throw new Error("SHOPIFY_ACTION_REJECTED");await env.DB.prepare("UPDATE customer_ecommerce_return_requests SET status='submitted_to_store',external_return_gid=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='approved'").bind(result.returnCreate.return.id,p.tenantId,row.id).run();await audit(env.DB,p,"ecommerce.return.submitted","ecommerce_return",row.id);await queueNotifications(env,p.tenantId,row.id,"ecommerce.return.submitted",row.emailCipher,row.phoneCipher,{orderName:row.orderName,status:"submitted",message:"Your approved return has been submitted to the store.",subject:"Return submitted — "+row.orderName});return json({submitted:true,externalReturnId:result.returnCreate.return.id,status:result.returnCreate.return.status})}catch(cause){return providerError(cause)}
 }
 const refund=path.match(/^\/api\/customer\/ecommerce\/returns\/([A-Za-z0-9_-]+)\/refund$/);
 if(refund&&method==="POST"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can issue refunds.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,keyValue=clean(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  const row=await env.DB.prepare("SELECT id,order_gid AS orderGid,order_name AS orderName,line_items_json AS lineItems,status,external_refund_gid AS externalRefundId,encrypted_customer_email AS emailCipher,encrypted_customer_phone AS phoneCipher FROM customer_ecommerce_return_requests WHERE tenant_id=? AND id=?").bind(p.tenantId,refund[1]).first<any>();
  if(!row)return error("RETURN_NOT_FOUND","Return request not found.",404);if(row.status==="refunded")return json({refunded:true,replayed:true,externalRefundId:row.externalRefundId});
  if(row.status!=="submitted_to_store")return error("RETURN_NOT_SUBMITTED","Submit the approved return to Shopify before issuing a refund.",409);
  try{
   const action=await actionStart(env.DB,p,"refund_create",row.orderGid,keyValue);if(action.replay){let result:any={};try{result=JSON.parse(action.replay.result||"{}")}catch{}return json({refunded:action.replay.status==="succeeded",replayed:true,...result})}
   const orderData=await shopify(env,store,`query BishoraRefundSource($id:ID!){order(id:$id){id transactions(first:10){edges{node{id gateway kind status}}}}}`,{id:row.orderGid}),order=orderData.order;if(!order)throw new Error("ORDER_NOT_FOUND_OR_VERIFICATION_FAILED");
   const items=JSON.parse(row.lineItems) as any[],amount=items.reduce((sum,x)=>sum+Number(x.unitPrice?.amount||0)*Number(x.quantity),0),currency=items[0]?.unitPrice?.currencyCode,sale=(order.transactions?.edges||[]).map((edge:any)=>edge.node).find((x:any)=>x.kind==="SALE"&&x.status==="SUCCESS"&&x.gateway&&x.id);
   if(!Number.isFinite(amount)||amount<=0||!currency||items.some(x=>!x.unitPrice?.amount||x.unitPrice?.currencyCode!==currency)||!sale)throw new Error("REFUND_AMOUNT_UNAVAILABLE");
   const result=await shopify(env,store,`mutation BishoraRefund($input:RefundInput!,$idempotencyKey:String!){refundCreate(input:$input) @idempotent(key:$idempotencyKey){refund{id} userErrors{field message}}}`,{input:{orderId:row.orderGid,currency,notify:true,note:"BISHORA approved return refund",refundLineItems:[...items.reduce((map:Map<string,any>,x:any)=>{const current=map.get(x.lineItemId)||{lineItemId:x.lineItemId,quantity:0,restockType:"RETURN"};current.quantity+=Number(x.quantity);map.set(x.lineItemId,current);return map},new Map<string,any>()).values()],transactions:[{orderId:row.orderGid,amount:amount.toFixed(2),kind:"REFUND",gateway:sale.gateway,parentId:sale.id}]},idempotencyKey:await stableUuid(row.id+":refund")});
   const errs=userErrors(result.refundCreate);if(errs.length||!result.refundCreate?.refund?.id)throw new Error("SHOPIFY_ACTION_REJECTED");
   await env.DB.prepare("UPDATE customer_ecommerce_return_requests SET status='refunded',external_refund_gid=?,refund_amount=?,refund_currency=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='submitted_to_store'").bind(result.refundCreate.refund.id,amount.toFixed(2),currency,p.tenantId,row.id).run();
   await actionFinish(env.DB,action.id,"succeeded",{refundId:result.refundCreate.refund.id,amount:amount.toFixed(2),currency});await audit(env.DB,p,"ecommerce.refund.created","ecommerce_return",row.id);await queueNotifications(env,p.tenantId,row.id+":refunded","ecommerce.return.refunded",row.emailCipher,row.phoneCipher,{orderName:row.orderName,status:"refunded",message:"Your refund has been submitted to the original payment method.",subject:"Refund processed — "+row.orderName});return json({refunded:true,refundId:result.refundCreate.refund.id,amount:amount.toFixed(2),currency});
  }catch(cause){const code=knownFailure(cause);if(code==="REFUND_AMOUNT_UNAVAILABLE")return error(code,"A refundable amount or original successful payment transaction could not be verified. No refund was issued.",409);return providerError(cause)}
 }
 return null;
}

/** Verify Shopify's raw-body HMAC before accepting a webhook into the tenant inbox. */
export async function handleShopifyWebhook(req:Request,env:EcommerceEnv):Promise<Response|null>{
 const url=new URL(req.url);
 if(url.pathname!=="/api/webhooks/shopify"||req.method!=="POST")return null;
 const secret=env.SHOPIFY_WEBHOOK_SECRET||"",signature=req.headers.get("X-Shopify-Hmac-Sha256")||"",shop=clean(req.headers.get("X-Shopify-Shop-Domain"),255).toLowerCase(),topic=clean(req.headers.get("X-Shopify-Topic"),100),eventId=clean(req.headers.get("X-Shopify-Webhook-Id"),200);
 if(secret.length<32||!signature||!validShop(shop)||!eventId||!/^orders\/(created|updated|cancelled|fulfilled|paid|partially_fulfilled)$/.test(topic))return error("WEBHOOK_NOT_CONFIGURED_OR_INVALID","Shopify webhook authentication or headers are invalid.",401);
 const declared=req.headers.get("content-length");if(declared&&(!/^\\d+$/.test(declared)||Number(declared)>30000))return error("PAYLOAD_TOO_LARGE","Webhook payload exceeds the encrypted storage limit.",413);
 if(!req.body)return error("INVALID_WEBHOOK","Webhook body is required.",400);
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>30000){await reader.cancel();return error("PAYLOAD_TOO_LARGE","Webhook payload exceeds the accepted limit.",413)}chunks.push(value)}}catch{await reader.cancel().catch(()=>undefined);return error("INVALID_WEBHOOK","Webhook body could not be read.",400)}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 let raw="";try{raw=dec.decode(bytes)}catch{return error("INVALID_JSON","Webhook body must be valid UTF-8 JSON.",400)}
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 let verified=false;try{verified=await crypto.subtle.verify("HMAC",key,fromB64(signature),bytes)}catch{verified=false}
 if(!verified)return error("WEBHOOK_SIGNATURE_INVALID","Shopify webhook signature verification failed.",401);
 let payload:any;try{payload=JSON.parse(raw)}catch{return error("INVALID_JSON","Webhook body must be valid JSON.",400)}
 if(!payload||typeof payload!=="object"||Array.isArray(payload))return error("INVALID_WEBHOOK","Webhook payload must be an object.",400);
 const serialised=JSON.stringify(payload);if(serialised.length>21000)return error("PAYLOAD_TOO_LARGE","Webhook payload exceeds the accepted limit.",413);const encryptedPayload=await encrypt(env,serialised);
 const store=await env.DB.prepare("SELECT tenant_id AS tenantId FROM customer_ecommerce_store_connections WHERE shop_domain=? AND status='connected'").bind(shop).first<{tenantId:string}>();
 if(!store)return error("STORE_NOT_CONNECTED","No active BISHORA tenant is connected to this Shopify shop.",404);
 const eventKey=eventId.slice(0,200);
 await env.DB.prepare("INSERT OR IGNORE INTO customer_ecommerce_webhook_events(id,tenant_id,provider,external_event_id,topic,payload_json,processing_status) VALUES(?,?,'shopify',?,?,?,'received')").bind(makeId("wh"),store.tenantId,eventKey,topic,encryptedPayload).run();
 return json({accepted:true,duplicateSafe:true,topic});
}
