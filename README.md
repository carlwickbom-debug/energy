# Nordic & Baltic Energy Intelligence

Professional situational-awareness dashboard for Nordic and Baltic electricity systems.

## Status

This repository contains a mock/demo preview. Live providers are not enabled until endpoints, schemas, licensing and credentials are verified.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## API

- `GET /api/health`
- `GET /api/energy/overview?country=Sweden`

## Quality gates

```bash
npm test
npm run lint
npm run build
npx playwright test
```

## Technology

Next.js App Router, React, TypeScript, Tailwind CSS, Lucide, Vitest, Testing Library and Playwright.

## Documentation

See `docs/PROJECT_BLUEPRINT.md`, `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/API_SOURCE_REGISTRY.md`, `docs/KPI_DEFINITIONS.md`, `docs/TEST_STRATEGY.md`, `docs/SECURITY.md`, `docs/DEPLOYMENT.md` and `docs/CHANGELOG.md`.

## Deployment

Follow `docs/DEPLOYMENT.md` for Docker, Google AI Studio publishing and Google Cloud Run configuration.
