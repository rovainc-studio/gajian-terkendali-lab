CREATE TABLE IF NOT EXISTS gt2_auth_flows (
  id TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  state TEXT NOT NULL,
  verifier TEXT NOT NULL,
  previous TEXT,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS gt2_auth_flows_expiry ON gt2_auth_flows (expires);
CREATE INDEX IF NOT EXISTS gt2_auth_flows_previous ON gt2_auth_flows (previous, identity);

CREATE TABLE IF NOT EXISTS gt2_auth_sessions (
  id TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  owner TEXT NOT NULL,
  csrf TEXT NOT NULL,
  sealed TEXT NOT NULL,
  expires INTEGER NOT NULL,
  lock TEXT,
  lock_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gt2_auth_sessions_expiry ON gt2_auth_sessions (expires);
