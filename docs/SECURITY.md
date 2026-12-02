# Security Review

Review date: 2026-12-01

## Release decision

**NO-GO for release with live/external providers.** The current mock-only preview has no confirmed secret exposure or dependency vulnerabilities, but it is missing controls required before credentials or network provider integrations are enabled.

The public mock preview may be deployed only after the blocking Docker build-context and container controls are remediated. Provider integrations remain blocked until the provider findings are closed.

## Scope

- Next.js App Router API routes
- `.env.example` and environment-variable usage
- Provider registry and mock provider framework
- Docker build/runtime configuration
- First-party source for secrets, unsafe rendering, outbound requests, and route inputs
- Production dependency audit

## Confirmed positive controls

- No `.env` file or populated secret was found in the repository.
- `.env.example` contains only empty credential placeholders and public configuration.
- Server credential names are not referenced by browser/client code. The only `NEXT_PUBLIC_` variable is `NEXT_PUBLIC_APP_NAME`.
- No first-party `process.env`, `fetch`, `axios`, `dangerouslySetInnerHTML`, shell execution, dynamic script, or browser credential usage was found.
- The Docker runtime sets only `NODE_ENV` and `PORT`; no credential is hard-coded.
- `npm audit --omit=dev --json` and `npm audit --json` reported zero known vulnerabilities.
- `npm run build` completed successfully.

## Threat model

### Assets

- Provider credentials and database/cache credentials
- Provider availability and quotas
- Time-series and operational data integrity
- Public availability of dashboard/API routes
- Container supply chain and build context

### Trust boundaries

- Untrusted browser/API query parameters enter server routes.
- External provider responses will enter server-side normalization and browser rendering.
- Docker build context may contain developer/local secrets and source-control metadata.
- Cloud Run or container infrastructure supplies secrets at runtime.

### Planned controls

- Credentials are server-only and Secret Manager-backed.
- Live providers remain disabled until credentials and licensing are verified.
- Provider URLs and schemas are allowlisted and validated.
- External responses have timeouts and size limits.
- Public routes have validated inputs, caching, rate limits, and bounded errors.
- Administrative routes require authentication and authorization.

## Findings

### SEC-2026-001 — Medium: Untrusted country input is accepted without an allowlist

**Evidence:** `src/app/api/energy/overview/route.ts` passes the raw `country` query parameter directly to `provider.getOverview(country)`. An injected string was returned verbatim in JSON. `src/lib/providers/mock-provider.ts` also accepts arbitrary strings and has no country validation.

**Impact:** The route may become vulnerable to provider request manipulation, downstream URL/query construction abuse, invalid cache dimensions, log interpretation issues, or provider-specific injection as live adapters are added.

**Remediation:** Maintain an explicit allowlist of Nordic/Baltic region values and bidding-zone values; reject unknown values with `400` and a generic error. Normalize at the route boundary, never use raw input in provider URLs or headers, and add tests for encoding, overlong values, unknown countries, and provider-boundary validation.

### SEC-2026-002 — Medium: Provider framework lacks timeout, size, response, and error controls

**Evidence:** `EnergyProvider.getOverview()` has no timeout or cancellation contract. The registry invokes the provider directly and the route has no catch around provider execution or response-schema validation. No SSRF/domain allowlist or provider-response parser exists in `src/lib/providers/`.

**Impact:** If credentials and live providers are enabled, a stalled or malformed provider may exhaust route workers, expose provider details, return untrusted types, or permit outbound SSRF through misconfigured base URLs.

**Remediation:** Add per-provider base-URL allowlists, HTTPS-only policy, DNS/IP checks appropriate to the provider, request timeouts, response-byte limits, strict schema validation (for example Zod), bounded retry policy, cancellation, and generic 502/503 errors. Do not log credentials or raw provider bodies. Add fault-injection tests for timeout, invalid JSON/schema, oversized body, redirects, and unexpected HTTP status.

### SEC-2026-003 — Medium: Docker build context and container execution need hardening

**Evidence:** The `Dockerfile` uses `COPY . .` in the builder without a `.dockerignore`. `.gitignore` excludes `.env*`, but Docker context exclusion is independent. The runner has no `USER` instruction and will execute as root.

