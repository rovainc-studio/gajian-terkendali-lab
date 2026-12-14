CREATE TABLE IF NOT EXISTS gt2_lynk_product_attestations (
  id TEXT PRIMARY KEY,
  block_id TEXT NOT NULL,
  evidence_hash TEXT NOT NULL,
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  seller_total INTEGER NOT NULL CHECK (seller_total >= 0),
  buyer_total INTEGER NOT NULL CHECK (buyer_total >= seller_total),
  expires INTEGER NOT NULL
) WITHOUT ROWID;
