type RestaurantDb = D1Database;
type RestaurantPrincipal = { tenantId: string; userId: string; role: string };
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const err=(code:string,message:string,status:number)=>out({error:{code,message}},status);
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const makeId=()=> "rsv_"+crypto.randomUUID().replace(/-/g,"");
const manager=(role:string)=>["business_owner","workspace_admin","manager"].includes(role);
async function enqueueRestaurantNotifications(db:RestaurantDb,tenantId:string,reservationId:string,eventType:"restaurant.reservation.requested"|"restaurant.reservation.confirmed"|"restaurant.reservation.rejected"|"restaurant.reservation.cancelled"){
 const tenant=await db.prepare("SELECT contact_email AS email,contact_phone AS phone FROM customer_tenants WHERE id=?").bind(tenantId).first<{email:string|null;phone:string|null}>();
 const payload=JSON.stringify({reservationId});
 const statements=[];
 if(tenant?.email&&tenant.email.length<=180)statements.push(db.prepare("INSERT OR IGNORE INTO customer_notification_outbox(id,tenant_id,event_key,event_type,channel,recipient,payload_json) VALUES(?,?,?,?,?,?,?)").bind(makeId(),tenantId,reservationId+":"+eventType,eventType,"email",tenant.email,payload));
 if(tenant?.phone&&tenant.phone.length>=5&&tenant.phone.length<=180)statements.push(db.prepare("INSERT OR IGNORE INTO customer_notification_outbox(id,tenant_id,event_key,event_type,channel,recipient,payload_json) VALUES(?,?,?,?,?,?,?)").bind(makeId(),tenantId,reservationId+":"+eventType,eventType,"whatsapp",tenant.phone,payload));
 if(statements.length)await db.batch(statements);
}
export function validRestaurantInterval(start:string,end:string,now=Date.now()){
 const a=Date.parse(start),b=Date.parse(end);
 return Number.isFinite(a)&&Number.isFinite(b)&&a>=now-300000&&b>a&&b-a<=4*60*60*1000;
}
export async function handleRestaurantReservationRoutes(req:Request,db:RestaurantDb,p:RestaurantPrincipal,canRead:boolean,canConfigure:boolean):Promise<Response|null>{
 const u=new URL(req.url),path=u.pathname,method=req.method;
 if(path==="/api/customer/restaurant/reservation-slots"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Reservation calendar access denied.",403);
  const from=str(u.searchParams.get("from"),40),to=str(u.searchParams.get("to"),40);
  if((from&&!Number.isFinite(Date.parse(from)))||(to&&!Number.isFinite(Date.parse(to)))||(from&&to&&Date.parse(from)>=Date.parse(to)))return err("INVALID_RANGE","A valid reservation date range is required.",400);
  const rows=await db.prepare(`SELECT s.id,s.label,s.starts_at AS startsAt,s.ends_at AS endsAt,s.capacity,s.assigned_staff_id AS assignedStaffId,s.status,s.created_at AS createdAt,(SELECT COALESCE(SUM(r.party_size),0) FROM customer_restaurant_reservations r WHERE r.tenant_id=s.tenant_id AND r.slot_id=s.id AND r.status IN ('requested','confirmed')) AS reservedCovers,MAX(s.capacity-(SELECT COALESCE(SUM(r.party_size),0) FROM customer_restaurant_reservations r WHERE r.tenant_id=s.tenant_id AND r.slot_id=s.id AND r.status IN ('requested','confirmed')),0) AS remainingCovers FROM customer_restaurant_reservation_slots s WHERE s.tenant_id=? AND (?='' OR s.starts_at>=?) AND (?='' OR s.starts_at<?) ORDER BY s.starts_at LIMIT 200`).bind(p.tenantId,from,from,to,to).all();
  return out({slots:rows.results,providerConnected:false,calendarConnected:false,notificationsConnected:false});
 }
 if(path==="/api/customer/restaurant/reservation-slots"&&method==="POST"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can create reservation slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const label=str(b?.label,120),startsAt=str(b?.startsAt,40),endsAt=str(b?.endsAt,40),assignedStaffId=str(b?.assignedStaffId,100),capacity=b?.capacity===undefined?20:Number(b.capacity);
  if(!b||Object.keys(b).some(k=>!["label","startsAt","endsAt","assignedStaffId","capacity"].includes(k))||label.length<2||!validRestaurantInterval(startsAt,endsAt)||!Number.isInteger(capacity)||capacity<1||capacity>100)return err("VALIDATION_ERROR","Provide a slot label, valid future start/end times (maximum 4 hours) and capacity from 1 to 100.",400);
  if(assignedStaffId){const member=await db.prepare("SELECT id FROM customer_memberships WHERE tenant_id=? AND id=? AND status='active'").bind(p.tenantId,assignedStaffId).first();if(!member)return err("STAFF_NOT_FOUND","Assigned staff member is not active in this workspace.",404);}
  const overlap=await db.prepare("SELECT id FROM customer_restaurant_reservation_slots WHERE tenant_id=? AND status='open' AND starts_at<? AND ends_at>? AND (label=? OR (?<>'' AND assigned_staff_id=?)) LIMIT 1").bind(p.tenantId,endsAt,startsAt,label,assignedStaffId,assignedStaffId).first();
  if(overlap)return err("RESERVATION_SLOT_OVERLAP","This staff member already has an overlapping reservation slot.",409);
  const slotId=makeId();
  await db.prepare("INSERT INTO customer_restaurant_reservation_slots(id,tenant_id,label,starts_at,ends_at,capacity,assigned_staff_id,created_by) VALUES(?,?,?,?,?,?,?,?)").bind(slotId,p.tenantId,label,startsAt,endsAt,capacity,assignedStaffId||null,p.userId).run();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"restaurant.reservation_slot.created","restaurant_reservation_slot",slotId).run();
  return out({created:true,slotId,status:"open",providerConnected:false},201);
 }
 const slotMatch=path.match(/^\/api\/customer\/restaurant\/reservation-slots\/([A-Za-z0-9_-]{1,100})$/);
 if(slotMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can update reservation slots.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["open","blocked","completed"].includes(status))return err("VALIDATION_ERROR","Status must be open, blocked or completed.",400);
  if(status!=="open"){
   const active=await db.prepare("SELECT id FROM customer_restaurant_reservations WHERE tenant_id=? AND slot_id=? AND status IN ('requested','confirmed') LIMIT 1").bind(p.tenantId,slotMatch[1]).first();
   if(active)return err("RESERVATIONS_PENDING","Resolve requested or confirmed reservations before blocking/completing this slot.",409);
  }
  const changed=await db.prepare("UPDATE customer_restaurant_reservation_slots SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=?").bind(status,p.tenantId,slotMatch[1]).run();
  if(!changed.meta.changes)return err("RESERVATION_SLOT_NOT_FOUND","Reservation slot was not found in this workspace.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"restaurant.reservation_slot.status_updated","restaurant_reservation_slot",slotMatch[1]).run();
  return out({updated:true,status});
 }
 if(path==="/api/customer/restaurant/reservations"&&method==="GET"){
  if(!canRead)return err("FORBIDDEN","Reservation request access denied.",403);
  const rows=await db.prepare("SELECT r.id,r.slot_id AS slotId,r.guest_name AS guestName,r.contact,r.party_size AS partySize,r.notes,r.status,r.created_at AS createdAt,s.label AS slotLabel,s.starts_at AS startsAt,s.ends_at AS endsAt,s.assigned_staff_id AS assignedStaffId FROM customer_restaurant_reservations r JOIN customer_restaurant_reservation_slots s ON s.tenant_id=r.tenant_id AND s.id=r.slot_id WHERE r.tenant_id=? ORDER BY s.starts_at DESC LIMIT 200").bind(p.tenantId).all();
  return out({reservations:rows.results});
 }
 if(path==="/api/customer/restaurant/reservations"&&method==="POST"){
  if(!canConfigure)return err("FORBIDDEN","Reservation requests require an authorised workspace member.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,slotId=str(b?.slotId,100),guestName=str(b?.guestName,120),contact=str(b?.contact,160),notes=str(b?.notes,500),key=str(b?.idempotencyKey||req.headers.get("Idempotency-Key"),160),partySize=b?.partySize===undefined?0:Number(b.partySize);
  if(!b||Object.keys(b).some(k=>!["slotId","guestName","contact","partySize","notes","idempotencyKey"].includes(k))||!slotId||guestName.length<2||contact.length<5||!Number.isInteger(partySize)||partySize<1||partySize>20||!key||key.length<8)return err("VALIDATION_ERROR","A slot, guest name, contact, party size from 1 to 20 and idempotency key (8+ characters) are required.",400);
  const slot=await db.prepare("SELECT id,capacity,status,starts_at AS startsAt FROM customer_restaurant_reservation_slots WHERE tenant_id=? AND id=?").bind(p.tenantId,slotId).first<{id:string;capacity:number;status:string;startsAt:string}>();
  if(!slot||slot.status!=="open"||Date.parse(slot.startsAt)<=Date.now())return err("RESERVATION_SLOT_UNAVAILABLE","This reservation slot is not available.",409);
  const existing=await db.prepare("SELECT id,slot_id AS slotId,guest_name AS guestName,contact,party_size AS partySize,notes,status FROM customer_restaurant_reservations WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
  if(existing){
   if(existing.slotId!==slotId||existing.guestName!==guestName||existing.contact!==contact||existing.partySize!==partySize||existing.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different reservation details.",409);
   return out({created:false,reservation:existing},200);
  }
  const inserted=await db.prepare("INSERT OR IGNORE INTO customer_restaurant_reservations(id,tenant_id,slot_id,created_by,guest_name,contact,party_size,notes,idempotency_key) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(party_size),0) FROM customer_restaurant_reservations WHERE tenant_id=? AND slot_id=? AND status IN ('requested','confirmed')) + ? <= ? AND EXISTS(SELECT 1 FROM customer_restaurant_reservation_slots WHERE tenant_id=? AND id=? AND status='open' AND starts_at>?)").bind(makeId(),p.tenantId,slotId,p.userId,guestName,contact,partySize,notes,key,p.tenantId,slotId,partySize,slot.capacity,p.tenantId,slotId,new Date().toISOString()).run();
  if(!inserted.meta.changes){
   const replay=await db.prepare("SELECT id,slot_id AS slotId,guest_name AS guestName,contact,party_size AS partySize,notes,status FROM customer_restaurant_reservations WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first<any>();
   if(replay){if(replay.slotId!==slotId||replay.guestName!==guestName||replay.contact!==contact||replay.partySize!==partySize||replay.notes!==notes)return err("IDEMPOTENCY_CONFLICT","This idempotency key was already used for different reservation details.",409);return out({created:false,reservation:replay},200);}
   return err("RESERVATION_CAPACITY_EXCEEDED","The selected slot does not have enough remaining capacity.",409);
  }
  const saved=await db.prepare("SELECT id,slot_id AS slotId,guest_name AS guestName,contact,party_size AS partySize,notes,status,created_at AS createdAt FROM customer_restaurant_reservations WHERE tenant_id=? AND idempotency_key=?").bind(p.tenantId,key).first();
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"restaurant.reservation.requested","restaurant_reservation",String((saved as any)?.id||"")).run();
  if((saved as any)?.id)await enqueueRestaurantNotifications(db,p.tenantId,String((saved as any).id),"restaurant.reservation.requested");
  return out({created:true,reservation:saved,bookingConfirmed:false,externalActionTaken:false},201);
 }
 const reservationMatch=path.match(/^\/api\/customer\/restaurant\/reservations\/([A-Za-z0-9_-]{1,100})$/);
 if(reservationMatch&&method==="PATCH"){
  if(!canConfigure||!manager(p.role))return err("FORBIDDEN","Only workspace managers can confirm, reject or cancel reservations.",403);
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null,status=str(b?.status,20);
  if(!b||Object.keys(b).some(k=>k!=="status")||!["confirmed","rejected","cancelled"].includes(status))return err("VALIDATION_ERROR","Status must be confirmed, rejected or cancelled.",400);
  const changed=await db.prepare("UPDATE customer_restaurant_reservations SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=? AND id=? AND status IN ('requested','confirmed') AND EXISTS(SELECT 1 FROM customer_restaurant_reservation_slots s WHERE s.tenant_id=customer_restaurant_reservations.tenant_id AND s.id=customer_restaurant_reservations.slot_id AND s.status='open')").bind(status,p.tenantId,reservationMatch[1]).run();
  if(!changed.meta.changes)return err("RESERVATION_NOT_FOUND_OR_CLOSED","Reservation was not found, its slot is unavailable, or it is already closed.",404);
  await db.prepare("INSERT INTO customer_audit_events(id,tenant_id,actor_user_id,action,resource_type,resource_id) VALUES(?,?,?,?,?,?)").bind(makeId(),p.tenantId,p.userId,"restaurant.reservation.status_updated","restaurant_reservation",reservationMatch[1]).run();
  if(status==="confirmed"||status==="cancelled"||status==="rejected"){
   const calendarEventType=status==="confirmed"?"confirmed":"cancelled";
   await db.prepare("INSERT OR IGNORE INTO customer_calendar_sync_jobs(id,tenant_id,reservation_id,event_key,event_type) VALUES(?,?,?,?,?)").bind(makeId(),p.tenantId,reservationMatch[1],reservationMatch[1]+":"+calendarEventType,calendarEventType).run();
  }
  await enqueueRestaurantNotifications(db,p.tenantId,reservationMatch[1],"restaurant.reservation."+status as "restaurant.reservation.confirmed"|"restaurant.reservation.rejected"|"restaurant.reservation.cancelled");
  return out({updated:true,status,bookingConfirmed:status==="confirmed",externalNotificationSent:false});
 }
 return null;
}
