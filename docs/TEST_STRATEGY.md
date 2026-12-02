# Test Strategy

## Unit/component
Vitest and Testing Library cover KPI calculations, provider normalization, country allowlisting, dashboard rendering and filter behavior.

## Integration
Server route tests must cover health and overview success, invalid country, provider failure and unavailable-provider behavior.

## End-to-end
Playwright covers the Energy Overview workflow, country reset and dashboard navigation.

## Release gates
- `npm test`
- `npm run lint`
- `npm run build`
- `npx playwright test`
- Docker build and health smoke test when Docker is available
- dependency audit
- independent QA and security reviews
