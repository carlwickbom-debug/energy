CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE IF NOT EXISTS normalized_points (
  id BIGSERIAL,
  timestamp TIMESTAMPTZ NOT NULL,
  time_end TIMESTAMPTZ,
  country TEXT NOT NULL,
  bidding_zone TEXT,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT,
  retrieved_at TIMESTAMPTZ NOT NULL,
  quality TEXT NOT NULL,
  bidding_zone_key TEXT NOT NULL DEFAULT '',
  UNIQUE (timestamp, category, subcategory, source, country, bidding_zone_key)
);

SELECT create_hypertable('normalized_points', 'timestamp', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS normalized_points_lookup_idx ON normalized_points (category, country, timestamp DESC);
CREATE INDEX IF NOT EXISTS normalized_points_source_idx ON normalized_points (source, retrieved_at DESC);
