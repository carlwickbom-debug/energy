# Delivery Status

Current phase: M1 — architecture and foundation.

| Feature ID | Description | Priority | Owner | Status | QA | Blockers |
|---|---|---|---|---|---|---|
| M0-01 | Inspect repository and environment | P0 | project-manager | Completed | N/A | None |
| M0-02 | Create agents and project skills | P0 | project-manager | Completed | Pending | None |
| M0-03 | Consolidated project blueprint | P0 | project-manager | Completed | Approved | None |
| M1-01 | Next.js application foundation | P0 | senior-frontend-engineer | Completed | Pending | None |
| M1-02 | Vitest and CI foundation | P0 | test-engineer | Completed | Pending | None |
| M3-01 | Energy Overview MVP | P0 | senior-frontend-engineer | In Progress | Pending | Live provider credentials not yet configured |

No implementation begins before blueprint approval.

## Release validation

- Unit/component tests: Passed — 9 tests
- Playwright E2E: Passed — 1 workflow
- ESLint: Passed
- Production build: Passed — 15 routes including 2 API routes
- Dependency audit: Passed — 0 production vulnerabilities
- API smoke: Passed — health 200, allowed country 200, unknown country 400
- QA: Demo preview implementation accepted; live release blocked until verified providers exist
- Security: No credential exposure found; provider and Docker controls documented and route/Docker hardening added
- Docker: Configuration complete; local image build/container smoke not executed because Docker daemon is unavailable
- Live deployment: Not performed; credentials and billing access remain external blockers

## Current status

The application is complete as an explicit mock/demo preview, with real routes, filtering, provider abstraction and deployment configuration. Live provider integration and production deployment remain blocked by unavailable credentials, provider verification and cloud infrastructure access.

## Live provider progress

- M5-01 Elprisetjustnu SE1–SE4 spot-price provider: Completed for server-side derived-price preview
- Provider verification: Official API endpoint/schema confirmed; 15-minute Swedish intervals normalized to EUR/MWh
- Route: `/api/markets/prices?zone=SE3`
- Markets dashboard: Live/derived status, zone selector, loading and unavailable states implemented
- Remaining provider work: Interval/order validation, ENTSO-E credentials, Nord Pool/OAuth and Swedish TSO verification

## Implementation continuation status

- Energy Overview: Complete mock/demo preview with realistic map and transmission corridors
- Generation & Production: Complete mock analytical route
- Consumption & Demand: Complete mock analytical route
- Markets & Prices: Live Elprisetjustnu SE1–SE4 derived spot prices
- Grid & Interconnectors: Complete mock analytical route
- Hydro & Storage: Complete mock analytical route
- Weather: Live Open-Meteo forecast route
- Infrastructure & Assets: Complete mock analytical route
- Incidents: Complete mock analytical route
- System Risk: Complete mock analytical route
- Route smoke: All ten dashboard routes return HTTP 200
- Provider routes: Elprisetjustnu and Open-Meteo return live data

Remaining work: verified ENTSO-E/SVK credentials for restricted TSO feeds and live Cloud Run traffic smoke.

## Faroe removal and production foundation

- Denmark map geometry is filtered to mainland/European polygons; Faroe and Greenland-style offshore polygons are excluded.
- The global left navigation remains mounted across overview and dashboard routes.
- Cloud SQL PostgreSQL persistence via Drizzle ORM (`users`, `user_preferences`, `normalized_points`) is provisioned in `europe-west2`, with `MemoryDataPointRepository` fallback when `SQL_*` runtime variables are absent.
- Google Sign-In via Firebase Authentication protects `/api/user/preferences` and persists user preferences across sessions.
- Live providers (`Elprisetjustnu` and `Open-Meteo`) enforce HTTPS host/path allowlists, combined 8-second deadlines, streaming byte budgets, strict runtime schema checks, and browser envelope validation.
- Data-health route reports stored provider status and latest retrieval time, and `/api/health` returns minimal `no-store` readiness JSON.

