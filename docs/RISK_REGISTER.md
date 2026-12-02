# Risk Register

| ID | Risk | Impact | Mitigation | Status |
|---|---|---|---|---|
| R-001 | External API credentials, limits or licensing are unavailable | Live coverage may be partial | Verify providers, provide mock/demo adapters, document exact blockers | Open |
| R-002 | Provider schemas and historical coverage differ | Normalization complexity | Provider contracts, fixtures and source verification | Open |
| R-003 | Time-series hosting cost grows | Operational cost | Cache, retention policies, sampling and Cloud cost review | Open |
| R-004 | Stale or estimated data appears authoritative | Incorrect decisions | Mandatory provenance, freshness and confidence indicators | Open |
| R-005 | Google AI Studio publishing limitations differ from Cloud Run | Deployment incompatibility | Validate Next.js build and container; document required settings | Open |
