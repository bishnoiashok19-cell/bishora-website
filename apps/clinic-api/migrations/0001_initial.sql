PRAGMA foreign_keys = ON;

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE doctors (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  specialty TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_doctors_tenant_active ON doctors(tenant_id, active);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  UNIQUE (tenant_id, id)
);

CREATE TABLE appointment_slots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','booked','blocked')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id, id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id),
  UNIQUE (tenant_id, doctor_id, starts_at, service_id)
);
CREATE INDEX idx_slots_lookup ON appointment_slots(tenant_id, doctor_id, service_id, status, starts_at);

CREATE TABLE patients (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (tenant_id, id)
);
CREATE INDEX idx_patients_tenant_phone ON patients(tenant_id, phone);

CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  service_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed','no_show')),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','staff','agent')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (tenant_id, slot_id) REFERENCES appointment_slots(tenant_id, id),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors(tenant_id, id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients(tenant_id, id),
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX idx_appointments_tenant_date ON appointments(tenant_id, created_at);

CREATE TRIGGER appointments_validate_open_slot
BEFORE INSERT ON appointments
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM appointment_slots s
    WHERE s.id = NEW.slot_id
      AND s.tenant_id = NEW.tenant_id
      AND s.doctor_id = NEW.doctor_id
      AND s.service_id = NEW.service_id
      AND s.status = 'open'
  ) THEN RAISE(ABORT, 'SLOT_UNAVAILABLE') END;
END;

CREATE TRIGGER appointments_mark_slot_booked
AFTER INSERT ON appointments
BEGIN
  UPDATE appointment_slots SET status = 'booked'
  WHERE id = NEW.slot_id AND tenant_id = NEW.tenant_id;
END;

CREATE TRIGGER appointments_release_slot_on_cancel
AFTER UPDATE OF status ON appointments
WHEN OLD.status = 'confirmed' AND NEW.status = 'cancelled'
BEGIN
  UPDATE appointment_slots SET status = 'open'
  WHERE id = NEW.slot_id AND tenant_id = NEW.tenant_id;
END;
