INSERT OR IGNORE INTO tenants (id, slug, name, timezone)
VALUES ('tenant_demo_1', 'demo-clinic', 'Bishora Demo Clinic', 'Asia/Kolkata');

INSERT OR IGNORE INTO doctors (id, tenant_id, name, specialty)
VALUES ('doctor_demo_1', 'tenant_demo_1', 'Dr. Asha Sharma', 'General Physician');

INSERT OR IGNORE INTO services (id, tenant_id, name, duration_minutes, fee_minor, currency)
VALUES ('service_demo_1', 'tenant_demo_1', 'General Consultation', 20, 50000, 'INR');

INSERT OR IGNORE INTO appointment_slots (id, tenant_id, doctor_id, service_id, starts_at, ends_at)
VALUES
('slot_demo_1', 'tenant_demo_1', 'doctor_demo_1', 'service_demo_1', '2027-01-04T04:30:00.000Z', '2027-01-04T04:50:00.000Z'),
('slot_demo_2', 'tenant_demo_1', 'doctor_demo_1', 'service_demo_1', '2027-01-04T05:00:00.000Z', '2027-01-04T05:20:00.000Z'),
('slot_demo_3', 'tenant_demo_1', 'doctor_demo_1', 'service_demo_1', '2027-01-04T05:30:00.000Z', '2027-01-04T05:50:00.000Z');
