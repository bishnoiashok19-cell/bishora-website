-- Preserve a minimal reference to the customer's opt-in evidence without storing message content.
ALTER TABLE clinic_channel_consents ADD COLUMN evidence_ref TEXT;
