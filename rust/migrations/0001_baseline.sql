-- PinjamPakai — skema PostgreSQL (kompatibel Supabase / Neon / PGlite)
-- Semua timestamp disimpan sebagai TEXT ISO-8601 dan tanggal sebagai DATE text
-- agar bebas masalah timezone antara server dan klien.

CREATE TABLE IF NOT EXISTS blocks (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  rt          TEXT,
  rw          TEXT,
  community   TEXT,
  description TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS block_edges (
  id         TEXT PRIMARY KEY,
  from_block TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  to_block   TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  meters     INTEGER NOT NULL CHECK (meters > 0)
);
CREATE INDEX IF NOT EXISTS idx_block_edges_from ON block_edges(from_block);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'warga' CHECK (role IN ('warga', 'admin')),
  block_id      TEXT REFERENCES blocks(id),
  phone         TEXT,
  bio           TEXT DEFAULT '',
  avatar_url    TEXT,
  rating        DOUBLE PRECISION NOT NULL DEFAULT 5,
  review_count  INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_block ON users(block_id);

CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL UNIQUE,
  parent_id  TEXT REFERENCES categories(id) ON DELETE SET NULL,
  icon       TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id);

CREATE TABLE IF NOT EXISTS items (
  id                TEXT PRIMARY KEY,
  owner_id          TEXT NOT NULL REFERENCES users(id),
  category_id       TEXT NOT NULL REFERENCES categories(id),
  name              TEXT NOT NULL,
  description       TEXT NOT NULL DEFAULT '',
  condition         TEXT NOT NULL CHECK (condition IN ('Baru', 'Sangat Baik', 'Baik', 'Perlu Perhatian')),
  block_id          TEXT NOT NULL REFERENCES blocks(id),
  pickup_address    TEXT,
  maps_url          TEXT,
  whatsapp_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
  availability      TEXT NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'borrowed', 'inactive')),
  max_days          INTEGER NOT NULL DEFAULT 7 CHECK (max_days BETWEEN 1 AND 30),
  rules             TEXT DEFAULT '',
  deposit           INTEGER NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  fee               INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0),
  photos            JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_verified       BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_status TEXT NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'pending', 'blocked', 'deleted')),
  borrow_count      INTEGER NOT NULL DEFAULT 0,
  view_count        INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL
);
ALTER TABLE items ADD COLUMN IF NOT EXISTS pickup_address TEXT;
ALTER TABLE items ADD COLUMN IF NOT EXISTS maps_url TEXT;
ALTER TABLE items ADD COLUMN IF NOT EXISTS whatsapp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);
CREATE INDEX IF NOT EXISTS idx_items_owner ON items(owner_id);
CREATE INDEX IF NOT EXISTS idx_items_block ON items(block_id);
CREATE INDEX IF NOT EXISTS idx_items_status ON items(availability, moderation_status);