**Impact:** Local `.env`, credentials, git metadata, build output, or other sensitive files may enter the build context or builder filesystem. A root container increases the impact of an application or dependency compromise.

**Remediation:** Add `.dockerignore` excluding `.env*`, `.git`, `.next`, `node_modules`, test output, coverage, secrets, and local tooling. Minimize copied source and stop copying `node_modules` as a second build artifact where not required. Run as a dedicated unprivileged UID/GID and verify write permissions. Use BuildKit secret mounts or runtime Secret Manager injection for credentials; never pass secrets as Docker `ENV`, `ARG`, or image labels.

### SEC-2026-004 — Medium: Public data routes have no abuse controls or explicit caching policy

**Evidence:** `/api/health` and `/api/energy/overview` are unauthenticated. The overview route performs provider work with no rate limit or cache. Health reveals provider IDs and enabled/disabled state. The public dashboard routes are intentionally public, but no Cloud Run or application rate limiting is present in this repository.

**Impact:** Repeated requests can create CPU/provider quota exhaustion or cost amplification. Registry details provide reconnaissance when live provider IDs are added.

**Remediation:** Define route cache semantics and a short provider-cache TTL; add rate limiting or Cloud Armor/Cloud Run ingress controls; bound concurrent provider calls; and expose minimal health readiness data. Ensure health does not leak internal URLs, credentials, database state, or provider implementation details. Protect any future administrative provider-health routes with authentication and authorization.

### SEC-2026-005 — Low: Browser/runtime source labeling depends on route conventions

**Evidence:** The overview route explicitly says `dataStatus: "mock"` and normalized points set `status: "mock"`. UI mock labels are present. No centralized response validation or label-propagation guard currently exists.

**Impact:** A future provider could accidentally be presented as live or could omit provenance; this is a trust-integrity issue, but not a credential disclosure finding.

**Remediation:** Centralize normalized response validation and require source, status, retrieved-at, quality, unit, and interval fields. Prevent a live/mock label from being overridden by provider input. Add route and UI tests that prevent mock/estimated/stale data being rendered as live.

## Runtime verification

- Production build: passed.
- Production dependency audit: zero vulnerabilities.
- Hostile `country` input: returned safely as JSON text, with no HTML execution observed in the response. This does not satisfy input allowlisting and must not be treated as provider-safe validation.
- No browser secret variable or first-party outbound provider request was found in source at review time.

## Remediation backlog

Before enabling live providers:

1. Close SEC-2026-001 and SEC-2026-002.
2. Close SEC-2026-003.
3. Close SEC-2026-004.
4. Add provider and route security tests.
5. Re-run secret scanning against git history and build context, dependency audit, build, lint, and tests.

## Residual acceptance criteria

No live provider credential may be deployed until provider URL/schema allowlists, timeout, byte limits, validation, generic errors, and secret injection are verified. Explicit written risk acceptance is required for any finding left unresolved at release.

## Elprisetjustnu / Markets independent review — 2026-12-02

Scope: `src/lib/providers/elprisetjustnu.ts`, `src/app/api/markets/prices/route.ts`, `src/components/market-prices.tsx`, and their focused tests. This review is isolated to the provider, market route, and market component.

### ELPRIS-2026-001 — Medium: Timeout protection exists only in the route caller

**Evidence:** `/api/markets/prices/route.ts` creates an `AbortController` and aborts after 8 seconds, then passes its signal to `ElprisetjustnuProvider.getPrices()`. A direct provider call or future caller can omit the signal and wait indefinitely. Fetch rejection is converted to a generic provider error.

**Exact fix:** Give the provider a default 8-second deadline and combine it with any caller signal. On supported runtimes use `AbortSignal.any([callerSignal, timeoutSignal])`; otherwise race the caller abort and timer. Clear the timer in `finally`, and preserve a generic caller-facing error. Test direct-provider timeout, caller abort, cleanup, and no provider detail in route errors.

### ELPRIS-2026-002 — Medium: The 2 MB response limit is applied after full buffering

