-- D1 table for push price alerts. Safe to run again.
CREATE TABLE IF NOT EXISTS subs (
  id TEXT PRIMARY KEY,            -- random
  token_hash TEXT NOT NULL,       -- SHA-256 of the secret only the device has
  endpoint TEXT NOT NULL UNIQUE,  -- the browser's push address
  p256dh TEXT NOT NULL,           -- its encryption keys
  auth TEXT NOT NULL,
  prefs TEXT NOT NULL,            -- JSON: alerts, place (province/city code), origin, lang
  notified TEXT NOT NULL          -- JSON: alerts already told about
) WITHOUT ROWID;
