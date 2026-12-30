type IntegrationEnv = {
 DB:D1Database;
 PROVIDER_TOKEN_ENCRYPTION_KEY?:string;
 RESEND_API_KEY?:string;
 EMAIL_FROM?:string;
 WHATSAPP_TEMPLATE_NAME?:string;
 WHATSAPP_TEMPLATE_LANGUAGE?:string;
 WHATSAPP_GRAPH_API_VERSION?:string;
 GOOGLE_OAUTH_CLIENT_ID?:string;
 GOOGLE_OAUTH_CLIENT_SECRET?:string;
 GOOGLE_OAUTH_REDIRECT_URI?:string;
 MICROSOFT_OAUTH_CLIENT_ID?:string;
 MICROSOFT_OAUTH_CLIENT_SECRET?:string;
 MICROSOFT_OAUTH_REDIRECT_URI?:string;
};
type IntegrationPrincipal={tenantId:string;userId:string;role:string};
type Provider="google_calendar"|"microsoft_calendar"|"whatsapp";
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const error=(code:string,message:string,status:number)=>json({error:{code,message}},status);
const id=(prefix:string)=>prefix+"_"+crypto.randomUUID().replace(/-/g,"");
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
const encoder=new TextEncoder();
const decoder=new TextDecoder();
function bytesToB64(bytes:Uint8Array){let raw="";for(const b of bytes)raw+=String.fromCharCode(b);return btoa(raw)}
function b64ToBytes(value:string){const raw=atob(value);return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function randomToken(){const bytes=crypto.getRandomValues(new Uint8Array(32));return [...bytes].map(v=>v.toString(16).padStart(2,"0")).join("")}
async function digest(value:string){const bytes=await crypto.subtle.digest("SHA-256",encoder.encode(value));return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("")}
async function encryptionKey(env:IntegrationEnv){const secret=env.PROVIDER_TOKEN_ENCRYPTION_KEY||"";if(secret.length<32)throw new Error("PROVIDER_ENCRYPTION_NOT_CONFIGURED");const raw=await crypto.subtle.digest("SHA-256",encoder.encode(secret));return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function encrypt(env:IntegrationEnv,value:string){const key=await encryptionKey(env),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(value));return "v1."+bytesToB64(iv)+"."+bytesToB64(new Uint8Array(cipher))}
async function decrypt(env:IntegrationEnv,value:string){const parts=value.split(".");if(parts.length!==3||parts[0]!=="v1")throw new Error("PROVIDER_TOKEN_CIPHERTEXT_INVALID");const key=await encryptionKey(env);const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64ToBytes(parts[1])},key,b64ToBytes(parts[2]));return decoder.decode(plain)}
function providerConfig(env:IntegrationEnv,provider:"google_calendar"|"microsoft_calendar"){
 if(provider==="google_calendar")return {clientId:env.GOOGLE_OAUTH_CLIENT_ID||"",clientSecret:env.GOOGLE_OAUTH_CLIENT_SECRET||"",redirectUri:env.GOOGLE_OAUTH_REDIRECT_URI||"",authorize:"https://accounts.google.com/o/oauth2/v2/auth",token:"https://oauth2.googleapis.com/token",scope:"https://www.googleapis.com/auth/calendar.events"};
 return {clientId:env.MICROSOFT_OAUTH_CLIENT_ID||"",clientSecret:env.MICROSOFT_OAUTH_CLIENT_SECRET||"",redirectUri:env.MICROSOFT_OAUTH_REDIRECT_URI||"",authorize:"https://login.microsoftonline.com/common/oauth2/v2.0/authorize",token:"https://login.microsoftonline.com/common/oauth2/v2.0/token",scope:"offline_access Calendars.ReadWrite User.Read"};
}
async function formPost(url:string,values:Record<string,string>){const response=await fetch(url,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams(values)});const data=await response.json().catch(()=>({})) as Record<string,unknown>;if(!response.ok)throw new Error("OAUTH_TOKEN_EXCHANGE_FAILED");return data}
export async function handleRestaurantOAuthCallback(req:Request,env:IntegrationEnv):Promise<Response|null>{
 const url=new URL(req.url);if(url.pathname!=="/api/integrations/oauth/callback"||req.method!=="GET")return null;
 const code=url.searchParams.get("code")||"",state=url.searchParams.get("state")||"";
 if(!code||!state)return error("OAUTH_CALLBACK_INVALID","OAuth callback parameters are invalid.",400);
 const stateHash=await digest(state);
 const row=await env.DB.prepare("SELECT tenant_id AS tenantId,user_id AS userId,provider,expires_at AS expiresAt,consumed_at AS consumedAt FROM customer_provider_oauth_states WHERE state_hash=?").bind(stateHash).first<{tenantId:string;userId:string;provider:string;expiresAt:string;consumedAt:string|null}>();
 if(!row||!["google_calendar","microsoft_calendar"].includes(row.provider)||row.consumedAt||Date.parse(row.expiresAt)<=Date.now())return error("OAUTH_STATE_INVALID","The connection request expired or was already used. Start again from the workspace.",400);
 const provider=row.provider as "google_calendar"|"microsoft_calendar";
 const config=providerConfig(env,provider);if(!config.clientId||!config.clientSecret||!config.redirectUri)return error("OAUTH_NOT_CONFIGURED","The calendar provider OAuth credentials and redirect URI are not configured.",503);
 const consumed=await env.DB.prepare("UPDATE customer_provider_oauth_states SET consumed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE state_hash=? AND consumed_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(stateHash).run();
 if(!consumed.meta.changes)return error("OAUTH_STATE_INVALID","The connection request expired or was already used. Start again from the workspace.",400);
 try{
  const tokens=await formPost(config.token,{client_id:config.clientId,client_secret:config.clientSecret,code,grant_type:"authorization_code",redirect_uri:config.redirectUri});
  const access=typeof tokens.access_token==="string"?tokens.access_token:"",refresh=typeof tokens.refresh_token==="string"?tokens.refresh_token:"",expires=Number(tokens.expires_in||3600),scope=typeof tokens.scope==="string"?tokens.scope:config.scope;
  if(!access||!refresh)throw new Error("OAUTH_REFRESH_TOKEN_MISSING");
  const encryptedAccess=await encrypt(env,access),encryptedRefresh=await encrypt(env,refresh);
  await env.DB.prepare("INSERT INTO customer_provider_connections(id,tenant_id,provider,encrypted_access_token,encrypted_refresh_token,account_id,scopes,expires_at,status,connected_by) VALUES(?,?,?,?,?,?,?,?, 'connected',?) ON CONFLICT(tenant_id,provider) DO UPDATE SET encrypted_access_token=excluded.encrypted_access_token,encrypted_refresh_token=excluded.encrypted_refresh_token,scopes=excluded.scopes,expires_at=excluded.expires_at,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("pc"),row.tenantId,provider,encryptedAccess,encryptedRefresh,null,scope,new Date(Date.now()+Math.max(60,expires)*1000).toISOString(),row.userId).run();
  await env.DB.prepare("UPDATE customer_calendar_sync_jobs SET status='queued',next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND status='blocked'").bind(row.tenantId).run();
  await env.DB.prepare("UPDATE customer_local_business_calendar_sync_jobs SET status='queued',next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND status='blocked'").bind(row.tenantId).run();
  return json({connected:true,provider,tenantId:row.tenantId,message:"Calendar provider connected. You can close this page and return to BISHORA."});
 }catch(cause){return error("OAUTH_CONNECTION_FAILED",cause instanceof Error&&cause.message==="PROVIDER_ENCRYPTION_NOT_CONFIGURED"?"Provider token encryption is not configured.":"The provider could not complete the secure connection.",503)}
}
export async function handleRestaurantIntegrationRoutes(req:Request,env:IntegrationEnv,p:IntegrationPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==="/api/customer/integrations"&&method==="GET"){
  if(!canRead)return error("FORBIDDEN","Integration access denied.",403);
  const rows=await env.DB.prepare("SELECT provider,status,scopes,expires_at AS expiresAt,updated_at AS updatedAt FROM customer_provider_connections WHERE tenant_id=? ORDER BY provider").bind(p.tenantId).all();
  return json({connections:rows.results, email:{configured:Boolean(env.RESEND_API_KEY&&env.EMAIL_FROM)},whatsapp:{templateConfigured:Boolean(env.WHATSAPP_TEMPLATE_NAME)}});
 }
 if(path==="/api/customer/integrations/whatsapp"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can connect WhatsApp.",403);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null,accessToken=typeof body?.accessToken==="string"?body.accessToken.trim():"",phoneNumberId=typeof body?.phoneNumberId==="string"?body.phoneNumberId.trim():"";
  if(!body||Object.keys(body).some(k=>!["accessToken","phoneNumberId"].includes(k))||accessToken.length<40||!/^[0-9]{5,30}$/.test(phoneNumberId))return error("VALIDATION_ERROR","Provide a valid Meta Cloud API access token and phone-number ID.",400);
  try{
   const encrypted=await encrypt(env,accessToken);
   await env.DB.prepare("INSERT INTO customer_provider_connections(id,tenant_id,provider,encrypted_access_token,account_id,scopes,status,connected_by) VALUES(?,?, 'whatsapp',?,?, 'whatsapp_business_messaging','connected',?) ON CONFLICT(tenant_id,provider) DO UPDATE SET encrypted_access_token=excluded.encrypted_access_token,account_id=excluded.account_id,scopes=excluded.scopes,status='connected',connected_by=excluded.connected_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("pc"),p.tenantId,encrypted,phoneNumberId,p.userId).run();
   await env.DB.prepare("UPDATE customer_notification_outbox SET status='queued',next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND channel='whatsapp' AND status='blocked'").bind(p.tenantId).run();
   return json({connected:true,provider:"whatsapp",phoneNumberId});
  }catch{return error("PROVIDER_ENCRYPTION_NOT_CONFIGURED","Configure PROVIDER_TOKEN_ENCRYPTION_KEY before connecting WhatsApp.",503)}
 }
 const connect=path.match(/^\/api\/customer\/integrations\/(google_calendar|microsoft_calendar)\/connect$/);
 if(connect&&method==="POST"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can connect a calendar.",403);
  const provider=connect[1] as "google_calendar"|"microsoft_calendar",config=providerConfig(env,provider);
  if(!config.clientId||!config.clientSecret||!config.redirectUri)return error("OAUTH_NOT_CONFIGURED","Provider client ID, client secret and redirect URI are required.",503);
  if((env.PROVIDER_TOKEN_ENCRYPTION_KEY||"").length<32)return error("PROVIDER_ENCRYPTION_NOT_CONFIGURED","Configure PROVIDER_TOKEN_ENCRYPTION_KEY before connecting a calendar.",503);
  const state=randomToken(),stateHash=await digest(state),expiresAt=new Date(Date.now()+10*60_000).toISOString();
  await env.DB.prepare("INSERT INTO customer_provider_oauth_states(state_hash,tenant_id,user_id,provider,expires_at) VALUES(?,?,?,?,?)").bind(stateHash,p.tenantId,p.userId,provider,expiresAt).run();
  const target=new URL(config.authorize);target.searchParams.set("client_id",config.clientId);target.searchParams.set("redirect_uri",config.redirectUri);target.searchParams.set("response_type","code");target.searchParams.set("scope",config.scope);target.searchParams.set("state",state);
  if(provider==="google_calendar"){target.searchParams.set("access_type","offline");target.searchParams.set("prompt","consent");}
  else target.searchParams.set("response_mode","query");
  return json({authorizationUrl:target.toString(),provider,expiresAt});
 }
 const disconnect=path.match(/^\/api\/customer\/integrations\/(google_calendar|microsoft_calendar|whatsapp)$/);
 if(disconnect&&method==="DELETE"){
  if(!canConfigure||!manager(p.role))return error("FORBIDDEN","Only workspace managers can disconnect providers.",403);
  const provider=disconnect[1];await env.DB.prepare("DELETE FROM customer_provider_connections WHERE tenant_id=? AND provider=?").bind(p.tenantId,provider).run();
  return json({disconnected:true,provider});
 }
 return null;
}
type Connection={tenantId:string;provider:Provider;accessToken:string|null;refreshToken:string|null;accountId:string|null};
async function refreshAccessToken(env:IntegrationEnv,connection:Connection):Promise<string>{
 if(connection.provider==="whatsapp"){if(!connection.accessToken)throw new Error("WHATSAPP_TOKEN_MISSING");return decrypt(env,connection.accessToken)}
 if(!connection.refreshToken)throw new Error("CALENDAR_REFRESH_TOKEN_MISSING");
 const config=providerConfig(env,connection.provider),refresh=await decrypt(env,connection.refreshToken);
 if(!config.clientId||!config.clientSecret)throw new Error("CALENDAR_OAUTH_NOT_CONFIGURED");
 const tokens=await formPost(config.token,{client_id:config.clientId,client_secret:config.clientSecret,refresh_token:refresh,grant_type:"refresh_token"});
 const access=typeof tokens.access_token==="string"?tokens.access_token:"";if(!access)throw new Error("CALENDAR_ACCESS_TOKEN_MISSING");
 const expires=Number(tokens.expires_in||3600),encrypted=await encrypt(env,access),rotated=typeof tokens.refresh_token==="string"&&tokens.refresh_token?await encrypt(env,tokens.refresh_token):connection.refreshToken;
 await env.DB.prepare("UPDATE customer_provider_connections SET encrypted_access_token=?,encrypted_refresh_token=?,expires_at=?,status='connected',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND provider=?").bind(encrypted,rotated,new Date(Date.now()+Math.max(60,expires)*1000).toISOString(),connection.tenantId,connection.provider).run();
 return access;
}
async function providerRequest(url:string,token:string,init:RequestInit={}){
 const response=await fetch(url,{...init,headers:{...(init.headers||{}),"authorization":"Bearer "+token,"content-type":"application/json"}});
 if(!response.ok){if(init.method==="DELETE"&&response.status===404)return null;if(response.status===401||response.status===403)throw new Error("PROVIDER_AUTH_FAILED");if(response.status===429||response.status>=500)throw new Error("PROVIDER_TEMPORARY_FAILURE");if(response.status===409)throw new Error("PROVIDER_CONFLICT");throw new Error("PROVIDER_REQUEST_REJECTED")}
 return response.status===204?null:response.json().catch(()=>null);
}
function safeHtml(value:string){return value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c))}
async function sendEmail(env:IntegrationEnv,recipient:string,subject:string,textBody:string){
 if(!env.RESEND_API_KEY||!env.EMAIL_FROM)throw new Error("EMAIL_PROVIDER_NOT_CONFIGURED");
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"authorization":"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:env.EMAIL_FROM,to:[recipient],subject,text:textBody,html:"<p>"+safeHtml(textBody).replace(/\n/g,"<br>")+"</p>"})});
 if(!response.ok){if(response.status===429||response.status>=500)throw new Error("EMAIL_PROVIDER_TEMPORARY_FAILURE");throw new Error("EMAIL_PROVIDER_REJECTED")}
}
async function sendWhatsApp(env:IntegrationEnv,connection:Connection,recipient:string,bodyText:string){
 if(!env.WHATSAPP_TEMPLATE_NAME)throw new Error("WHATSAPP_TEMPLATE_NOT_CONFIGURED");
 const token=await refreshAccessToken(env,connection),version=env.WHATSAPP_GRAPH_API_VERSION||"v23.0",phoneId=connection.accountId||"";
 if(!phoneId)throw new Error("WHATSAPP_PHONE_NUMBER_ID_MISSING");
 const params=bodyText.slice(0,900).split("\n").slice(0,6).map(text=>({type:"text",text:text.slice(0,180)}));
 await providerRequest("https://graph.facebook.com/"+version+"/"+phoneId+"/messages",token,{method:"POST",body:JSON.stringify({messaging_product:"whatsapp",to:recipient.replace(/[^0-9]/g,""),type:"template",template:{name:env.WHATSAPP_TEMPLATE_NAME,language:{code:env.WHATSAPP_TEMPLATE_LANGUAGE||"en"},components:[{type:"body",parameters:params}]}})});
}
async function sendCalendarEvent(env:IntegrationEnv,connection:Connection,reservation:Record<string,any>,eventType:"confirmed"|"cancelled",existingEventId:string|null){
 const token=await refreshAccessToken(env,connection),start=String(reservation.startsAt),end=String(reservation.endsAt),summary="Restaurant reservation — "+String(reservation.guestName);
 const description="Guest: "+reservation.guestName+"\nContact: "+reservation.contact+"\nParty size: "+reservation.partySize+"\nNotes: "+(reservation.notes||"")+"\nBISHORA reservation: "+reservation.id;
 if(connection.provider==="google_calendar"){
  const base="https://www.googleapis.com/calendar/v3/calendars/primary/events";
  if(eventType==="cancelled"){if(existingEventId)await providerRequest(base+"/"+encodeURIComponent(existingEventId),token,{method:"DELETE"});return null}
  const eventId=(await digest("bishora-reservation-"+String(reservation.id))).slice(0,32);
  let data:Record<string,unknown>|null=null;
  try{data=await providerRequest(base,token,{method:"POST",body:JSON.stringify({id:eventId,summary,description,start:{dateTime:start,timeZone:reservation.timezone||"Asia/Kolkata"},end:{dateTime:end,timeZone:reservation.timezone||"Asia/Kolkata"},extendedProperties:{private:{bishoraReservationId:String(reservation.id)}}})}) as Record<string,unknown>|null}
  catch(cause){if(!(cause instanceof Error)||cause.message!=="PROVIDER_CONFLICT")throw cause;data=await providerRequest(base+"/"+eventId,token) as Record<string,unknown>|null}
  return typeof data?.id==="string"?data.id:null;
 }
 const base="https://graph.microsoft.com/v1.0/me/events";
 const graphTimeZone=reservation.timezone==="Asia/Kolkata"?"India Standard Time":reservation.timezone||"UTC";
 if(eventType==="cancelled"){if(existingEventId)await providerRequest(base+"/"+encodeURIComponent(existingEventId),token,{method:"DELETE"});return null}
 const data=await providerRequest(base,token,{method:"POST",body:JSON.stringify({subject:summary,body:{contentType:"text",content:description},start:{dateTime:start,timeZone:graphTimeZone},end:{dateTime:end,timeZone:graphTimeZone},transactionId:"bishora-"+String(reservation.id)})}) as Record<string,unknown>|null;
 return typeof data?.id==="string"?data.id:null;
}
async function sendLocalBookingCalendarEvent(env:IntegrationEnv,connection:Connection,booking:Record<string,any>,eventType:"confirmed"|"cancelled",existingEventId:string|null){
 const token=await refreshAccessToken(env,connection),start=String(booking.startsAt),end=String(booking.endsAt),summary="Service booking — "+String(booking.serviceName)+" · "+String(booking.customerName);
 const description="Customer: "+booking.customerName+"\nContact: "+booking.contact+"\nService: "+booking.serviceName+"\nNotes: "+(booking.notes||"")+"\nBISHORA booking: "+booking.id;
 if(connection.provider==="google_calendar"){
  const base="https://www.googleapis.com/calendar/v3/calendars/primary/events";
  if(eventType==="cancelled"){if(existingEventId)await providerRequest(base+"/"+encodeURIComponent(existingEventId),token,{method:"DELETE"});return null}
  const eventId=existingEventId||(await digest("bishora-local-booking-"+String(booking.id))).slice(0,32);
  const payload={summary,description,start:{dateTime:start,timeZone:booking.timezone||"Asia/Kolkata"},end:{dateTime:end,timeZone:booking.timezone||"Asia/Kolkata"},extendedProperties:{private:{bishoraLocalBookingId:String(booking.id)}}};
  let data:Record<string,unknown>|null=null;
  if(existingEventId){
   data=await providerRequest(base+"/"+encodeURIComponent(existingEventId),token,{method:"PATCH",body:JSON.stringify(payload)}) as Record<string,unknown>|null;
  }else{
   try{data=await providerRequest(base,token,{method:"POST",body:JSON.stringify({id:eventId,...payload})}) as Record<string,unknown>|null}
   catch(cause){if(!(cause instanceof Error)||cause.message!=="PROVIDER_CONFLICT")throw cause;data=await providerRequest(base+"/"+eventId,token,{method:"PATCH",body:JSON.stringify(payload)}) as Record<string,unknown>|null}
  }
  return typeof data?.id==="string"?data.id:eventId;
 }
 const base="https://graph.microsoft.com/v1.0/me/events",graphTimeZone=booking.timezone==="Asia/Kolkata"?"India Standard Time":booking.timezone||"UTC";
 if(eventType==="cancelled"){if(existingEventId)await providerRequest(base+"/"+encodeURIComponent(existingEventId),token,{method:"DELETE"});return null}
 const payload={subject:summary,body:{contentType:"text",content:description},start:{dateTime:start,timeZone:graphTimeZone},end:{dateTime:end,timeZone:graphTimeZone},transactionId:"bishora-local-"+String(booking.id)};
 const data=await providerRequest(existingEventId?base+"/"+encodeURIComponent(existingEventId):base,token,{method:existingEventId?"PATCH":"POST",body:JSON.stringify(payload)}) as Record<string,unknown>|null;
 return typeof data?.id==="string"?data.id:existingEventId;
}
function retryDelay(attempt:number){return Math.min(6*60*60,30*Math.pow(2,Math.max(0,attempt-1)))}
export async function processRestaurantIntegrations(env:IntegrationEnv,limit=20):Promise<{notifications:number;calendar:number}>{
 let notifications=0,calendar=0;
 const due=await env.DB.prepare("SELECT id,tenant_id AS tenantId,event_type AS eventType,channel,recipient,attempts FROM customer_notification_outbox WHERE ((((status IN ('queued','failed') AND attempts<8) OR status='blocked') AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) ORDER BY created_at LIMIT ?").bind(Math.min(Math.max(limit,1),50)).all<{id:string;tenantId:string;eventType:string;channel:string;recipient:string;attempts:number}>();
 for(const item of due.results){
  const claim=await env.DB.prepare("UPDATE customer_notification_outbox SET status='processing',attempts=CASE WHEN status='blocked' THEN attempts ELSE attempts+1 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status IN ('queued','failed','blocked') OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) RETURNING attempts").bind(item.id).first<{attempts:number}>();
  if(!claim)continue;
  try{
   const reservation=await env.DB.prepare("SELECT r.id,r.guest_name AS guestName,r.contact,r.party_size AS partySize,r.notes,r.status,s.label AS slotLabel,s.starts_at AS startsAt,s.ends_at AS endsAt,t.business_name AS businessName FROM customer_restaurant_reservations r JOIN customer_restaurant_reservation_slots s ON s.tenant_id=r.tenant_id AND s.id=r.slot_id JOIN customer_tenants t ON t.id=r.tenant_id WHERE r.tenant_id=? AND r.id=?").bind(item.tenantId,JSON.parse((await env.DB.prepare("SELECT payload_json AS payload FROM customer_notification_outbox WHERE id=?").bind(item.id).first<{payload:string}>())?.payload||"{}").reservationId||"").first<Record<string,any>>();
   if(!reservation)throw new Error("RESERVATION_NOT_FOUND");
   const eventLabel=item.eventType.split(".").pop()||"updated";
   const message=[eventLabel,reservation.businessName,reservation.guestName,String(reservation.partySize),reservation.slotLabel,reservation.startsAt].join("\n");
   if(item.channel==="email")await sendEmail(env,item.recipient,"Restaurant reservation "+eventLabel,message);
   else{
    const row=await env.DB.prepare("SELECT encrypted_access_token AS accessToken,account_id AS accountId,encrypted_refresh_token AS refreshToken FROM customer_provider_connections WHERE tenant_id=? AND provider='whatsapp' AND status='connected'").bind(item.tenantId).first<{accessToken:string|null;accountId:string|null;refreshToken:string|null}>();
    if(!row)throw new Error("WHATSAPP_PROVIDER_NOT_CONNECTED");
    await sendWhatsApp(env,{tenantId:item.tenantId,provider:"whatsapp",accessToken:row.accessToken,refreshToken:row.refreshToken,accountId:row.accountId},item.recipient,message);
   }
   await env.DB.prepare("UPDATE customer_notification_outbox SET status='sent',last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(item.id).run();notifications++;
  }catch(cause){
   const code=cause instanceof Error?cause.message:"NOTIFICATION_DELIVERY_FAILED",blocked=["EMAIL_PROVIDER_NOT_CONFIGURED","WHATSAPP_PROVIDER_NOT_CONNECTED","WHATSAPP_TEMPLATE_NOT_CONFIGURED","PROVIDER_ENCRYPTION_NOT_CONFIGURED"].includes(code),status=blocked?"blocked":claim.attempts>=8?"failed":"queued";
   await env.DB.prepare("UPDATE customer_notification_outbox SET status=?,last_error_code=?,next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now',?),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,code,"+"+retryDelay(claim.attempts)+" seconds",item.id).run();
  }
 }
 const localDue=await env.DB.prepare("SELECT id,tenant_id AS tenantId,event_type AS eventType,channel,recipient,attempts FROM customer_local_business_notification_outbox WHERE ((((status IN ('queued','failed') AND attempts<8) OR status='blocked') AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) ORDER BY created_at LIMIT ?").bind(Math.min(Math.max(limit,1),50)).all<{id:string;tenantId:string;eventType:string;channel:string;recipient:string;attempts:number}>();
 for(const item of localDue.results){
  const claim=await env.DB.prepare("UPDATE customer_local_business_notification_outbox SET status='processing',attempts=CASE WHEN status='blocked' THEN attempts ELSE attempts+1 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status IN ('queued','failed','blocked') OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) RETURNING attempts").bind(item.id).first<{attempts:number}>();
  if(!claim)continue;
  try{
   const payload=JSON.parse((await env.DB.prepare("SELECT payload_json AS payload FROM customer_local_business_notification_outbox WHERE id=?").bind(item.id).first<{payload:string}>())?.payload||"{}");
   const booking=await env.DB.prepare("SELECT b.id,b.customer_name AS customerName,b.contact,b.notes,b.status,s.service_name AS serviceName,s.starts_at AS startsAt,s.ends_at AS endsAt,t.business_name AS businessName FROM customer_local_service_bookings b JOIN customer_local_service_booking_slots s ON s.tenant_id=b.tenant_id AND s.id=b.slot_id JOIN customer_tenants t ON t.id=b.tenant_id WHERE b.tenant_id=? AND b.id=?").bind(item.tenantId,String(payload.bookingId||"")).first<Record<string,any>>();
   if(!booking)throw new Error("LOCAL_BOOKING_NOT_FOUND");
   const label=item.eventType.split(".").pop()||"updated",message=[label,booking.businessName,booking.customerName,booking.serviceName,booking.startsAt,booking.contact].join("\n");
   if(item.channel==="email")await sendEmail(env,item.recipient,"Local service booking "+label,message);
   else{
    const row=await env.DB.prepare("SELECT encrypted_access_token AS accessToken,account_id AS accountId,encrypted_refresh_token AS refreshToken FROM customer_provider_connections WHERE tenant_id=? AND provider='whatsapp' AND status='connected'").bind(item.tenantId).first<{accessToken:string|null;accountId:string|null;refreshToken:string|null}>();
    if(!row)throw new Error("WHATSAPP_PROVIDER_NOT_CONNECTED");
    await sendWhatsApp(env,{tenantId:item.tenantId,provider:"whatsapp",accessToken:row.accessToken,refreshToken:row.refreshToken,accountId:row.accountId},item.recipient,message);
   }
   await env.DB.prepare("UPDATE customer_local_business_notification_outbox SET status='sent',last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(item.id).run();notifications++;
  }catch(cause){
   const code=cause instanceof Error?cause.message:"NOTIFICATION_DELIVERY_FAILED",blocked=["EMAIL_PROVIDER_NOT_CONFIGURED","WHATSAPP_PROVIDER_NOT_CONNECTED","WHATSAPP_TEMPLATE_NOT_CONFIGURED","PROVIDER_ENCRYPTION_NOT_CONFIGURED"].includes(code),status=blocked?"blocked":claim.attempts>=8?"failed":"queued";
   await env.DB.prepare("UPDATE customer_local_business_notification_outbox SET status=?,last_error_code=?,next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now',?),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,code,"+"+retryDelay(claim.attempts)+" seconds",item.id).run();
  }
 }
 const jobs=await env.DB.prepare("SELECT id,tenant_id AS tenantId,reservation_id AS reservationId,event_type AS eventType,attempts FROM customer_calendar_sync_jobs WHERE ((((status IN ('queued','failed') AND attempts<8) OR status='blocked') AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) ORDER BY created_at LIMIT ?").bind(Math.min(Math.max(limit,1),50)).all<{id:string;tenantId:string;reservationId:string;eventType:"confirmed"|"cancelled";attempts:number}>();
 for(const job of jobs.results){
  const claim=await env.DB.prepare("UPDATE customer_calendar_sync_jobs SET status='processing',attempts=CASE WHEN status='blocked' THEN attempts ELSE attempts+1 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status IN ('queued','failed','blocked') OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) RETURNING attempts").bind(job.id).first<{attempts:number}>();
  if(!claim)continue;
  try{
   const reservation=await env.DB.prepare("SELECT r.id,r.guest_name AS guestName,r.contact,r.party_size AS partySize,r.notes,r.status,s.label AS slotLabel,s.starts_at AS startsAt,s.ends_at AS endsAt,t.timezone FROM customer_restaurant_reservations r JOIN customer_restaurant_reservation_slots s ON s.tenant_id=r.tenant_id AND s.id=r.slot_id JOIN customer_tenants t ON t.id=r.tenant_id WHERE r.tenant_id=? AND r.id=?").bind(job.tenantId,job.reservationId).first<Record<string,any>>();
   if(!reservation)throw new Error("RESERVATION_NOT_FOUND");
   const rows=await env.DB.prepare("SELECT provider,encrypted_access_token AS accessToken,encrypted_refresh_token AS refreshToken,account_id AS accountId FROM customer_provider_connections WHERE tenant_id=? AND provider IN ('google_calendar','microsoft_calendar') AND status='connected'").bind(job.tenantId).all<{provider:"google_calendar"|"microsoft_calendar";accessToken:string|null;refreshToken:string|null;accountId:string|null}>();
   if(!rows.results.length)throw new Error("CALENDAR_PROVIDER_NOT_CONNECTED");
   for(const row of rows.results){
    const existing=await env.DB.prepare("SELECT external_event_id AS externalEventId FROM customer_calendar_sync_events WHERE tenant_id=? AND reservation_id=? AND provider=?").bind(job.tenantId,job.reservationId,row.provider).first<{externalEventId:string|null}>();
    const externalId=await sendCalendarEvent(env,{tenantId:job.tenantId,provider:row.provider,accessToken:row.accessToken,refreshToken:row.refreshToken,accountId:row.accountId},reservation,job.eventType,existing?.externalEventId||null);
    if(job.eventType==="confirmed"&&externalId)await env.DB.prepare("INSERT INTO customer_calendar_sync_events(id,tenant_id,reservation_id,provider,external_event_id) VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,reservation_id,provider) DO UPDATE SET external_event_id=excluded.external_event_id,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("cse"),job.tenantId,job.reservationId,row.provider,externalId).run();
    if(job.eventType==="cancelled")await env.DB.prepare("DELETE FROM customer_calendar_sync_events WHERE tenant_id=? AND reservation_id=? AND provider=?").bind(job.tenantId,job.reservationId,row.provider).run();
   }
   await env.DB.prepare("UPDATE customer_calendar_sync_jobs SET status='sent',last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(job.id).run();calendar++;
  }catch(cause){
   const code=cause instanceof Error?cause.message:"CALENDAR_SYNC_FAILED",blocked=["CALENDAR_PROVIDER_NOT_CONNECTED","CALENDAR_OAUTH_NOT_CONFIGURED","PROVIDER_ENCRYPTION_NOT_CONFIGURED"].includes(code),status=blocked?"blocked":claim.attempts>=8?"failed":"queued";
   await env.DB.prepare("UPDATE customer_calendar_sync_jobs SET status=?,last_error_code=?,next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now',?),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,code,"+"+retryDelay(claim.attempts)+" seconds",job.id).run();
  }
 }
 const localJobs=await env.DB.prepare("SELECT id,tenant_id AS tenantId,booking_id AS bookingId,event_type AS eventType,attempts FROM customer_local_business_calendar_sync_jobs WHERE ((((status IN ('queued','failed') AND attempts<8) OR status='blocked') AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) ORDER BY created_at LIMIT ?").bind(Math.min(Math.max(limit,1),50)).all<{id:string;tenantId:string;bookingId:string;eventType:"confirmed"|"cancelled";attempts:number}>();
 for(const job of localJobs.results){
  const claim=await env.DB.prepare("UPDATE customer_local_business_calendar_sync_jobs SET status='processing',attempts=CASE WHEN status='blocked' THEN attempts ELSE attempts+1 END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status IN ('queued','failed','blocked') OR (status='processing' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))) RETURNING attempts").bind(job.id).first<{attempts:number}>();
  if(!claim)continue;
  try{
   const booking=await env.DB.prepare("SELECT b.id,b.customer_name AS customerName,b.contact,b.notes,b.status,s.service_name AS serviceName,s.starts_at AS startsAt,s.ends_at AS endsAt,t.timezone FROM customer_local_service_bookings b JOIN customer_local_service_booking_slots s ON s.tenant_id=b.tenant_id AND s.id=b.slot_id JOIN customer_tenants t ON t.id=b.tenant_id WHERE b.tenant_id=? AND b.id=?").bind(job.tenantId,job.bookingId).first<Record<string,any>>();
   if(!booking)throw new Error("LOCAL_BOOKING_NOT_FOUND");
   const rows=await env.DB.prepare("SELECT provider,encrypted_access_token AS accessToken,encrypted_refresh_token AS refreshToken,account_id AS accountId FROM customer_provider_connections WHERE tenant_id=? AND provider IN ('google_calendar','microsoft_calendar') AND status='connected'").bind(job.tenantId).all<{provider:"google_calendar"|"microsoft_calendar";accessToken:string|null;refreshToken:string|null;accountId:string|null}>();
   if(!rows.results.length)throw new Error("CALENDAR_PROVIDER_NOT_CONNECTED");
   for(const row of rows.results){
    const existing=await env.DB.prepare("SELECT external_event_id AS externalEventId FROM customer_local_business_calendar_sync_events WHERE tenant_id=? AND booking_id=? AND provider=?").bind(job.tenantId,job.bookingId,row.provider).first<{externalEventId:string|null}>();
    const externalId=await sendLocalBookingCalendarEvent(env,{tenantId:job.tenantId,provider:row.provider,accessToken:row.accessToken,refreshToken:row.refreshToken,accountId:row.accountId},booking,job.eventType,existing?.externalEventId||null);
    if(job.eventType==="confirmed"&&externalId)await env.DB.prepare("INSERT INTO customer_local_business_calendar_sync_events(id,tenant_id,booking_id,provider,external_event_id) VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,booking_id,provider) DO UPDATE SET external_event_id=excluded.external_event_id,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id("lbcal"),job.tenantId,job.bookingId,row.provider,externalId).run();
    if(job.eventType==="cancelled")await env.DB.prepare("DELETE FROM customer_local_business_calendar_sync_events WHERE tenant_id=? AND booking_id=? AND provider=?").bind(job.tenantId,job.bookingId,row.provider).run();
   }
   await env.DB.prepare("UPDATE customer_local_business_calendar_sync_jobs SET status='sent',last_error_code=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(job.id).run();calendar++;
  }catch(cause){
   const code=cause instanceof Error?cause.message:"CALENDAR_SYNC_FAILED",blocked=["CALENDAR_PROVIDER_NOT_CONNECTED","CALENDAR_OAUTH_NOT_CONFIGURED","PROVIDER_ENCRYPTION_NOT_CONFIGURED"].includes(code),status=blocked?"blocked":claim.attempts>=8?"failed":"queued";
   await env.DB.prepare("UPDATE customer_local_business_calendar_sync_jobs SET status=?,last_error_code=?,next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now',?),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,code,"+"+retryDelay(claim.attempts)+" seconds",job.id).run();
  }
 }
 return {notifications,calendar};
}
