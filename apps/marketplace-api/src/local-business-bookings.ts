type LocalBookingDb = D1Database;
type LocalBookingPrincipal = { tenantId: string; userId: string; role: string };
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const err=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const makeId=()=> "lsb_"+crypto.randomUUID().replace(/-/g,"");
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
export async function enqueueLocalBusinessNotifications(db:LocalBookingDb,tenantId:string,bookingId:string,eventType:"local_business.booking.requested"|"local_business.booking.confirmed"|"local_business.booking.rejected"|"local_business.booking.cancelled"|"local_business.booking.rescheduled"){
 const tenant=await db.prepare("SELECT contact_email AS email,contact_phone AS phone FROM customer_tenants WHERE id=?").bind(tenantId).first<{email:string|null;phone:string|null}>();
 const booking=await db.prepare("SELECT contact FROM customer_local_service_bookings WHERE tenant_id=? AND id=?").bind(tenantId,bookingId).first<{contact:string}>();
 const customerContact=booking?.contact?.trim()||"",payload=JSON.stringify({bookingId}),statements:ReturnType<LocalBookingDb["prepare"]>[]=[];
 const add=(audience:"staff"|"customer",channel:"email"|"whatsapp",recipient:string)=>{
  if(!recipient||recipient.length>180)return;
  statements.push(db.prepare("INSERT OR IGNORE INTO customer_local_business_notification_outbox(id,tenant_id,event_key,event_type,channel,recipient,payload_json) VALUES(?,?,?,?,?,?,?)").bind(makeId(),tenantId,bookingId+":"+eventType+":"+audience,eventType,channel,recipient,payload));
 };
 if(tenant?.email&&tenant.email.length<=180)add("staff","email",tenant.email);
 if(tenant?.phone&&tenant.phone.length>=5&&tenant.phone.length<=180)add("staff","whatsapp",tenant.phone);
 if(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customerContact)&&customerContact.length<=180){
  if(customerContact!==tenant?.email)add("customer","email",customerContact);
 }else if(/^\+?[0-9 ()-]{7,20}$/.test(customerContact)&&customerContact.replace(/\D/g,"").length>=7&&customerContact!==tenant?.phone){
  add("customer","whatsapp",customerContact);
 }
 if(statements.length)await db.batch(statements);
}

export function validLocalBookingInterval(start:string,end:string,now=Date.now()){
 const a=Date.parse(start),b=Date.parse(end);
 return Number.isFinite(a)&&Number.isFinite(b)&&a>=now-300000&&b>a&&b-a<=8*60*60*1000;
}