**Evidence:** `ElprisetjustnuProvider` awaits `response.text()` and then checks `text.length > 2_000_000`. It cannot prevent memory use or slow reads from an oversized body. Character count is not a byte count. There is no `Content-Length` pre-check or streaming byte budget.

**Exact fix:** Reject an invalid or excessive `Content-Length` before reading. Read incrementally with a 2,000,000-byte budget, abort on overrun, and return the generic response-too-large error. Add a row-count limit. Test oversized declared length, streaming overrun, and multibyte/byte-character divergence.

### ELPRIS-2026-003 — Medium: Provider schema validation is partial

**Evidence:** The provider requires a non-empty array and finite `EUR_per_kWh` and `SEK_per_kWh`, but ignores `EXR`, does not require or validate a complete interval shape, and only checks that timestamps parse. It does not validate end-after-start, duplicate timestamps, row count, zone consistency, or reasonable/finite price bounds. Cast-after-check is avoided but a strict runtime schema is absent.

**Exact fix:** Replace partial field checks with strict runtime validation for every normalized value and relevant provider field: finite `EUR_per_kWh`, `SEK_per_kWh`, and `EXR`; valid ISO/RFC3339 `time_start`/`time_end`; end later than start; bounded array length; no duplicate timestamps; and approved interval/date/zone consistency. Reject implausible values instead of rounding extreme values. Test missing/null/boolean fields, NaN/Infinity, invalid dates, reversed intervals, duplicates, and unexpected shapes.

### ELPRIS-2026-004 — Medium: The browser has no route-envelope or point schema validation

**Evidence:** The component accepts any successful HTTP response, uses `body.data ?? []`, and promotes it to `status = "live"` without validating `status`, `dataStatus`, source, source URL, unit, timestamps, finite values, or quality.

**Exact fix:** Define a strict route and browser response schema requiring success with `status: "ok"`, `dataStatus: "live"`, exact source `Elprisetjustnu.se`, an allowed Elprisetjustnu HTTPS URL, and validated points. Validate each value as finite, `unit === "EUR/MWh"`, exact live status and source, valid timestamps, and quality. On mismatch, set unavailable, clear points, and never substitute stale or estimated data. Test successful 200 with unavailable/malformed/wrong-source/wrong-unit envelopes.

### ELPRIS-2026-005 — Medium: Shared stale response caching can preserve a live label

**Evidence:** The route uses `public, s-maxage=900, stale-while-revalidate=900` and `X-Data-Status: live`. The upstream request uses `no-store`, and unavailable responses use `no-store`, but stale successful shared-cache responses may continue carrying `live` status for up to another 900 seconds.

**Exact fix:** Use `public, s-maxage=900, must-revalidate` or an explicitly managed provider cache. Do not stale-while-revalidate unless every stale response is relabeled `stale`, includes `retrievedAt`, and the UI visibly shows stale status. Test cache headers and stale-data rendering. Keep browser cache behavior explicit as well.

### ELPRIS-2026-006 — Low: HTTPS and redirect controls are literal rather than allowlisted policy

**Evidence:** The provider constructs one hardcoded HTTPS URL and fetch uses `redirect: "error"`. This is effective today, but there is no parsed host/scheme allowlist or central outbound-URL policy; future configuration or URL construction could introduce alternate hosts or schemes.

**Exact fix:** Centralize an exact HTTPS allowlist for scheme `https:` and hostname `www.elprisetjustnu.se`, parse URLs with `URL`, and reject ports, userinfo, fragments, subdomains, credentials, and non-API paths. Preserve `redirect: "error"`; if redirects are ever enabled, require an explicit allowlisted same-host target check. Test HTTP, alternate host, subdomain, port, userinfo, redirect, and path drift.

### Confirmed positive controls

