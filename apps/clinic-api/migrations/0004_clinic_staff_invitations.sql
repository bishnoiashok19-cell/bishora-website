CREATE TABLE clinic_staff_invitations (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 role TEXT NOT NULL CHECK (role IN ('doctor','receptionist')),
 doctor_id TEXT,
 token_hash TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL,
 accepted_at TEXT,
 revoked_at TEXT,
 invited_by_staff_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY (tenant_id,doctor_id) REFERENCES doctors(tenant_id,id),
 FOREIGN KEY (tenant_id,invited_by_staff_id) REFERENCES clinic_staff(tenant_id,id)
);
CREATE INDEX idx_clinic_staff_invites_email ON clinic_staff_invitations(email,expires_at);
