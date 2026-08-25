ALTER TABLE operations ADD COLUMN owner_token TEXT;
ALTER TABLE operations ADD COLUMN lease_expires_at INTEGER NOT NULL DEFAULT 0;