- **No credentials:** The provider and route contain no API key, bearer token, environment secret, or credential read. The only request header is `Accept: application/json`.
- **Generic route errors:** The route catches provider failures and returns a generic 503 envelope with `data: []`, `Cache-Control: no-store`, and no provider status/body/stack trace/URL disclosure.
- **Generic provider fetch and parse errors:** Fetch exceptions become `Elprisetjustnu request failed`; malformed JSON becomes `Invalid Elprisetjustnu response`; schema failures use the generic provider name. Non-OK responses expose only the upstream numeric HTTP status, not a response body.
- **Redirect and scheme:** `redirect: "error"` is enforced and the current literal endpoint is HTTPS.
- **Attribution:** Normalized points include `source: "Elprisetjustnu.se"` and a source URL. The route names the source. The component links the Elprisetjustnu API, labels derived prices, and states the ENTSO-E/exchange-rate derivation and exclusions for VAT, fees, and taxes.

### Release acceptance

ELPRIS-2026-001 through ELPRIS-2026-005 block live release unless accepted. ELPRIS-2026-006 also blocks any externalized or extensible provider URL. Preserve the positive controls and add timeout, byte-limit, redirect, strict-schema, cache-label, and browser-envelope tests.

## Storage and dashboard review — 2026-12-02

Scope: `src/lib/storage/`, `migrations/001_timeseries.sql`, `/api/data-health`, provider route persistence, and the new market/weather/dashboard components.

### STORAGE-2026-001 — High: Initial Timescale migration is not deployable with the declared composite primary key

**Evidence:** `migrations/001_timeseries.sql:15` defines `PRIMARY KEY (..., COALESCE(bidding_zone, ''))`. PostgreSQL primary-key syntax does not accept an expression (`COALESCE`) as a key column.

**Impact:** Database provisioning fails before the table or hypertable is usable. There is no reliable normalized-persistence backend.

**Remediation:** Replace the expression key with a nullable-safe persisted key or generated column. Prefer a dedicated surrogate key plus a concrete-column unique index while satisfying Timescale uniqueness requirements. Add execution tests against PostgreSQL/TimescaleDB.

### STORAGE-2026-002 — High: Production persistence is unimplemented and provider points remain process-local

**Evidence:** `src/lib/storage/repository.ts` always exports `MemoryDataPointRepository`. `PostgresTimescaleRepository` throws for all operations, and `getPostgresConfig()` is not used to select or instantiate it.

**Impact:** Points disappear on restart or scale-out and data-health cannot reflect real TimescaleDB state. Live/source labels may describe transient memory data that was never durable.

**Remediation:** Implement a PostgreSQL repository, select it by server-side `DATABASE_URL`, use parameterized inserts/reads and ingestion upserts, and add cross-instance integration tests. Keep memory storage test/development-only and fail production initialization if persistence is unavailable.

### STORAGE-2026-003 — Medium: Persistence failure is coupled to provider availability

**Evidence:** Market and weather routes await `insertMany(data)` inside the provider-success try block and return 503 with no data if storage throws. The routes do not expose separate persistence status.

**Impact:** Storage degradation appears to be provider failure, while successful provider responses give no evidence of durable storage.

**Remediation:** Separate fetch and persistence outcomes with an explicit provider/storage status contract. Test provider success/storage success, provider success/storage failure, provider failure, and data-health state.

### DASH-2026-001 — Medium: Market and weather dashboards promote responses to live without schema validation

**Evidence:** The market and weather components set successful HTTP responses to `live` and do not validate `body.status`, `body.dataStatus`, source, unit, timestamp, quality, or finite values before rendering.

**Impact:** A mismatched or malformed response may be presented with live labeling.

**Remediation:** Add strict browser and route-envelope validation. Reject mismatched status/source/unit, malformed timestamps, and non-finite values; render unavailable and clear points. Add wrong-status/source/unit/malformed-value tests.

### Confirmed storage/dashboard positive controls

- `DATABASE_URL` is server-side only and has no `NEXT_PUBLIC_*` exposure or browser import.
- No dynamic SQL implementation exists, so no SQL-injection finding is confirmed for current repository methods.
- Route parameters are allowlisted and dashboard values use React text/style rendering without `dangerouslySetInnerHTML`.
- Migration DDL contains no provider or user-data interpolation.

### Confirmed positive controls

- **No credentials:** The provider and route contain no API key, bearer token, environment secret, or credential read. The only request header is `Accept: application/json`.