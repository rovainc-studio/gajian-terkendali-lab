CREATE TABLE IF NOT EXISTS gt2_complimentary_grants (
  id TEXT PRIMARY KEY,
  identity TEXT,
  owner TEXT,
  approval TEXT,
  issued INTEGER,
  expires INTEGER,
  revoked_at INTEGER,
  CHECK (identity IS NOT NULL OR revoked_at IS NOT NULL),
  CHECK (identity IS NULL OR (owner IS NOT NULL AND approval IS NOT NULL AND
    issued IS NOT NULL AND expires IS NOT NULL AND expires > issued))
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS gt2_complimentary_active
  ON gt2_complimentary_grants (identity, owner, expires) WHERE revoked_at IS NULL;
