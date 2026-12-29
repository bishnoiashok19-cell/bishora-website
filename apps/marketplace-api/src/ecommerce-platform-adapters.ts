type AdapterEnv={DB:D1Database;PROVIDER_TOKEN_ENCRYPTION_KEY?:string};
type AdapterPrincipal={tenantId:string;userId:string;role:string};
type AdapterProvider="magento"|"bigcommerce"|"custom";
type AdapterRecord={tenantId:string;provider:AdapterProvider;baseUrl:string;encryptedCredentials:string;status:string};
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const id=(p:string)=>p+"_"+crypto.randomUUID().replace(/-/g,"");
const clean=(v:unknown,n=300)=>typeof v==="string"?v.trim().slice(0,n):"";
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
const enc=new TextEncoder(),dec=new TextDecoder();
function b64(v:Uint8Array){let s="";for(const x of v)s+=String.fromCharCode(x);return btoa(s)}
function unb64(v:string){const s=atob(v);return Uint8Array.from(s,c=>c.charCodeAt(0))}
async function key(env:AdapterEnv){const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const hash=await crypto.subtle.digest("SHA-256",enc.encode(secret));return crypto.subtle.importKey("raw",hash,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function seal(env:AdapterEnv,value:unknown){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(env),enc.encode(JSON.stringify(value)));return "v1."+b64(iv)+"."+b64(new Uint8Array(cipher))}
async function unseal(env:AdapterEnv,value:string){const p=value.split(".");if(p.length!==3||p[0]!=="v1")throw new Error("CREDENTIAL_INVALID");return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(p[1])},await key(env),unb64(p[2])))) as Record<string,string>}
function safeBase(value:string){try{const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.hostname==="localhost"||u.hostname.endsWith(".local")||!u.hostname.includes(".")||/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname))return null;u.pathname=u.pathname.replace(/\/+$/,"");return u.toString().replace(/\/$/,"")}catch{return null}}
async function audit(env:AdapterEnv,p:AdapterPrincipal,action:string,provider:AdapterProvider){await env.DB.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(id("aud"),p.tenantId,p.userId,action,"ecommerce_store_adapter",provider).run()}
async function get(env:AdapterEnv,tenantId:string,provider:AdapterProvider){return env.DB.prepare("SELECT tenant_id AS tenantId,provider,base_url AS baseUrl,encrypted_credentials AS encryptedCredentials,status FROM customer_ecommerce_adapter_connections WHERE tenant_id=? AND provider=? AND status='connected'").bind(tenantId,provider).first<AdapterRecord>()}
async function call(env:AdapterEnv,store:AdapterRecord,path:string,method="GET",body?:unknown){
 const credentials=await unseal(env,store.encryptedCredentials);let url="",headers:Record<string,string>={"accept":"application/json"};
 if(store.provider==="magento"){url=store.baseUrl+"/rest/V1/"+path.replace(/^\//,"");headers.authorization="Bearer "+credentials.accessToken}
 else if(store.provider==="bigcommerce"){url=store.baseUrl+"/stores/"+encodeURIComponent(credentials.storeHash)+"/v3/"+path.replace(/^\//,"");headers["X-Auth-Token"]=credentials.accessToken}
 else{url=store.baseUrl+"/"+path.replace(/^\//,"");headers.authorization="Bearer "+credentials.accessToken}
 const response=await fetch(url,{method,redirect:"error",headers:{...headers,...(body!==undefined?{"content-type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 if(response.status===401||response.status===403)throw new Error("ADAPTER_AUTH_FAILED");
 if(response.status===429||response.status>=500)throw new Error("ADAPTER_TEMPORARY_FAILURE");
 if(!response.ok)throw new Error(response.status===404?"ADAPTER_NOT_FOUND":"ADAPTER_REQUEST_REJECTED");
 return response.status===204?null:await response.json() as any;
}
function providerError(cause:unknown){const c=cause instanceof Error?cause.message:"";if(c==="PROVIDER_ENCRYPTION_NOT_CONFIGURED")return fail(c,"Configure PROVIDER_TOKEN_ENCRYPTION_KEY before connecting a store.",503);if(c==="ADAPTER_AUTH_FAILED")return fail(c,"The store rejected its credentials. Check API permissions.",502);if(c==="ADAPTER_TEMPORARY_FAILURE")return fail(c,"The store is temporarily unavailable. Retry later.",503);if(c==="ADAPTER_NOT_FOUND")return fail(c,"The requested store record was not found.",404);return fail("ECOMMERCE_ADAPTER_ERROR","The connected store could not complete this request.",502)}
export async function handleEcommercePlatformAdapters(req:Request,env:AdapterEnv,p:AdapterPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/customer/ecommerce/adapters"&&method==="GET"){
  if(!canRead)return fail("FORBIDDEN","Store adapter access denied.",403);
  const rows=await env.DB.prepare("SELECT provider,base_url AS baseUrl,status,updated_at AS updatedAt FROM customer_ecommerce_adapter_connections WHERE tenant_id=? ORDER BY provider").bind(p.tenantId).all<any>();return out({adapters:rows.results});
 }
 const connection=path.match(/^\/api\/customer\/ecommerce\/adapters\/(magento|bigcommerce|custom)$/);
 if(connection&&method==="POST"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can connect store adapters.",403);
  const provider=connection[1] as AdapterProvider,b=await req.json().catch(()=>null) as Record<string,unknown>|null,baseUrl=safeBase(clean(b?.baseUrl,500)),accessToken=clean(b?.accessToken,2000),storeHash=clean(b?.storeHash,100);
  if(!b||Object.keys(b).some(k=>!["baseUrl","accessToken","storeHash"].includes(k))||!baseUrl||accessToken.length<16||(provider==="bigcommerce"&&!/^[a-z0-9]+$/i.test(storeHash))||(provider!=="bigcommerce"&&storeHash))return fail("VALIDATION_ERROR","Provide an HTTPS store URL, access token and a BigCommerce store hash when applicable.",400);
  try{
   const credentials={accessToken,...(provider==="bigcommerce"?{storeHash}:{})},candidate:AdapterRecord={tenantId:p.tenantId,provider,baseUrl,encryptedCredentials:await seal(env,credentials),status:"connected"};
   const probe=provider==="magento"?await call(env,candidate,"store/storeConfigs"):provider==="bigcommerce"?await call(env,candidate,"catalog/products?limit=1"):await call(env,candidate,"health");
   if(probe===null||probe===undefined)throw new Error("ADAPTER_REQUEST_REJECTED");
   await env.DB.prepare("INSERT INTO customer_ecommerce_adapter_connections(id,tenant_id,provider,base_url,encrypted_credentials,status,connected_by) VALUES(?,?,?,?,?,'connected',?) ON CONFLICT(tenant_id,provider) DO UPDATE SET base_url=excluded.base_url,encrypted_credentials=excluded.encrypted_credentials,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("eadapter"),p.tenantId,provider,baseUrl,candidate.encryptedCredentials,p.userId).run();
   await audit(env,p,"ecommerce.adapter.connected",provider);\n   return out({connected:true,provider,baseUrl},201);
  }catch(cause){return providerError(cause)}
 }
 if(connection&&method==="DELETE"){
  if(!canConfigure||!manager(p.role))return fail("FORBIDDEN","Only workspace managers can disconnect store adapters.",403);
  await env.DB.prepare("UPDATE customer_ecommerce_adapter_connections SET status='disconnected',encrypted_credentials='',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND provider=?").bind(p.tenantId,connection[1]).run();await audit(env,p,"ecommerce.adapter.disconnected",connection[1] as AdapterProvider);return out({disconnected:true,provider:connection[1]});
 }
 const search=path.match(/^\/api\/customer\/ecommerce\/adapters\/(magento|bigcommerce|custom)\/products\/search$/);
 if(search&&method==="POST"){
  if(!canRead)return fail("FORBIDDEN","Product search denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,q=clean(b?.query,100);if(!b||Object.keys(b).some(k=>k!=="query")||q.length<2)return fail("VALIDATION_ERROR","Search query must contain 2–100 characters.",400);
  try{const provider=search[1] as AdapterProvider,store=await get(env,p.tenantId,provider);if(!store)return fail("STORE_NOT_CONNECTED","Connect this store provider first.",404);
   const data=provider==="magento"?await call(env,store,"products?searchCriteria[filter_groups][0][filters][0][field]=name&searchCriteria[filter_groups][0][filters][0][value]="+encodeURIComponent("*"+q+"*")):provider==="bigcommerce"?await call(env,store,"catalog/products?keyword="+encodeURIComponent(q)+"&limit=20"):await call(env,store,"products?search="+encodeURIComponent(q));
   const rows=provider==="magento"?(data.items||[]):provider==="bigcommerce"?(data.data||[]):(Array.isArray(data)?data:[]);
   return out({provider,products:rows.slice(0,20).map((x:any)=>({id:x.id||x.entity_id,name:x.name||x.title,sku:x.sku||"",price:x.price??x.calculated_price??null,stockStatus:x.status??x.availability??null,url:x.url_key||x.custom_url?.url||x.permalink||null}))});
  }catch(cause){return providerError(cause)}
 }
 const lookup=path.match(/^\/api\/customer\/ecommerce\/adapters\/(magento|bigcommerce|custom)\/orders\/lookup$/);
 if(lookup&&method==="POST"){
  if(!canRead)return fail("FORBIDDEN","Order lookup denied.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,orderId=clean(b?.orderId,80),email=clean(b?.email,180).toLowerCase(),postcode=clean(b?.postcode,20).toUpperCase().replace(/\s+/g,"");
  if(!b||Object.keys(b).some(k=>!["orderId","email","postcode"].includes(k))||!orderId||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)||postcode.length<3)return fail("VALIDATION_ERROR","Order ID, billing email and postcode are required.",400);
  try{const provider=lookup[1] as AdapterProvider,store=await get(env,p.tenantId,provider);if(!store)return fail("STORE_NOT_CONNECTED","Connect this store provider first.",404);
   const data=provider==="magento"?await call(env,store,"orders/"+encodeURIComponent(orderId)):provider==="bigcommerce"?await call(env,store,"orders/"+encodeURIComponent(orderId)):await call(env,store,"orders/"+encodeURIComponent(orderId));
   const billingEmail=String(provider==="magento"?data.customer_email:provider==="bigcommerce"?data.billing_address?.email:data.billing?.email||"").toLowerCase();
   const billingPostcode=String(provider==="magento"?data.billing_address?.postcode:provider==="bigcommerce"?data.billing_address?.zip:data.billing?.postcode||"").toUpperCase().replace(/\s+/g,"");
   if(billingEmail!==email||billingPostcode!==postcode)return fail("ORDER_NOT_FOUND","No order matched the supplied verification details.",404);
   return out({verified:true,provider,order:{id:data.entity_id||data.id,number:data.increment_id||data.order_number||data.number,status:data.status,createdAt:data.created_at||data.date_created||null,total:data.grand_total||data.total_inc_tax||data.total||null,currency:data.order_currency_code||data.currency_code||data.currency||null}});
  }catch(cause){return providerError(cause)}
 }
 return null;
}
