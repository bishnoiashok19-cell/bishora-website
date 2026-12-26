CREATE UNIQUE INDEX idx_appointment_slots_tenant_id
ON appointment_slots(tenant_id, id);

DROP TRIGGER IF EXISTS appointments_validate_open_slot;

CREATE TRIGGER appointments_validate_open_slot
BEFORE INSERT ON appointments
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM appointment_slots s
    JOIN doctors d
      ON d.tenant_id = s.tenant_id
     AND d.id = s.doctor_id
     AND d.active = 1
    JOIN services sv
      ON sv.tenant_id = s.tenant_id
     AND sv.id = s.service_id
     AND sv.active = 1
    WHERE s.id = NEW.slot_id
      AND s.tenant_id = NEW.tenant_id
      AND s.doctor_id = NEW.doctor_id
      AND s.service_id = NEW.service_id
      AND s.status = 'open'
      AND julianday(s.starts_at) > julianday('now')
  ) THEN RAISE(ABORT, 'SLOT_UNAVAILABLE') END;
END;

CREATE UNIQUE INDEX idx_appointments_active_slot
ON appointments(tenant_id, slot_id)
WHERE status != 'cancelled';
