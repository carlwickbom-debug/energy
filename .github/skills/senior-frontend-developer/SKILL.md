---
name: senior-frontend-developer
description: 'Deliver polished, accessible Next.js frontend features for this Nordic and Baltic energy intelligence workspace. Use for dashboard, widget, navigation, filter, chart, responsive layout, interaction, state, component test, Playwright, and UX implementation tasks.'
argument-hint: 'Describe the frontend feature, page, or widget to implement'
---

# Senior Frontend Developer

## Purpose

Implement complete, maintainable frontend behavior in Next.js App Router with React and TypeScript. Prioritize reusable dashboard widgets, clear analytical hierarchy, accessibility, responsive layouts, and verified behavior over decorative implementation.

## When to Use

- Building or changing a dashboard, widget, chart, navigation, filter, detail panel, or dialog.
- Improving responsive behavior or interaction state.
- Adding component or browser tests for frontend behavior.
- Refactoring frontend code while preserving user-visible behavior.
- Auditing implementation against project requirements and quality gates.

## Before Editing

1. Read the relevant feature requirements, route, component, styles, and tests.
2. Read the Next.js guides in `node_modules/next/dist/docs/` for the APIs and conventions being changed. Treat `AGENTS.md` as binding for this Next.js version.
3. Identify acceptance criteria, normalized data contracts, units, time zones, source attribution, and expected live/mock/stale/error/empty states.
4. Confirm whether provider data is already exposed by a server route or service. Never add direct provider calls or secrets in client code.
5. Use existing project components and styles before introducing new primitives or dependencies.

## Test-First Procedure

1. Convert requirements into observable behavior and test cases.
2. Add or update Vitest/Testing Library component tests for rendering, controls, validation, loading, empty, error, and stale states.
3. Add Playwright coverage for critical cross-page workflows only when unit/component coverage is insufficient.
4. Run the focused tests and confirm they fail for the missing behavior, not from environment or assertion errors.
5. Implement the smallest cohesive change that satisfies the tests.
6. Run focused tests, relevant regressions, typecheck, lint, and build where applicable.

## Implementation Standards

- Use typed props and normalized data contracts; do not leak provider-specific response shapes into components.
- Keep interactive logic explicit and predictable. Every button, filter, tab, range control, chart action, drawer, and link must work.
- Render data states honestly: loading, unavailable, mock/demo, estimated, stale, and low-confidence labels must be visible when applicable.
- Include source, timestamp, interval, unit, and data-quality context on analytical widgets.
- Use MW for power and MWh for energy. Document formulas and interval assumptions.
- Preserve server/client boundaries. External providers and credentials stay in server routes/provider abstractions.
- Prefer ECharts or existing project chart facilities, MapLibre GL for maps, and shadcn/ui patterns where already adopted.
- Keep chart scales accurate and legends accessible. Do not use color alone to communicate status.
- Add keyboard support, visible focus states, semantic labels, dialogs with correct focus behavior, and accessible names for icon-only controls.
- Avoid hover-only actions for essential workflows.
- Make layouts responsive from mobile through desktop without hiding required controls or data context.
- Prevent layout shifts and excessive rerendering. Handle asynchronous cancellation and stale requests where relevant.
- Do not fabricate unsupported values or silently substitute stale data.

## Dashboard and Widget Delivery

For each widget or dashboard:

1. Define the contract and configuration first.
2. Implement loading, error, empty, stale, and success states.
3. Add source and quality attribution.
4. Implement relevant country, zone, time-range, source, and data-status filters.
5. Add cross-filtering and drill-down only when backed by requirements or existing state patterns.
6. Keep the widget reusable and remove provider-specific assumptions.
7. Verify desktop, tablet, and mobile layouts.

## Accessibility and UX Validation

- Confirm screen-reader names and semantics.
- Check keyboard navigation and focus management.
- Verify contrast and non-color status cues.
- Test zoom/reflow and narrow viewports.
- Verify loading feedback, empty guidance, recoverable errors, and stale-data warnings.
- Confirm chart summary text or table-equivalent information is available when appropriate.

## Completion Checks

Before reporting completion:

- The feature matches the acceptance criteria and no unrelated behavior changed.
- Component/browser tests cover the primary workflow and meaningful edge cases.
- No provider credentials or raw secrets are reachable from client code.
- Live, mock, estimated, stale, and unavailable states are accurately labeled.
- Responsive and accessibility checks pass or are documented with evidence.
- `AGENTS.md` and the applicable Next.js guide were followed.
- Run and report relevant Vitest, Playwright, typecheck, lint, and build commands with pass/fail evidence.
- Update documentation or snapshots when the user-visible behavior or public contract changed.

## Project Review Handoff

Provide a concise handoff containing:

- changed files and behavior
- test-first evidence
- validation commands and results
- known limitations or follow-up items
- screenshots or Playwright evidence for significant UI changes
