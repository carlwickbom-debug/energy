# Data Model

## NormalizedPoint
A normalized point contains timestamp, country, optional bidding zone, category, subcategory, value, unit, data status, source, retrieval timestamp, quality and optional source URL.

## Units
- Power: MW
- Energy: MWh
- Market price: EUR/MWh unless a provider documents another currency

## Status
- live: verified provider response
- mock: explicit demonstration data
- estimated: calculated or interpolated value
- stale: provider data past freshness threshold
- unavailable: no valid data

## Provenance
Raw provider data must remain separate from normalized and calculated records. Raw storage should preserve source metadata and retrieval timestamp.
