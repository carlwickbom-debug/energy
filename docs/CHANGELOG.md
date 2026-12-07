# Changelog

## 2026-12-07
- Fixed locale-dependent MW formatting across grid, demand, generation, incident, and infrastructure KPI values by using explicit en-US integer grouping.
- Restored the package lock and installed the declared Firebase, Drizzle, dotenv, and supporting full-stack dependencies.
- Revalidated all 22 Vitest suites and 60 tests, ESLint, and the Next.js production build.

## 2026-12-02
- Provisioned Cloud SQL for PostgreSQL (`europe-west2`) with Drizzle ORM schema (`users`, `user_preferences`, `normalized_points`) and lazy connection pooling.
- Integrated Google Sign-In via Firebase Authentication and `/api/user/preferences` with Bearer ID token verification.
- Hardened `ElprisetjustnuProvider` and `OpenMeteoProvider` with strict HTTPS allowlists, combined 8-second deadlines, streaming byte budgets, runtime schema checks, and browser envelope validation.
- Completed sidebar navigation links across all ten dashboards, added Settings data-health status inspection (`/api/data-health`), domain-specific KPIs, region reactivity, severity filters, and drill-down panels on Grid/Assets/Incidents/Risk views, plus basin breakdown and precipitation context on Hydro & Storage.
- Added shared date-range picker and Hourly/Daily/Monthly granularity controls (`AnalyticalFilterBar`) across analytical views, plus 15-minute/Hourly toggle on Markets & Prices and 72-hour SVG trend on Weather.
- Added `/api/energy/history` endpoint exposing persisted normalized time-series points from Cloud SQL, and unified `EnergyOverview` and `GenerationProduction` onto shared KPI formulas in `src/lib/energy-kpis.ts`.
- Upgraded Markets & Prices with live SE1–SE4 bidding-zone comparison cards, North–South spread (`SE4 − SE1`), and interactive interval bar inspection.
- Implemented server-side `EntsoeProvider` and `/api/energy/entsoe` proxy (`A75` generation, `A65` load, `A44` prices, `A11` cross-border flows) with Cloud SQL persistence and fail-closed mock fallback when upstream rejects or times out.

## 2026-12-01
- Added Next.js foundation and professional dark Energy Overview dashboard.
- Added country and time-range controls, reset behavior and mock/demo attribution.
- Added KPI and provider framework foundations.
- Added health and normalized overview API routes.
- Added unit, component and Playwright test infrastructure.
- Added Docker and Google AI Studio/Cloud Run deployment documentation.
- Added remaining dashboard route placeholders with explicit mock status.
- Removed Faroe and Iceland from the mainland energy-map scope.
- Added mainland-only Denmark polygon filtering.
- Added persistent global sidebar navigation.
- Added normalized data repository abstraction, TimescaleDB migration and data-health endpoint.
