-- Nook Notch Web — PostgreSQL 16 Schema (idempotent)

CREATE TABLE IF NOT EXISTS wishlist_items (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('notch-ui', 'clipboard', 'capture', 'focus-media', 'tasks')),
  status TEXT NOT NULL DEFAULT 'exploring' CHECK (status IN ('planned', 'in-progress', 'exploring', 'shipped')),
  author_name TEXT NOT NULL DEFAULT 'Community',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wishlist_votes (
  item_id INTEGER NOT NULL REFERENCES wishlist_items(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, voter_hash)
);

CREATE TABLE IF NOT EXISTS waitlist_subscribers (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feedback_entries (
  id SERIAL PRIMARY KEY,
  name TEXT,
  email TEXT,
  topic TEXT NOT NULL CHECK (topic IN ('general', 'bug', 'praise', 'enterprise')),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id BIGSERIAL PRIMARY KEY,
  event_name TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '/',
  referrer_host TEXT,
  device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('desktop', 'tablet', 'mobile')),
  os_name TEXT NOT NULL DEFAULT 'Other',
  browser_name TEXT NOT NULL DEFAULT 'Other',
  country_code TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wishlist_votes_item_id
  ON wishlist_votes (item_id);

CREATE INDEX IF NOT EXISTS idx_wishlist_items_created_at
  ON wishlist_items (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wishlist_items_category
  ON wishlist_items (category);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON analytics_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created
  ON analytics_events (event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor_created
  ON analytics_events (visitor_hash, created_at DESC);
