CREATE UNIQUE INDEX idx_appointments_tenant_id ON appointments(tenant_id, id);

PRAGMA foreign_keys = ON;

-- Clinic operational foundation. No patient clinical-note content is stored here.
-- Identity values must come from a verified server-side authentication layer before
-- any future API route grants access to these records.

CREATE TABLE clinic_profiles (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  legal_name TEXT,
  address TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  public_description TEXT,
  booking_enabled INTEGER NOT NULL DEFAULT 0 CHECK (booking_enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE clinic_staff (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  identity_subject TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL CHECK (role IN ('clinic_admin','doctor','receptionist')),
  doctor_id TEXT,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended','revoked')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, identity_subject),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id, id)
);
CREATE INDEX idx_clinic_staff_identity ON clinic_staff(identity_subject, status);

CREATE TABLE doctor_schedule_rules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  starts_local TEXT NOT NULL,
  ends_local TEXT NOT NULL,
  slot_interval_minutes INTEGER NOT NULL CHECK (slot_interval_minutes BETWEEN 5 AND 240),
  effective_from TEXT,
  effective_until TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_local > starts_local),
  CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until >= effective_from),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_doctor_schedule_rules ON doctor_schedule_rules(tenant_id, doctor_id, weekday, active);

CREATE TABLE doctor_schedule_exceptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  service_id TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('leave','blocked','extra_hours')),
  reason TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_doctor_schedule_exceptions ON doctor_schedule_exceptions(tenant_id, doctor_id, starts_at, ends_at);

CREATE TABLE appointment_status_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN ('confirmed','cancelled','completed','no_show')),
  reason TEXT,
  actor_staff_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, actor_staff_id) REFERENCES clinic_staff(tenant_id, id)
);
CREATE INDEX idx_appointment_status_history ON appointment_status_history(tenant_id, appointment_id, created_at);

CREATE TABLE appointment_reschedule_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL,
  previous_slot_id TEXT NOT NULL,
  new_slot_id TEXT NOT NULL,
  reason TEXT,
  actor_staff_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (previous_slot_id != new_slot_id),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, previous_slot_id) REFERENCES appointment_slots(tenant_id, id),
  FOREIGN KEY (tenant_id, new_slot_id) REFERENCES appointment_slots(tenant_id, id),
  FOREIGN KEY (tenant_id, actor_staff_id) REFERENCES clinic_staff(tenant_id, id)
);
CREATE INDEX idx_appointment_reschedule_history ON appointment_reschedule_history(tenant_id, appointment_id, created_at);

CREATE TABLE clinic_patient_record_refs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  record_type TEXT NOT NULL CHECK (record_type IN ('document','lab_report','prescription_reference','other')),
  display_name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  uploaded_by_staff_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, uploaded_by_staff_id) REFERENCES clinic_staff(tenant_id, id)
);
CREATE INDEX idx_patient_record_refs ON clinic_patient_record_refs(tenant_id, patient_id, created_at);

CREATE TABLE appointment_notification_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email','sms','whatsapp')),
  event_type TEXT NOT NULL CHECK (event_type IN ('booking_confirmation','cancellation','reschedule','reminder')),
  recipient_ref TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent','failed','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_appointment_notification_due ON appointment_notification_outbox(status, scheduled_at);

CREATE TABLE clinic_audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_staff_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, actor_staff_id) REFERENCES clinic_staff(tenant_id, id)
);
CREATE INDEX idx_clinic_audit_tenant ON clinic_audit_events(tenant_id, created_at DESC);

CREATE TRIGGER appointments_record_initial_status
AFTER INSERT ON appointments
BEGIN
  INSERT INTO appointment_status_history(id, tenant_id, appointment_id, previous_status, new_status)
  VALUES ('ash_' || lower(hex(randomblob(16))), NEW.tenant_id, NEW.id, NULL, NEW.status);
END;

CREATE TRIGGER appointments_record_status_change
AFTER UPDATE OF status ON appointments
WHEN OLD.status != NEW.status
BEGIN
  INSERT INTO appointment_status_history(id, tenant_id, appointment_id, previous_status, new_status)
  VALUES ('ash_' || lower(hex(randomblob(16))), NEW.tenant_id, NEW.id, OLD.status, NEW.status);
END;
