# Consolidated Project Blueprint

> Status: Approved by the user for autonomous implementation on 2026-12-01.

## 1. Product Vision
Build a professional Nordic and Baltic energy intelligence platform for situational awareness and analytical drill-down across Sweden, Norway, Denmark, Finland, Iceland, Estonia, Latvia and Lithuania. The application is analytical, not an operational control system.

## 2. Approved Clarifications
- Primary delivery target: Google AI Studio-compatible web application, with Cloud Run as the deployable runtime.
- Access: public dashboard preview; private administration and source-health administration.
- Persistence: PostgreSQL/TimescaleDB as the production time-series target; local/in-memory adapters are permitted for development and tests.
- API credentials: ENTSO-E credentials may be available; no secret is assumed to exist in the repository. Restricted providers remain disabled until verified credentials and licensing are configured.
- Initial release priority: Energy Overview dashboard.
- Refresh: balanced defaults of 5–15 minute provider cache, provider-dependent real-time cadence and 30-day operational history initially.
- Storage: Cloud SQL/TimescaleDB tradeoffs and alternative adapters remain documented.
- Design: image assets are visual inspiration only, not exact mockups.

## 3. Scope
Ten dashboards: Energy Overview, Generation & Production, Consumption & Demand, Markets & Prices, Grid & Interconnectors, Hydro & Storage, Weather & Renewable Forecasts, Infrastructure & Assets, Incidents, and System Analysis & Risk.

## 4. Architecture
- Next.js App Router with React and TypeScript
- Server routes/services for provider access and all business logic
- Provider interface, registry and normalized data models
- Adapter-based PostgreSQL/TimescaleDB plus cache abstraction
- Vitest, Testing Library and Playwright
- Docker and Cloud Run deployment configuration
- Secret Manager; no client-visible credentials
- Public read routes; protected administrative routes when auth is configured

## 5. Data Plan
Prioritize verified ENTSO-E, Svenska kraftnät CKAN, Elprisetjustnu, Aktuellaelpriser, Apiverket, Nord Pool, NUCS, TSO, and weather providers. Integration is provider-by-provider; unverified endpoints do not enter the registry.

Live data is used only after documentation/schema verification. Unsupported or unavailable providers fall back to clearly labeled mock, demo or unavailable status. Stale data is never silently substituted.

## 6. Dashboard and Interaction Model
- Sidebar, top filters, widget canvas and responsive detail drawer
- Country, bidding zone, source, date/time and actual/forecast filters
- Cross-filtering, reset, search, drill-down and persistent layouts
- Complete loading, stale, error and empty states
- Source attribution, timestamp and data quality on every widget

## 7. Normalized Domains
Generation, consumption, forecasts, prices, flows, transmission capacity, outages, assets, weather, hydrology, storage, balancing and incidents. Every record includes provenance and applicable time, geography, unit, status and quality metadata.

## 8. KPI and Incident Rules
Use tested formulas with explicit units and denominators. Unsupported calculations return unavailable rather than fabricated estimates. Severity is explainable and configurable (S1–S4), and compound-event findings separate facts, calculations and inference.

## 9. Agent Team and Skills
Use the custom agents and reusable skills under .github/agents and .github/skills. Project Manager owns delivery accountability; QA remains independent of developers.

## 10. Test Strategy
TDD for feature behavior, unit tests for calculations and normalization, integration tests for provider/API routes, component tests for widgets and filters, and Playwright E2E tests for critical workflows. Typecheck, lint and build are release gates.

## 11. Security
Server-only secrets, route validation, rate limits, SSRF safeguards, provider allowlists, trusted schema validation, safe rendering, dependency review and OWASP threat modeling.

## 12. Delivery Milestones
0 Blueprint approval
1 Foundation and agent structure
2 Data platform and provider framework
3 Energy Overview MVP
4 Generation and consumption
5 Markets and prices
6 Grid and interconnectors
7 Hydro, storage and weather
8 Infrastructure and assets
9 Incident intelligence
10 System risk analysis
11 Production readiness and release

## 13. Acceptance Gates
- requirements and acceptance criteria exist
- tests written before implementation and genuinely executed
- unit/integration/component/E2E evidence as applicable
- build, typecheck and lint pass
- independent QA approves actual behavior
- security and UX reviews pass
- source and mock/live attribution is accurate
- docs and deployment artifacts are current
