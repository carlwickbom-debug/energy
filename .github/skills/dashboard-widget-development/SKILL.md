---
name: dashboard-widget-development
description: 'Build reusable analytical dashboard widgets with consistent configuration, cross-filtering, drill-down, source data, and complete states.'
---
# Dashboard Widget Development

Each widget must include:
- typed configuration and normalized data contract
- loading, error, stale and empty states
- source, timestamp and data-quality attribution
- cross-filter and drill-down behavior
- accessible controls and legends
- component tests and edge cases

No widget may create provider-specific frontend integrations or decorative interactions.
