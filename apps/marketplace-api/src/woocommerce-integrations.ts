type WooEnv={DB:D1Database;PROVIDER_TOKEN_ENCRYPTION_KEY?:string};
type WooPrincipal={tenantId:string;userId:string;role:string};
type WooStore={tenantId:string;storeUrl:string;encryptedConsumerKey:string;encryptedConsumerSecret:string;status:string};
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
async function getStore(db:D1Database,tenantId:string){return db.prepare("SELECT tenant_id AS tenantId,store_url AS storeUrl,encrypted_consumer_key AS encryptedConsumerKey,encrypted_consumer_secret AS encryptedConsumerSecret,status FROM customer_woocommerce_store_connections WHERE tenant_id=? AND status='connected'").bind(tenantId).first<WooStore>()}
async function wooRequest(env:WooEnv,store:WooStore,path:string,method="GET",payload?:unknown){
 const [key,secret]=await Promise.all([unseal(env,store.encryptedConsumerKey),unseal(env,store.encryptedConsumerSecret)]);
 const url=new URL(store.storeUrl+"/wp-json/wc/v3/"+path.replace(/^\/+/, ""));
 const response=await fetch(url.toString(),{method,redirect:"error",headers:{"authorization":"Basic "+btoa(key+":"+secret),"accept":"application/json","content-type":"application/json"},...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
 if(response.status===401||response.status===403)throw new Error("WOOCOMMERCE_AUTH_FAILED");
 if(response.status===429||response.status>=500)throw new Error("WOOCOMMERCE_TEMPORARY_FAILURE");
 if(!response.ok)throw new Error("WOOCOMMERCE_REQUEST_REJECTED");
 return response.status===204?null:await response.json();
}
async function audit(env:WooEnv,p:WooPrincipal,action:string,resource:string){await env.DB.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(id("aud"),p.tenantId,p.userId,action,"woocommerce",resource).run()}
function providerFail(cause:unknown){const code=cause instanceof Error?cause.message:"";if(code==="PROVIDER_ENCRYPTION_NOT_CONFIGURED")return fail(code,"Configure PROVIDER_TOKEN_ENCRYPTION_KEY as a Worker secret (32+ characters).",503);if(code==="WOOCOMMERCE_AUTH_FAILED")return fail(code,"WooCommerce rejected the REST API credentials. Check the key permissions.",502);if(code==="WOOCOMMERCE_TEMPORARY_FAILURE")return fail(code,"WooCommerce is temporarily unavailable. Retry later.",503);return fail("WOOCOMMERCE_PROVIDER_ERROR","The WooCommerce store could not complete this request.",502)}
export async function handleWooCommerceRoutes(req:Request,env:WooEnv,p:WooPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/customer/ecommerce/woocommerce/store"&&method==="GET"){
  if(!canRead)return fail("FORBIDDEN","Store settings access denied.",403);
  const store=await getStore(env.DB,p.tenantId);return out({provider:"woocommerce",store:store?{storeUrl:store.storeUrl,status:store.status}:null});
 }
 if(path==="/api/customer/ecommerce/woocommerce/store"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can connect WooCommerce.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,storeUrl=safeStoreUrl(clean(b?.storeUrl,500)),consumerKey=clean(b?.consumerKey,300),consumerSecret=clean(b?.consumerSecret,300);
  if(!b||Object.keys(b).some(k=>!["storeUrl","consumerKey","consumerSecret"].includes(k))||!storeUrl||!consumerKey.startsWith("ck_")||!consumerSecret.startsWith("cs_"))return fail("VALIDATION_ERROR","Provide an HTTPS store URL and WooCommerce REST API consumer key/secret.",400);
  try{
   const candidate:WooStore={tenantId:p.tenantId,storeUrl,encryptedConsumerKey:await seal(env,consumerKey),encryptedConsumerSecret:await seal(env,consumerSecret),status:"connected"};
   const probe=await wooRequest(env,candidate,"products?per_page=1");
   if(!Array.isArray(probe))throw new Error("WOOCOMMERCE_REQUEST_REJECTED");
   await env.DB.prepare("INSERT INTO customer_woocommerce_store_connections(id,tenant_id,store_url,encrypted_consumer_key,encrypted_consumer_secret,status,connected_by) VALUES(?,?,?,?,?,'connected',?) ON CONFLICT(tenant_id) DO UPDATE SET store_url=excluded.store_url,encrypted_consumer_key=excluded.encrypted_consumer_key,encrypted_consumer_secret=excluded.encrypted_consumer_secret,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("woo"),p.tenantId,storeUrl,candidate.encryptedConsumerKey,candidate.encryptedConsumerSecret,p.userId).run();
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
 return null;
}
