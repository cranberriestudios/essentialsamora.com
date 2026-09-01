CREATE TABLE booking_rate_limits (
  identity_hash TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (identity_hash, bucket)
);

CREATE INDEX booking_rate_limits_updated_at ON booking_rate_limits (updated_at);
