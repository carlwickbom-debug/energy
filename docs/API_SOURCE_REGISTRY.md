# API Source Registry

| ID | Name | Status | Credentials | Coverage | Refresh | Cache | Live safety |
|---|---|---|---|---|---|---|---|
| mock-energy-demo | Demonstration dataset | Enabled | None | Nordic & Baltic demo | Static | None | Safe |
| entsoe | ENTSO-E Transparency Platform | Server-side adapter implemented (`src/lib/providers/entsoe.ts`, `/api/energy/entsoe`); fails closed (`503`) pending active approved token | `ENTSOE_SECURITY_TOKEN` required in server environment | EU/ENTSO-E areas; SE1–SE4 & Nordic/Baltic EIC domains | Dataset-dependent (`A75`, `A65`, `A44`, `A11`); 5–15 min target | 5 min + Cloud SQL persistence | Fail-closed until upstream accepts token (`401`/`504` falls back cleanly to labeled mock UI) |
| svk | Svenska kraftnät CKAN / Data Service | Official data verified; public CKAN/API routes unverified | Unknown; control-room APIs are not public | Sweden; Nordic comparison data | XLS monthly / control-room 15 min–hourly | 30 min + persistent source snapshot | No API integration until dataset routes, schema and license are verified; XLS is a possible adapter |
| elprisetjustnu | Elprisetjustnu.se | Verified | None | Sweden SE1–SE4 | Daily, 15-minute series since 2025-10-01; tomorrow from around 13:00 | 15 min | Safe for derived spot-price display; attribution required and label provenance |
| open-meteo | Open-Meteo | Verified | None for non-commercial free tier; paid API key for customer endpoint | Global; Nordic/Baltic including MET Nordic | Model-dependent, commonly hourly | 30–60 min | Safe for non-commercial use or paid commercial use; CC BY 4.0 attribution required |
| nordpool | Nord Pool public portal / member API | Public page verified; no public automated JSON endpoint verified | OAuth2 bearer credentials for member APIs | Nordic/Baltic and wider market areas | Day-ahead publication; 15-minute MTU from 2025-10-01 | 15 min | Public portal only until endpoint, scope and terms are verified; member API requires credentials |

No provider is enabled solely from an unverified URL or schema. Official endpoint and license verification is required before implementation.

See `docs/DATA_SOURCES.md` for evidence URLs, endpoints, units, limits, alternatives and confidence.
