---
name: data-quality
description: 'Validate timestamps, units, geography, duplicates, stale data, missing values, outliers, intervals, source conflicts, and provenance.'
---
# Data Quality

For each normalized record, validate:
- timestamp and timezone
- units and dimensional consistency
- country, bidding zone and asset identifiers
- missing, duplicate and stale records
- interval consistency and DST handling
- source conflicts and provenance
- quality and confidence status

A stale or estimated value must remain visibly labeled. Missing required data must prevent unsupported KPI calculations.
