# Storage Architecture

## Current implementation
- Development and tests use `MemoryDataPointRepository`.
- The repository interface separates normalized data storage from provider and route logic.
- No cloud database credentials are assumed or stored in source.

## Production migration
- `migrations/001_timeseries.sql` creates a TimescaleDB hypertable for normalized points.
- The production adapter should implement `DataPointRepository` and use a server-only PostgreSQL/TimescaleDB connection.
- Add ingestion deduplication on `(timestamp, category, subcategory, source, country, bidding_zone)`.
- Add retention policies and compression after the production write volume is known.
- Store raw provider responses separately if replay or audit retention is required.

## Status
Production Cloud SQL/TimescaleDB provisioning remains blocked on credentials and billing access.
