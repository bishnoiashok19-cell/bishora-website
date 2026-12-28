import { hashProviderEventId, verifyHmacWebhook } from "./channel-webhooks";
type WebhookEnv={DB:D1Database;META_WEBHOOK_APP_SECRET?:string;META_WEBHOOK_VERIFY_TOKEN?:string;EMAIL_WEBHOOK_SECRET?:string};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
function equal(a:string,b:string){if(a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0}
async function verifyResend(raw:string,req:Request,secret:string|undefined):Promise<boolean>{
 if(!secret||raw.length>256000)return false;
 const id=req.headers.get("svix-id")||"",ts=req.headers.get("svix-timestamp")||"",sig=req.headers.get("svix-signature")||"";
 if(!id||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300)return false;
 const keyText=secret.startsWith("whsec_")?secret.slice(6):secret;
 let keyBytes:Uint8Array;try{keyBytes=Uint8Array.from(atob(keyText),c=>c.charCodeAt(0))}catch{return false}
 const key=await crypto.subtle.importKey("raw",new Uint8Array(keyBytes).buffer as ArrayBuffer,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const expected= btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(id+"."+ts+"."+raw)))));
 return sig.split(" ").some(part=>{const [version,value]=part.split(",");return version==="v1"&&equal(value||"",expected)});
}
async function persistStatus(env:WebhookEnv,channel:"email"|"whatsapp",eventId:string,messageId:string,status:"sent"|"delivered"|"read"|"failed"|"undeliverable"){
 const eventHash=await hashProviderEventId(eventId);
 const inserted=await env.DB.prepare("INSERT OR IGNORE INTO clinic_provider_webhook_events(id,channel,provider_event_hash) VALUES(?,?,?)").bind("evt_"+eventHash.slice(0,40),channel,eventHash).run();
 if((inserted.meta?.changes??0)!==1)return false;
 const outboxStatus=status==="read"?"delivered":status==="undeliverable"?"failed":status;
 await env.DB.batch([
  env.DB.prepare("UPDATE clinic_message_outbox SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE channel=? AND provider_message_id=? AND status IN ('sent','delivered')").bind(outboxStatus,channel,messageId),
  env.DB.prepare("UPDATE clinic_message_delivery_logs SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE channel=? AND provider_message_id=?").bind(status,channel,messageId),
 ]);
 return true;
}
async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
 const declared=request.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared.trim())||Number(declared)>maxBytes))return null;
 if(!request.body)return null;
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await reader.cancel();return null;}chunks.push(value);}}catch{await reader.cancel().catch(()=>undefined);return null;}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{return null;}
}
export async function handleProviderWebhook(request:Request,env:WebhookEnv):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname;
 if(path==="/api/webhooks/whatsapp"&&request.method==="GET"){
  const mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
  if(mode==="subscribe"&&token&&env.META_WEBHOOK_VERIFY_TOKEN&&token===env.META_WEBHOOK_VERIFY_TOKEN&&challenge)return new Response(challenge,{status:200,headers:{"content-type":"text/plain","cache-control":"no-store"}});
  return json({error:"WEBHOOK_VERIFICATION_FAILED"},403);
 }
 const channel=path==="/api/webhooks/whatsapp"?"whatsapp":path==="/api/webhooks/email"?"email":null;
 if(!channel)return null;
 if(request.method!=="POST")return json({error:"METHOD_NOT_ALLOWED"},405);
 const raw=await readBoundedText(request,256000);
 if(raw===null)return json({error:"INVALID_OR_OVERSIZED_BODY"},413);
 if(channel==="whatsapp"){
  if(!await verifyHmacWebhook(raw,request.headers.get("x-hub-signature-256"),env.META_WEBHOOK_APP_SECRET))return json({error:"INVALID_SIGNATURE"},401);
  let body:any;try{body=JSON.parse(raw)}catch{return json({error:"INVALID_JSON"},400)}
  if(!body||typeof body!=="object"||body.object!=="whatsapp_business_account"||!Array.isArray(body.entry)||body.entry.length>100)return json({error:"INVALID_META_EVENT"},400);
  let accepted=0,duplicates=0;
  for(const entry of body.entry){
   if(!entry||typeof entry!=="object"||!Array.isArray(entry.changes)||entry.changes.length>100)continue;
   for(const change of entry.changes){
    if(!change||typeof change!=="object"||!change.value||typeof change.value!=="object"||!Array.isArray(change.value.statuses)||change.value.statuses.length>100)continue;
    for(const status of change.value.statuses){
     if(!status||typeof status!=="object"||typeof status.id!=="string"||status.id.length<1||status.id.length>200||typeof status.timestamp!=="string"||status.timestamp.length>32)continue;
     const state=status.status==="sent"?"sent":status.status==="delivered"?"delivered":status.status==="read"?"read":status.status==="failed"?"failed":null;
     if(!state)continue;
     const eventId=status.id+":"+status.status+":"+status.timestamp;
     if(await persistStatus(env,"whatsapp",eventId,status.id,state))accepted++;else duplicates++;
    }
   }
  }
  return json({accepted,duplicates});
 }
 if(!await verifyResend(raw,request,env.EMAIL_WEBHOOK_SECRET))return json({error:"INVALID_SIGNATURE"},401);
 let body:any;try{body=JSON.parse(raw)}catch{return json({error:"INVALID_JSON"},400)}
 const eventId=request.headers.get("svix-id")||String(body?.id||"");
 const messageId=String(body?.data?.email_id||body?.data?.id||"");
 const type=String(body?.type||"");
 const state=type==="email.sent"?"sent":type==="email.delivered"?"delivered":type==="email.bounced"||type==="email.failed"?"failed":null;
 if(!eventId||!messageId||!state)return json({accepted:true,ignored:true});
 const inserted=await persistStatus(env,"email",eventId,messageId,state);
 return json({accepted:inserted,duplicate:!inserted});
}