CREATE TABLE IF NOT EXISTS borrow_requests (
  id               TEXT PRIMARY KEY,
  item_id          TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  borrower_id      TEXT NOT NULL REFERENCES users(id),
  owner_id         TEXT NOT NULL REFERENCES users(id),
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'queued', 'ready', 'approved', 'rejected', 'cancelled', 'completed')),
  note             TEXT DEFAULT '',
  rejection_reason TEXT DEFAULT '',
  requested_at     TEXT NOT NULL,
  decided_at       TEXT,
  ready_at         TEXT,
  handover_status  TEXT NOT NULL DEFAULT 'pending'
                   CHECK (handover_status IN ('pending', 'awaiting_payment', 'ready_for_pickup')),
  handover_ready_at TEXT,
  loan_id          TEXT
);
ALTER TABLE borrow_requests ADD COLUMN IF NOT EXISTS handover_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (handover_status IN ('pending', 'awaiting_payment', 'ready_for_pickup'));
ALTER TABLE borrow_requests ADD COLUMN IF NOT EXISTS handover_ready_at TEXT;
CREATE INDEX IF NOT EXISTS idx_requests_item ON borrow_requests(item_id, status);
CREATE INDEX IF NOT EXISTS idx_requests_borrower ON borrow_requests(borrower_id);
CREATE INDEX IF NOT EXISTS idx_requests_owner ON borrow_requests(owner_id);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id                        TEXT PRIMARY KEY,
  request_id                TEXT NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  order_id                  TEXT NOT NULL UNIQUE,
  provider                  TEXT NOT NULL DEFAULT 'midtrans',
  amount                    INTEGER NOT NULL CHECK (amount > 0),
  currency                  TEXT NOT NULL DEFAULT 'IDR',
  status                    TEXT NOT NULL DEFAULT 'created'
                            CHECK (status IN ('created','pending','settlement','capture','challenge','deny','cancel','expire','failure','refund','partial_refund','chargeback')),
  snap_token                TEXT,
  redirect_url              TEXT,
  provider_transaction_id   TEXT,
  payment_type              TEXT,
  provider_status_code      TEXT,
  created_at                TEXT NOT NULL,
  updated_at                TEXT NOT NULL,
  paid_at                   TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_request_created
  ON payment_transactions(request_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_one_open_per_request
  ON payment_transactions(request_id) WHERE status IN ('created','pending');

CREATE TABLE IF NOT EXISTS queue_entries (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id),
  position   INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'waiting'
             CHECK (status IN ('waiting', 'next', 'ready', 'cancelled', 'converted')),
  joined_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_item ON queue_entries(item_id, status, position);

CREATE TABLE IF NOT EXISTS loans (
  id          TEXT PRIMARY KEY,
  item_id     TEXT NOT NULL REFERENCES items(id),
  owner_id    TEXT NOT NULL REFERENCES users(id),
  borrower_id TEXT NOT NULL REFERENCES users(id),
  request_id  TEXT,
  start_date  TEXT NOT NULL,
  end_date    TEXT NOT NULL,
  returned_at TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'returned', 'late')),
  late_days   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
-- Satu barang hanya boleh punya satu pinjaman aktif (proteksi double booking).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_loan_per_item
  ON loans(item_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_loans_borrower ON loans(borrower_id);
CREATE INDEX IF NOT EXISTS idx_loans_owner ON loans(owner_id);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL DEFAULT 'info',
  title      TEXT NOT NULL,
  body       TEXT DEFAULT '',
  link       TEXT,
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);

-- Pulihkan tujuan notifikasi lama ke panel dashboard yang benar.
UPDATE notifications SET link = REPLACE(link, 'panel=incoming', 'panel=masuk')
WHERE link LIKE '%panel=incoming%';
UPDATE notifications SET link = REPLACE(link, 'panel=owner', 'panel=pinjaman')
WHERE link LIKE '%panel=owner%';

CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  description TEXT NOT NULL,
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS actions (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT NOT NULL,
  type        TEXT NOT NULL,
  description TEXT NOT NULL,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  undoable    BOOLEAN NOT NULL DEFAULT TRUE,
  undone      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_actions_created ON actions(created_at);

CREATE TABLE IF NOT EXISTS contact_requests (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  from_user  TEXT NOT NULL REFERENCES users(id),
  to_user    TEXT NOT NULL REFERENCES users(id),
  message    TEXT DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id         TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  sender_id  TEXT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_request ON inbox_messages(request_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inbox_messages_unread ON inbox_messages(request_id, sender_id, read_at);

CREATE TABLE IF NOT EXISTS reports (
  id          TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'user')),
  target_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  details     TEXT DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at  TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Token reset kata sandi. Hanya hash token yang disimpan.
CREATE TABLE IF NOT EXISTS password_resets (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- Isi status serah-terima untuk pesanan yang sudah disetujui sebelum kolom ini ada.
UPDATE borrow_requests AS r
SET handover_status = CASE
      WHEN COALESCE(i.fee, 0) = 0 OR EXISTS (
        SELECT 1 FROM payment_transactions p
        WHERE p.request_id = r.id AND p.status IN ('settlement', 'capture')
      ) THEN 'ready_for_pickup'
      ELSE 'awaiting_payment'
    END,
    handover_ready_at = CASE
      WHEN COALESCE(i.fee, 0) = 0 OR EXISTS (
        SELECT 1 FROM payment_transactions p
        WHERE p.request_id = r.id AND p.status IN ('settlement', 'capture')
      ) THEN COALESCE(r.decided_at, r.requested_at)
      ELSE NULL
    END
FROM items i
WHERE r.item_id = i.id AND r.status = 'approved' AND r.handover_status = 'pending';
