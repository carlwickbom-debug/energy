# Nordic & Baltic Energy Intelligence

## Delivery Rules
- Follow the project blueprint and TDD workflow.
- Keep external energy providers server-side behind provider abstractions.
- Never expose credentials or raw secrets.
- Clearly label live, mock, estimated, stale and low-confidence data.
- Use MW for power and MWh for energy; document formula units and intervals.
- Complete implementation, tests, independent QA, documentation and integration before marking a feature done.
- Ask the user only for unavailable credentials, consequential decisions or irreversible external actions.

## Technology
- Next.js, React, TypeScript, Tailwind CSS
- shadcn/ui, Apache ECharts, MapLibre GL
- Vitest, Testing Library, Playwright
- Next.js server routes for the modular backend
- PostgreSQL/TimescaleDB for production time-series storage
- Google AI Studio publishing compatibility and Cloud Run deployment
