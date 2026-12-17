-- A single private table slot per deployment. No account data or trip log.
CREATE TABLE private_drive (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  room TEXT NOT NULL,
  host_key TEXT NOT NULL,
  guest_key TEXT,
  pin TEXT,
  setup TEXT NOT NULL,
  opened INTEGER NOT NULL,
  start_at INTEGER NOT NULL DEFAULT 0,
  host_seen INTEGER NOT NULL,
  guest_seen INTEGER NOT NULL DEFAULT 0,
  host_frame TEXT,
  guest_frame TEXT,
  offer TEXT,
  answer TEXT
);

