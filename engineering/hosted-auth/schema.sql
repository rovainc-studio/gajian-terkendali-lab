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

-- Applied to the dedicated customer database alongside the shared session tables.
CREATE TABLE IF NOT EXISTS gt2_orders (
  id TEXT PRIMARY KEY,
  identity TEXT,
  status TEXT NOT NULL CHECK (status IN ('paid', 'refunded', 'revoked')),
  CHECK (status <> 'paid' OR identity IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gt2_orders_paid ON gt2_orders (identity) WHERE status = 'paid';

CREATE TABLE IF NOT EXISTS gt2_lynk_payments (
  id TEXT PRIMARY KEY
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS gt2_workbook_attempts (
  identity TEXT NOT NULL,
  purpose TEXT NOT NULL,
  PRIMARY KEY (identity, purpose)
) WITHOUT ROWID;
