type ViewingDb = D1Database;
type ViewingPrincipal = { tenantId: string; userId: string; role: string };
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const err=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const makeId=()=> "rev_"+crypto.randomUUID().replace(/-/g,"");
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
export function validViewingInterval(start:string,end:string,now=Date.now()){
 const a=Date.parse(start),b=Date.parse(end);
 return Number.isFinite(a)&&Number.isFinite(b)&&a>=now-300000&&b>a&&b-a<=4*60*60*1000;
}
export async function handleRealEstateViewingRoutes(req:Request,db:ViewingDb,p:ViewingPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const u=new URL(req.url),path=u.pathname,method=req.method;
 if(path==="/api/customer/real-estate/viewing-slots"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Viewing calendar access denied.",403);
  const from=str(u.searchParams.get("from"),40),to=str(u.searchParams.get("to"),40);
  if((from&&!Number.isFinite(Date.parse(from)))||(to&&!Number.isFinite(Date.parse(to)))||(from&&to&&Date.parse(from)>=Date.parse(to)))return err("INVALID_RANGE","A valid viewing date range is required.",400);
  const rows=await db.prepare(`SELECT s.id,s.property_catalog_id AS propertyCatalogId,s.property_name AS propertyName,s.starts_at AS startsAt,s.ends_at AS endsAt,s.assigned_staff_id AS assignedStaffId,s.capacity,s.status,s.created_at AS createdAt,(SELECT COUNT(*) FROM customer_real_estate_viewings v WHERE v.tenant_id=s.tenant_id AND v.slot_id=s.id AND v.status IN ('requested','approved')) AS reserved FROM customer_real_estate_viewing_slots s WHERE s.tenant_id=? AND (?='' OR s.starts_at>=?) AND (?='' OR s.starts_at<?) ORDER BY s.starts_at LIMIT 200`).bind(p.tenantId,from,from,to,to).all();
  return out({slots:rows.results,providerConnected:false,externalCalendarConnected:false});
 }
 if(path==="/api/customer/real-estate/viewing-slots"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can create viewing slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const propertyName=str(b?.propertyName,160),startsAt=str(b?.startsAt,40),endsAt=str(b?.endsAt,40),assignedStaffId=str(b?.assignedStaffId,100),propertyCatalogId=str(b?.propertyCatalogId,100);
  const capacity=b?.capacity===undefined?1:Number(b.capacity);
  if(!b||Object.keys(b).some(k=>!["propertyName","startsAt","endsAt","assignedStaffId","propertyCatalogId","capacity"].includes(k))||propertyName.length<2||!validViewingInterval(startsAt,endsAt)||!Number.isInteger(capacity)||capacity<1||capacity>10)return err("VALIDATION_ERROR","Provide a property, valid future start/end times (maximum 4 hours) and capacity from 1 to 10.",400);
  if(propertyCatalogId){
   const property=await db.prepare("SELECT id FROM customer_vertical_catalog_records WHERE tenant_id=? AND id=? AND vertical='real_estate' AND record_type='property' AND status='active'").bind(p.tenantId,propertyCatalogId).first();
   if(!property)return err("PROPERTY_NOT_FOUND","The property is not active in this workspace catalog.",404);
  }
  if(assignedStaffId){const member=await db.prepare("SELECT id FROM customer_memberships WHERE tenant_id=? AND id=? AND status='active'").bind(p.tenantId,assignedStaffId).first();if(!member)return err("STAFF_NOT_FOUND","Assigned staff member is not active in this workspace.",404);}
  const overlap=await db.prepare("SELECT id FROM customer_real_estate_viewing_slots WHERE tenant_id=? AND status='open' AND starts_at<? AND ends_at>? AND ((?='' AND assigned_staff_id IS NULL) OR (?<>'' AND assigned_staff_id=?)) LIMIT 1").bind(p.tenantId,endsAt,startsAt,assignedStaffId,assignedStaffId,assignedStaffId).first();
  if(overlap)return err("VIEWING_SLOT_OVERLAP","This staff member already has an overlapping viewing slot.",409);
  const slotId=makeId();
  await db.prepare("INSERT INTO customer_real_estate_viewing_slots(id,tenant_id,property_catalog_id,property_name,starts_at,ends_at,assigned_staff_id,capacity,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(slotId,p.tenantId,propertyCatalogId||null,propertyName,startsAt,endsAt,assignedStaffId||null,capacity,p.userId).run();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"real_estate.viewing_slot.created","real_estate_viewing_slot",slotId).run();
  return out({created:true,slotId,status:"open",providerConnected:false},201);
 }
 const slotMatch=path.match(/^\/api\/customer\/real-estate\/viewing-slots\/([A-Za-z0-9_-]{1,100})$/);
 if(slotMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can update viewing slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["open","blocked","completed"].includes(status))return err("VALIDATION_ERROR","Status must be open, blocked or completed.",400);
  if(status!=="open"){
   const active=await db.prepare("SELECT id FROM customer_real_estate_viewings WHERE tenant_id=? AND slot_id=? AND status IN ('requested','approved') LIMIT 1").bind(p.tenantId,slotMatch[1]).first();
   if(active)return err("VIEWINGS_PENDING","Resolve requested or approved viewings before blocking/completing this slot.",409);
  }
  const changed=await db.prepare("UPDATE customer_real_estate_viewing_slots SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(status,p.tenantId,slotMatch[1]).run();
  if(!changed.meta.changes)return err("VIEWING_SLOT_NOT_FOUND","Viewing slot was not found in this workspace.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"real_estate.viewing_slot.status_updated","real_estate_viewing_slot",slotMatch[1]).run();
  return out({updated:true,status});
 }
 if(path==="/api/customer/real-estate/viewings"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Viewing request access denied.",403);
  const rows=await db.prepare("SELECT v.id,v.slot_id AS slotId,v.requester_name AS requesterName,v.contact,v.notes,v.status,v.created_at AS createdAt,s.property_name AS propertyName,s.starts_at AS startsAt,s.ends_at AS endsAt,s.assigned_staff_id AS assignedStaffId FROM customer_real_estate_viewings v JOIN customer_real_estate_viewing_slots s ON s.tenant_id=v.tenant_id AND s.id=v.slot_id WHERE v.tenant_id=? ORDER BY s.starts_at DESC LIMIT 200").bind(p.tenantId).all();
  return out({viewings:rows.results});
 }
 if(path==="/api/customer/real-estate/viewings"&&method==="POST"){
  if(!canConfigure)return err("FORBIDDEN","Viewing requests require an authorised workspace member.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,slotId=str(b?.slotId,100),requesterName=str(b?.requesterName,120),contact=str(b?.contact,160),notes=str(b?.notes,500),key=str(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!b||Object.keys(b).some(k=>!["slotId","requesterName","contact","notes","idempotencyKey"].includes(k))||!slotId||requesterName.length<2||contact.length<5||!key||key.length<8)return err("VALIDATION_ERROR","A slot, requester name, contact and idempotency key (8+ characters) are required.",400);
  const slot=await db.prepare("SELECT id,capacity,status,starts_at AS startsAt FROM customer_real_estate_viewing_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,slotId).first<{id:string;capacity:number;status:string;startsAt:string}>();
  if(!slot||slot.status!=="open"||Date.parse(slot.startsAt)<=Date.now())return err("VIEWING_SLOT_UNAVAILABLE","This viewing slot is not available.",409);
  const existing=await db.prepare("SELECT id,slot_id AS slotId,requester_name AS requesterName,contact,notes,status FROM customer_real_estate_viewings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
  if(existing){
   if(existing.slotId!==slotId||existing.requesterName!==requesterName||existing.contact!==contact||existing.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different viewing details.",409);
   return out({created:false,viewing:existing},200);
  }
  const inserted=await db.prepare("INSERT OR IGNORE INTO customer_real_estate_viewings(id,tenant_id,slot_id,created_by,requester_name,contact,notes,idempotency_key) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM customer_real_estate_viewings WHERE tenant_id=? AND slot_id=? AND status IN ('requested','approved')) < ? AND EXISTS(SELECT 1 FROM customer_real_estate_viewing_slots WHERE tenant_id=? AND id=? AND status='open' AND starts_at>?)").bind(makeId(),p.tenantId,slotId,p.userId,requesterName,contact,notes,key,p.tenantId,slotId,slot.capacity,p.tenantId,slotId,new Date().toISOString()).run();
  if(!inserted.meta.changes){const replay=await db.prepare("SELECT id,slot_id AS slotId,requester_name AS requesterName,contact,notes,status FROM customer_real_estate_viewings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();if(replay){if(replay.slotId!==slotId||replay.requesterName!==requesterName||replay.contact!==contact||replay.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different viewing details.",409);return out({created:false,viewing:replay},200);}return err("VIEWING_SLOT_FULL","The viewing slot filled or became unavailable. Refresh the calendar.",409);}
  const saved=await db.prepare("SELECT id,slot_id AS slotId,requester_name AS requesterName,contact,notes,status,created_at AS createdAt FROM customer_real_estate_viewings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"real_estate.viewing.requested","real_estate_viewing",String((saved as any)?.id||"")).run();
  return out({created:true,viewing:saved,externalActionTaken:false},201);
 }
 const viewingMatch=path.match(/^\/api\/customer\/real-estate\/viewings\/([A-Za-z0-9_-]{1,100})$/);
 if(viewingMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can approve or update viewings.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["approved","rejected","cancelled"].includes(status))return err("VALIDATION_ERROR","Status must be approved, rejected or cancelled.",400);
  const changed=await db.prepare("UPDATE customer_real_estate_viewings SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status IN ('requested','approved')").bind(status,p.tenantId,viewingMatch[1]).run();
  if(!changed.meta.changes)return err("VIEWING_NOT_FOUND_OR_CLOSED","Viewing was not found or is already closed.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"real_estate.viewing.status_updated","real_estate_viewing",viewingMatch[1]).run();
  return out({updated:true,status,externalNotificationSent:false});
 }
 return null;
}
