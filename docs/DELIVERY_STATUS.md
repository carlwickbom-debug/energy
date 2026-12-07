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

- Unit/component tests: Passed — 22+ files, 63 tests (`vitest`)
- Playwright E2E: Passed — 3 workflows across all 10 dashboards, filters, granularity, severity, drill-down, SE1–SE4 spread, and data health
- ESLint: Passed (`eslint`)
- Production build: Passed (`next build`)
- API smoke: Passed — `/api/health` 200, `/api/markets/prices?zone=SE3` 200 live (`postgres`), `/api/energy/history` 200 (`postgres`), `/api/data-health` 200, `/api/energy/entsoe` 503 fail-closed pending active ENTSO-E token
- QA: Explicit mock/live separation verified; no fabricated values replace unavailable provider feeds
- Security: `ENTSOE_SECURITY_TOKEN` kept server-side only (`.env.local`), SSRF allowlist & byte budgets active, Firebase ID token verification active on `/api/user/preferences`
- Live deployment: Cloud SQL PostgreSQL (`europe-west2`) & Firebase Auth provisioned; production Cloud Run rollout awaits active ENTSO-E/TSO credentials

## Current status

All ten dashboards, persistent navigation, Cloud SQL PostgreSQL persistence & history API, Firebase Google Sign-In preference sync, SE1–SE4 spread comparison, date-range/granularity controls, interactive severity/drill-down inspection, and Settings data-health status are complete and verified.

## Live provider progress

- M5-01 Elprisetjustnu SE1–SE4 spot-price provider: Live (`15-min` / `Hourly` toggle, SE1–SE4 spread comparison, interactive interval inspection, persisted to Cloud SQL)
- M7-01 Open-Meteo weather forecast provider: Live (`72h` hourly forecast chart + hydro inflow precipitation indicator, CC BY 4.0 attributed)
- ENTSO-E Transparency Platform adapter (`src/lib/providers/entsoe.ts`, `/api/energy/entsoe`): Implemented for `A75` generation, `A65` load, `A44` prices, and `A11` cross-border flows; fails closed cleanly (`503` + explicit mock UI banner) when upstream returns `401` or times out
- Remaining provider work: Active approved `ENTSOE_SECURITY_TOKEN` and Nord Pool/Svenska kraftnät member credentials for non-mock TSO feeds

## Implementation continuation status

- Energy Overview: Regional filter, incident search, live `SE3` map spot price, canonical KPI formulas, and ENTSO-E live/fail-closed KPI wiring
- Generation & Production: ENTSO-E `A75` live/fail-closed integration + Hourly/Daily/Monthly chart & custom date range
- Consumption & Demand: ENTSO-E `A65` live/fail-closed integration + Hourly/Daily/Monthly chart & custom date range
- Markets & Prices: Live Elprisetjustnu SE1–SE4 derived spot prices with 15-minute / Hourly toggle, SE4−SE1 spread, and interval inspection
- Grid & Interconnectors: Region-reactive NTC KPIs, ENTSO-E `A11` flow wiring, and interactive corridor drill-down
- Hydro & Storage: Country-reactive reservoirs, regional basin breakdown, and live Open-Meteo precipitation inflow indicator
- Weather: Live Open-Meteo 72-hour forecast chart & CC BY 4.0 attribution
- Infrastructure & Assets: Region-reactive fleet KPIs and technology drill-down
- Incidents: Severity filter (`All`, `S1–S4`) and interactive outage drill-down detail
- System Risk: Region-reactive adequacy indicators and risk contributor drill-down
- Route smoke & E2E: All routes verified via Vitest and headless Chromium Playwright E2E tests

## Faroe removal and production foundation

- Denmark map geometry is filtered to mainland/European polygons; Faroe and Greenland-style offshore polygons are excluded.
- The global left navigation remains mounted across overview and dashboard routes.
- Cloud SQL PostgreSQL persistence via Drizzle ORM (`users`, `user_preferences`, `normalized_points`) is provisioned in `europe-west2`, with `MemoryDataPointRepository` fallback when `SQL_*` runtime variables are absent.
- Google Sign-In via Firebase Authentication protects `/api/user/preferences` and persists user preferences across sessions.
- Live providers (`Elprisetjustnu`, `Open-Meteo`, and fail-closed `ENTSO-E`) enforce HTTPS host/path allowlists, combined 8-second deadlines, streaming byte budgets, runtime schema checks, and browser envelope validation.
- Data-health route reports stored provider status and latest retrieval time, surfaced in Settings, and `/api/health` returns minimal `no-store` readiness JSON.

