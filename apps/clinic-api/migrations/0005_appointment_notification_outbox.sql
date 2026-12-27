ALTER TABLE patients ADD COLUMN notification_sms_consent INTEGER NOT NULL DEFAULT 0 CHECK (notification_sms_consent IN (0,1));

CREATE TRIGGER appointments_queue_booking_notification
AFTER INSERT ON appointments
WHEN (SELECT notification_sms_consent FROM patients WHERE tenant_id=NEW.tenant_id AND id=NEW.patient_id)=1
BEGIN
 INSERT INTO appointment_notification_outbox(id,tenant_id,appointment_id,channel,event_type,recipient_ref,payload_json,scheduled_at)
 VALUES('notify_' || lower(hex(randomblob(16))),NEW.tenant_id,NEW.id,'sms','booking_confirmation',NEW.patient_id,
  json_object('appointmentId',NEW.id,'event','booking_confirmation'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TRIGGER appointments_queue_cancellation_notification
AFTER UPDATE OF status ON appointments
WHEN OLD.status='confirmed' AND NEW.status='cancelled'
 AND (SELECT notification_sms_consent FROM patients WHERE tenant_id=NEW.tenant_id AND id=NEW.patient_id)=1
BEGIN
 INSERT INTO appointment_notification_outbox(id,tenant_id,appointment_id,channel,event_type,recipient_ref,payload_json,scheduled_at)
 VALUES('notify_' || lower(hex(randomblob(16))),NEW.tenant_id,NEW.id,'sms','cancellation',NEW.patient_id,
  json_object('appointmentId',NEW.id,'event','cancellation'),
  strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