export async function handleLocalBusinessBookingRoutes(req:Request,db:LocalBookingDb,p:LocalBookingPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const u=new URL(req.url),path=u.pathname,method=req.method;
 if(path==="/api/customer/local-business/booking-slots"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Local booking calendar access denied.",403);
  const from=str(u.searchParams.get("from"),40),to=str(u.searchParams.get("to"),40);
  if((from&&!Number.isFinite(Date.parse(from)))||(to&&!Number.isFinite(Date.parse(to)))||(from&&to&&Date.parse(from)>=Date.parse(to)))return err("INVALID_RANGE","A valid booking date range is required.",400);
  const rows=await db.prepare(`SELECT s.id,s.service_catalog_id AS serviceCatalogId,s.service_name AS serviceName,s.starts_at AS startsAt,s.ends_at AS endsAt,s.assigned_staff_id AS assignedStaffId,s.capacity,s.status,s.created_at AS createdAt,(SELECT COUNT(*) FROM customer_local_service_bookings b WHERE b.tenant_id=s.tenant_id AND b.slot_id=s.id AND b.status IN ('requested','confirmed')) AS reserved FROM customer_local_service_booking_slots s WHERE s.tenant_id=? AND (?='' OR s.starts_at>=?) AND (?='' OR s.starts_at<?) ORDER BY s.starts_at LIMIT 200`).bind(p.tenantId,from,from,to,to).all();
  return out({slots:rows.results,providerConnected:false,calendarConnected:false,notificationsConnected:false});
 }
 if(path==="/api/customer/local-business/booking-slots"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can create local booking slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const serviceName=str(b?.serviceName,160),startsAt=str(b?.startsAt,40),endsAt=str(b?.endsAt,40),assignedStaffId=str(b?.assignedStaffId,100),serviceCatalogId=str(b?.serviceCatalogId,100);
  const capacity=b?.capacity===undefined?1:Number(b.capacity);
  if(!b||Object.keys(b).some(k=>!["serviceName","startsAt","endsAt","assignedStaffId","serviceCatalogId","capacity"].includes(k))||serviceName.length<2||!validLocalBookingInterval(startsAt,endsAt)||!Number.isInteger(capacity)||capacity<1||capacity>20)return err("VALIDATION_ERROR","Provide a service, valid future start/end times (maximum 8 hours) and capacity from 1 to 20.",400);
  if(serviceCatalogId){
   const service=await db.prepare("SELECT id FROM customer_vertical_catalog_records WHERE tenant_id=? AND id=? AND vertical='local_services' AND record_type='service' AND status='active'").bind(p.tenantId,serviceCatalogId).first();
   if(!service)return err("SERVICE_NOT_FOUND","The service is not active in this workspace catalog.",404);
  }
  if(assignedStaffId){const member=await db.prepare("SELECT id FROM customer_memberships WHERE tenant_id=? AND id=? AND status='active' AND role IN ('staff','manager')").bind(p.tenantId,assignedStaffId).first();if(!member)return err("STAFF_NOT_FOUND","Assigned staff member is not active in this workspace.",404);}
  const overlap=await db.prepare("SELECT id FROM customer_local_service_booking_slots WHERE tenant_id=? AND status='open' AND starts_at<? AND ends_at>? AND ((?='' AND assigned_staff_id IS NULL) OR (?<>'' AND assigned_staff_id=?)) LIMIT 1").bind(p.tenantId,endsAt,startsAt,assignedStaffId,assignedStaffId,assignedStaffId).first();
  if(overlap)return err("BOOKING_SLOT_OVERLAP","This staff member already has an overlapping booking slot.",409);
  const slotId=makeId();
  await db.prepare("INSERT INTO customer_local_service_booking_slots(id,tenant_id,service_catalog_id,service_name,starts_at,ends_at,assigned_staff_id,capacity,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(slotId,p.tenantId,serviceCatalogId||null,serviceName,startsAt,endsAt,assignedStaffId||null,capacity,p.userId).run();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"local_business.booking_slot.created","local_service_booking_slot",slotId).run();
  return out({created:true,slotId,status:"open",providerConnected:false},201);
 }

 if(path==="/api/customer/local-business/staff"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Local business staff access denied.",403);
  if(!manager(p.role))return err("FORBIDDEN","Only workspace managers can view staff assignment availability.",403);
  const now=new Date().toISOString();
  const rows=await db.prepare(`SELECT m.id AS staffId,u.display_name AS displayName,u.email,m.role,
   (SELECT COUNT(*) FROM customer_local_service_booking_slots s WHERE s.tenant_id=m.tenant_id AND s.assigned_staff_id=m.id AND s.status='open' AND s.ends_at>?) AS upcomingSlots,
   (SELECT COUNT(*) FROM customer_local_service_booking_slots s WHERE s.tenant_id=m.tenant_id AND s.assigned_staff_id=m.id AND s.status='open' AND s.starts_at<=? AND s.ends_at>?) AS currentlyBusy
   FROM customer_memberships m JOIN customer_users u ON u.id=m.user_id
   WHERE m.tenant_id=? AND m.status='active' AND m.role IN ('staff','manager')
   ORDER BY u.display_name,u.email LIMIT 200`).bind(now,now,now,p.tenantId).all();
  return out({staff:rows.results});
 }
 const assignmentMatch=path.match(/^\\/api\\/customer\\/local-business\\/booking-slots\\/([A-Za-z0-9_-]{1,100})\\/assignment$/);
 if(assignmentMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can assign booking slots to staff.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const staffId=b?.staffId===null?"":str(b?.staffId,100);
  if(!b||Object.keys(b).length!==1||!("staffId" in b)||(b.staffId!==null&&(typeof b.staffId!=="string"||!staffId)))return err("VALIDATION_ERROR","Provide one active staffId, or null to unassign the slot.",400);
  const slot=await db.prepare("SELECT id,starts_at AS startsAt,ends_at AS endsAt,status,assigned_staff_id AS assignedStaffId FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,assignmentMatch[1]).first<{id:string;startsAt:string;endsAt:string;status:string;assignedStaffId:string|null}>();
  if(!slot)return err("BOOKING_SLOT_NOT_FOUND","Booking slot was not found in this workspace.",404);
  if(slot.status!=="open")return err("BOOKING_SLOT_NOT_OPEN","Only open booking slots can be assigned.",409);
  if((slot.assignedStaffId||"")===staffId)return out({updated:false,slotId:slot.id,staffId:staffId||null,message:"Staff assignment is already up to date."});
  if(staffId){
   const member=await db.prepare("SELECT id FROM customer_memberships WHERE tenant_id=? AND id=? AND status='active' AND role IN ('staff','manager')").bind(p.tenantId,staffId).first();
   if(!member)return err("STAFF_NOT_FOUND","Choose an active staff or manager in this workspace.",404);
   const overlap=await db.prepare("SELECT id FROM customer_local_service_booking_slots WHERE tenant_id=? AND id<>? AND status='open' AND assigned_staff_id=? AND starts_at<? AND ends_at>? LIMIT 1").bind(p.tenantId,slot.id,staffId,slot.endsAt,slot.startsAt).first();
   if(overlap)return err("STAFF_UNAVAILABLE","This staff member already has an overlapping booking slot.",409);
  }
  try{
   const changed=await db.prepare("UPDATE customer_local_service_booking_slots SET assigned_staff_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status='open'").bind(staffId||null,p.tenantId,slot.id).run();
   if(!changed.meta.changes)return err("BOOKING_SLOT_NOT_OPEN","The booking slot changed and is no longer available for assignment.",409);
  }catch{
   return err("STAFF_UNAVAILABLE","This staff member became unavailable because another overlapping slot was assigned.",409);
  }
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,staffId?"local_business.staff.assigned":"local_business.staff.unassigned","local_service_booking_slot",slot.id).run();
  return out({updated:true,slotId:slot.id,staffId:staffId||null,assigned:true});
 }
 const slotMatch=path.match(/^\/api\/customer\/local-business\/booking-slots\/([A-Za-z0-9_-]{1,100})$/);
 if(slotMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can update booking slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["open","blocked","completed"].includes(status))return err("VALIDATION_ERROR","Status must be open, blocked or completed.",400);
  const current=await db.prepare("SELECT id,assigned_staff_id AS assignedStaffId,starts_at AS startsAt,ends_at AS endsAt FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,slotMatch[1]).first<{id:string;assignedStaffId:string|null;startsAt:string;endsAt:string}>();
  if(!current)return err("BOOKING_SLOT_NOT_FOUND","Booking slot was not found in this workspace.",404);
  if(status!=="open"){const active=await db.prepare("SELECT id FROM customer_local_service_bookings WHERE tenant_id=? AND slot_id=? AND status IN ('requested','confirmed') LIMIT 1").bind(p.tenantId,slotMatch[1]).first();if(active)return err("BOOKINGS_PENDING","Resolve requested or confirmed bookings before blocking/completing this slot.",409);}
  if(status==="open"){
   const overlap=current.assignedStaffId
    ? await db.prepare("SELECT id FROM customer_local_service_booking_slots WHERE tenant_id=? AND id<>? AND status='open' AND assigned_staff_id=? AND starts_at<? AND ends_at>? LIMIT 1").bind(p.tenantId,slotMatch[1],current.assignedStaffId,current.endsAt,current.startsAt).first()
    : await db.prepare("SELECT id FROM customer_local_service_booking_slots WHERE tenant_id=? AND id<>? AND status='open' AND assigned_staff_id IS NULL AND starts_at<? AND ends_at>? LIMIT 1").bind(p.tenantId,slotMatch[1],current.endsAt,current.startsAt).first();
   if(overlap)return err("BOOKING_SLOT_OVERLAP","This staff member already has an overlapping open booking slot.",409);
  }
  const changed=await db.prepare("UPDATE customer_local_service_booking_slots SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(status,p.tenantId,slotMatch[1]).run();
  if(!changed.meta.changes)return err("BOOKING_SLOT_NOT_FOUND","Booking slot was not found in this workspace.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"local_business.booking_slot.status_updated","local_service_booking_slot",slotMatch[1]).run();
  return out({updated:true,status});
 }
 if(path==="/api/customer/local-business/bookings"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Local booking access denied.",403);
  const rows=await db.prepare("SELECT b.id,b.slot_id AS slotId,b.customer_name AS customerName,b.contact,b.notes,b.status,b.created_at AS createdAt,s.service_name AS serviceName,s.starts_at AS startsAt,s.ends_at AS endsAt,s.assigned_staff_id AS assignedStaffId FROM customer_local_service_bookings b JOIN customer_local_service_booking_slots s ON s.tenant_id=b.tenant_id AND s.id=b.slot_id WHERE b.tenant_id=? ORDER BY s.starts_at DESC LIMIT 200").bind(p.tenantId).all();
  return out({bookings:rows.results});
 }
 if(path==="/api/customer/local-business/bookings"&&method==="POST"){
  if(!canConfigure)return err("FORBIDDEN","Booking requests require an authorised workspace member.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,slotId=str(b?.slotId,100),customerName=str(b?.customerName,120),contact=str(b?.contact,160),notes=str(b?.notes,500),key=str(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160);
  if(!b||Object.keys(b).some(k=>!["slotId","customerName","contact","notes","idempotencyKey"].includes(k))||!slotId||customerName.length<2||contact.length<5||!key||key.length<8)return err("VALIDATION_ERROR","A slot, customer name, contact and idempotency key (8+ characters) are required.",400);
  const slot=await db.prepare("SELECT id,capacity,status,starts_at AS startsAt FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,slotId).first<{id:string;capacity:number;status:string;startsAt:string}>();
  if(!slot||slot.status!=="open"||Date.parse(slot.startsAt)<=Date.now())return err("BOOKING_SLOT_UNAVAILABLE","This booking slot is not available.",409);
  const existing=await db.prepare("SELECT id,slot_id AS slotId,customer_name AS customerName,contact,notes,status FROM customer_local_service_bookings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
  if(existing){if(existing.slotId!==slotId||existing.customerName!==customerName||existing.contact!==contact||existing.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different booking details.",409);return out({created:false,booking:existing},200);}
  const inserted=await db.prepare("INSERT OR IGNORE INTO customer_local_service_bookings(id,tenant_id,slot_id,created_by,customer_name,contact,notes,idempotency_key) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM customer_local_service_bookings WHERE tenant_id=? AND slot_id=? AND status IN ('requested','confirmed')) < ? AND EXISTS(SELECT 1 FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=? AND status='open' AND starts_at>?)").bind(makeId(),p.tenantId,slotId,p.userId,customerName,contact,notes,key,p.tenantId,slotId,slot.capacity,p.tenantId,slotId,new Date().toISOString()).run();
  if(!inserted.meta.changes){const replay=await db.prepare("SELECT id,slot_id AS slotId,customer_name AS customerName,contact,notes,status FROM customer_local_service_bookings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();if(replay){if(replay.slotId!==slotId||replay.customerName!==customerName||replay.contact!==contact||replay.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different booking details.",409);return out({created:false,booking:replay},200);}return err("BOOKING_CAPACITY_EXCEEDED","The selected slot is full or unavailable. Refresh the calendar.",409);}
  const saved=await db.prepare("SELECT id,slot_id AS slotId,customer_name AS customerName,contact,notes,status,created_at AS createdAt FROM customer_local_service_bookings WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"local_business.booking.requested","local_service_booking",String((saved as any)?.id||"")).run();
  if((saved as any)?.id)await enqueueLocalBusinessNotifications(db,p.tenantId,String((saved as any).id),"local_business.booking.requested");
  return out({created:true,booking:saved,bookingConfirmed:false,externalActionTaken:false},201);
 }
 const bookingMatch=path.match(/^\/api\/customer\/local-business\/bookings\/([A-Za-z0-9_-]{1,100})$/);
 if(bookingMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can confirm, reject or cancel bookings.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20),targetSlotId=str(b?.slotId,100);
  if(!b||Object.keys(b).some(k=>k!=="status"&&k!=="slotId")||(!targetSlotId&&!["confirmed","rejected","cancelled"].includes(status))||(targetSlotId&&status))return err("VALIDATION_ERROR","Provide either a valid status (confirmed, rejected or cancelled) or a target slotId to reschedule.",400);
  if(targetSlotId){
   const current=await db.prepare("SELECT id,slot_id AS slotId,status FROM customer_local_service_bookings WHERE tenant_id=? AND id=?").bind(p.tenantId,bookingMatch[1]).first<{id:string;slotId:string;status:string}>();
   if(!current||![ "requested","confirmed" ].includes(current.status))return err("BOOKING_NOT_FOUND_OR_CLOSED","Only an active booking in this workspace can be rescheduled.",404);
   if(current.slotId===targetSlotId)return err("SAME_BOOKING_SLOT","Choose a different booking slot to reschedule.",400);
   const target=await db.prepare("SELECT id,capacity,status,starts_at AS startsAt FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,targetSlotId).first<{id:string;capacity:number;status:string;startsAt:string}>();
   if(!target||target.status!=="open"||Date.parse(target.startsAt)<=Date.now())return err("BOOKING_SLOT_UNAVAILABLE","The requested replacement slot is not available.",409);
   const moved=await db.prepare("UPDATE customer_local_service_bookings SET slot_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND slot_id=? AND status IN ('requested','confirmed') AND (SELECT COUNT(*) FROM customer_local_service_bookings WHERE tenant_id=? AND slot_id=? AND status IN ('requested','confirmed')) < ? AND EXISTS(SELECT 1 FROM customer_local_service_booking_slots WHERE tenant_id=? AND id=? AND status='open' AND starts_at>?)").bind(targetSlotId,p.tenantId,bookingMatch[1],current.slotId,p.tenantId,targetSlotId,target.capacity,p.tenantId,targetSlotId,new Date().toISOString()).run();
   if(!moved.meta.changes)return err("BOOKING_CAPACITY_EXCEEDED","The replacement slot is full or no longer available. Refresh the calendar.",409);
   await db.batch([
    db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"local_business.booking.rescheduled","local_service_booking",bookingMatch[1]),
    ...(current.status==="confirmed"?[db.prepare("INSERT OR IGNORE INTO customer_local_business_calendar_sync_jobs(id,tenant_id,booking_id,event_key,event_type) VALUES(?,?,?,?,?)").bind(makeId(),p.tenantId,bookingMatch[1],bookingMatch[1]+":rescheduled","confirmed")]:[]),
   ]);
   await enqueueLocalBusinessNotifications(db,p.tenantId,bookingMatch[1],"local_business.booking.rescheduled");
   return out({updated:true,rescheduled:true,bookingId:bookingMatch[1],slotId:targetSlotId,status:current.status,externalNotificationSent:false});
  }
  const changed=await db.prepare("UPDATE customer_local_service_bookings SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status IN ('requested','confirmed') AND EXISTS(SELECT 1 FROM customer_local_service_booking_slots s WHERE s.tenant_id=customer_local_service_bookings.tenant_id AND s.id=customer_local_service_bookings.slot_id AND s.status='open')").bind(status,p.tenantId,bookingMatch[1]).run();
  if(!changed.meta.changes)return err("BOOKING_NOT_FOUND_OR_CLOSED","Booking was not found, its slot is unavailable, or it is already closed.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"local_business.booking.status_updated","local_service_booking",bookingMatch[1]).run();
  await enqueueLocalBusinessNotifications(db,p.tenantId,bookingMatch[1],"local_business.booking."+status as "local_business.booking.confirmed"|"local_business.booking.rejected"|"local_business.booking.cancelled");
  if(status==="confirmed"||status==="cancelled")await db.prepare("INSERT OR IGNORE INTO customer_local_business_calendar_sync_jobs(id,tenant_id,booking_id,event_key,event_type) VALUES(?,?,?,?,?)").bind(makeId(),p.tenantId,bookingMatch[1],bookingMatch[1]+":"+status,status).run();
  return out({updated:true,status,bookingConfirmed:status==="confirmed",externalNotificationSent:false});
 }
 return null;
}
