CREATE TABLE operations (
  operation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('booking', 'checkout')),
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed')),
  result TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (operation_id, kind)
);

CREATE INDEX operations_updated_at ON operations (updated_at);
