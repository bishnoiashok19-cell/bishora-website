-- Clinic appointment workflow: requests reserve a slot but require explicit staff approval.
-- Existing appointments remain approved; only newly created public requests are pending.
ALTER TABLE appointments
  ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (approval_status IN ('pending','approved','rejected'));

DROP TRIGGER IF EXISTS appointments_queue_booking_notification;
CREATE TRIGGER appointments_queue_booking_notification
AFTER INSERT ON appointments
WHEN NEW.approval_status='approved'
 AND (SELECT notification_sms_consent FROM patients WHERE tenant_id=NEW.tenant_id AND id=NEW.patient_id)=1
BEGIN
 INSERT INTO appointment_notification_outbox(id,tenant_id,appointment_id,channel,event_type,recipient_ref,payload_json,scheduled_at)
 VALUES('notify_' || lower(hex(randomblob(16))),NEW.tenant_id,NEW.id,'sms','booking_confirmation',NEW.patient_id,
  json_object('appointmentId',NEW.id,'event','booking_confirmation'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

DROP TRIGGER IF EXISTS appointments_queue_cancellation_notification;
CREATE TRIGGER appointments_queue_cancellation_notification
AFTER UPDATE OF status ON appointments
WHEN OLD.status='confirmed' AND NEW.status='cancelled' AND OLD.approval_status='approved'
 AND (SELECT notification_sms_consent FROM patients WHERE tenant_id=NEW.tenant_id AND id=NEW.patient_id)=1
BEGIN
 INSERT INTO appointment_notification_outbox(id,tenant_id,appointment_id,channel,event_type,recipient_ref,payload_json,scheduled_at)
 VALUES('notify_' || lower(hex(randomblob(16))),NEW.tenant_id,NEW.id,'sms','cancellation',NEW.patient_id,
  json_object('appointmentId',NEW.id,'event','cancellation'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TRIGGER appointments_queue_approval_notification
AFTER UPDATE OF approval_status ON appointments
WHEN OLD.approval_status='pending' AND NEW.approval_status='approved'
 AND (SELECT notification_sms_consent FROM patients WHERE tenant_id=NEW.tenant_id AND id=NEW.patient_id)=1
BEGIN
 INSERT INTO appointment_notification_outbox(id,tenant_id,appointment_id,channel,event_type,recipient_ref,payload_json,scheduled_at)
 VALUES('notify_' || lower(hex(randomblob(16))),NEW.tenant_id,NEW.id,'sms','booking_confirmation',NEW.patient_id,
  json_object('appointmentId',NEW.id,'event','booking_confirmation'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
