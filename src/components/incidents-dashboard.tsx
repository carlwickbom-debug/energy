"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ArrowUpRight, ExternalLink, MapPin, Search } from "lucide-react";
import { AnalyticalFilterBar, useAnalyticalFilters } from "@/components/analytical-filter-bar";
import { IncidentLocationMap } from "@/components/incident-location-map";
import type { SystemIncident } from "@/lib/incidents";
import { buildYAxisTicks, formatPowerAxisTick } from "@/lib/chart-axis";
import {
  buildIncidentImpactSummary,
  buildIncidentTimeline,
  describeIncidentAreaImpact,
  doesIncidentMatchCountry,
  getIncidentGeoAnchor,
  getIncidentTimingStatus,
  isIncidentProduction,
  type AreaTelemetryContext,
} from "@/lib/incidents-analytics";
import { pickAxisTicks, resolveTimeWindow } from "@/lib/time-granularity";

type SeverityFilter = "All" | "S3" | "S2" | "S1";
type ScopeFilter = "all" | "production" | "distribution";
type SeriesFocus = "combined" | "production" | "distribution";

interface IncidentsApiPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  source: string;
  measuredAt: string;
  country: string;
  areaContext: AreaTelemetryContext;
  incidents: SystemIncident[];
  reason?: string;
}

const REGIONS = [
  "Nordic & Baltic",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

const SEVERITIES: readonly SeverityFilter[] = ["All", "S3", "S2", "S1"];

function formatCapacity(mw: number | null | undefined, unit: "MW" | "GW"): string {
  if (mw === null || mw === undefined || !Number.isFinite(mw)) return `— ${unit}`;
  if (unit === "GW") return `${(mw / 1000).toFixed(2)} GW`;
  return `${Math.round(mw).toLocaleString("en-US")} MW`;
}

function buildCurveCoords(
  values: readonly number[],
  maxValue: number,
  width = 800,
  height = 220,
  padX = 16,
  padTop = 20,
  padBottom = 22,
): {
  linePath: string;
  areaPath: string;
  points: Array<{ x: number; y: number }>;
} {
  if (values.length === 0) {
    return { linePath: "", areaPath: "", points: [] };
  }
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const safeMax = Math.max(10, maxValue);
  const baseBottom = height - padBottom;

  const points = values.map((val, idx) => {
    const x = values.length === 1 ? width / 2 : padX + (idx / (values.length - 1)) * innerW;
    const ratio = Math.max(0, Math.min(1, val / safeMax));
    const y = padTop + (1 - ratio) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  if (points.length === 1) {
    const p = points[0];
    const linePath = `M${padX} ${p.y} L${width - padX} ${p.y}`;
    const areaPath = `M${padX} ${baseBottom} L${padX} ${p.y} L${width - padX} ${p.y} L${width - padX} ${baseBottom} Z`;
    return { linePath, areaPath, points };
  }

  let linePath = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = Number(((prev.x + curr.x) / 2).toFixed(1));
    linePath += ` C${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const last = points[points.length - 1];
  const areaPath = `${linePath} L${last.x} ${baseBottom} L${points[0].x} ${baseBottom} Z`;
  return { linePath, areaPath, points };
}

export function IncidentsDashboard() {
  const {
    area: country,
    setArea: setCountry,
    range,
    handleRangeChange,
    startDate,
    endDate,
    handleStartDateChange,
    handleEndDateChange,
    granularity,
    setGranularity,
  } = useAnalyticalFilters("Nordic & Baltic");

  const [payload, setPayload] = useState<IncidentsApiPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [liveReason, setLiveReason] = useState<string | null>(null);

  const [unit, setUnit] = useState<"MW" | "GW">("MW");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("All");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [seriesFocus, setSeriesFocus] = useState<SeriesFocus>("combined");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [activePointIdx, setActivePointIdx] = useState<number | null>(null);

  useEffect(() => {
    const syncHighlightFromUrl = () => {
      const sp = new URLSearchParams(window.location.search);
      const targetId = sp.get("highlight") || sp.get("incident");
      if (targetId) {
        setSelectedIncidentId(targetId);
      }
    };
    syncHighlightFromUrl();
    window.addEventListener("popstate", syncHighlightFromUrl);
    return () => window.removeEventListener("popstate", syncHighlightFromUrl);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      country,
      range,
      granularity,
      startDate,
      endDate,
    });

    fetch(`/api/energy/incidents?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as IncidentsApiPayload | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.status === "ok" && body?.dataStatus === "live") {
          setPayload(body);
          setFeedState("live");
          setLiveReason(null);
          setActivePointIdx(null);
        } else {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason(body?.reason ?? "Live REMIT UMM feed unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason("Live REMIT UMM feed unavailable");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [country, range, granularity, startDate, endDate]);

  const areaContext: AreaTelemetryContext = useMemo(
    () =>
      payload?.areaContext ?? {
        country,
        liveGenerationMw: 0,
        liveConsumptionMw: 0,
        netExchangeMw: 0,
        installedCapacityMw: 0,
      },
    [country, payload?.areaContext],
  );

  const visibleIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (payload?.incidents ?? []).filter((inc) => {
      if (!doesIncidentMatchCountry(inc, country)) return false;
      if (severityFilter !== "All" && inc.severity !== severityFilter) return false;
      if (scopeFilter === "production" && !isIncidentProduction(inc)) return false;
      if (scopeFilter === "distribution" && isIncidentProduction(inc)) return false;
      if (q) {
        const hay = `${inc.title} ${inc.area} ${inc.country} ${inc.affectedAsset} ${inc.tso} ${inc.fuelType ?? ""} ${inc.reason ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [country, payload?.incidents, scopeFilter, searchQuery, severityFilter]);

  const resolvedSelectedIncident = useMemo(() => {
    if (visibleIncidents.length === 0) return null;
    if (selectedIncidentId) {
      const match = visibleIncidents.find((i) => i.id === selectedIncidentId);
      if (match) return match;
    }
    return visibleIncidents[0];
  }, [selectedIncidentId, visibleIncidents]);

  const summary = useMemo(
    () => buildIncidentImpactSummary(visibleIncidents, areaContext),
    [areaContext, visibleIncidents],
  );

  const resolvedWindow = useMemo(
    () =>
      resolveTimeWindow({
        range,
        granularity,
        startDate,
        endDate,
      }),
    [endDate, granularity, range, startDate],
  );

  const timeline = useMemo(() => {
    if (!payload) return [];
    return buildIncidentTimeline(visibleIncidents, resolvedWindow, areaContext.liveGenerationMw);
  }, [areaContext.liveGenerationMw, payload, resolvedWindow, visibleIncidents]);

  const maxSeriesMw = useMemo(() => {
    const candidates = timeline.map((pt) =>
      seriesFocus === "production"
        ? pt.productionMw
        : seriesFocus === "distribution"
          ? pt.distributionMw
          : pt.totalMw,
    );
    const rawMax = Math.max(100, ...candidates);
    return Math.ceil(rawMax * 1.15);
  }, [seriesFocus, timeline]);

  const prodCurve = useMemo(
    () => buildCurveCoords(timeline.map((p) => p.productionMw), maxSeriesMw),
    [maxSeriesMw, timeline],
  );
  const distCurve = useMemo(
    () => buildCurveCoords(timeline.map((p) => p.distributionMw), maxSeriesMw),
    [maxSeriesMw, timeline],
  );
  const totalCurve = useMemo(
    () => buildCurveCoords(timeline.map((p) => p.totalMw), maxSeriesMw),
    [maxSeriesMw, timeline],
  );

  const axisTicks = useMemo(
    () => pickAxisTicks(timeline.map((p) => p.label), 5),
    [timeline],
  );

  const safePointIdx =
    timeline.length === 0
      ? -1
      : activePointIdx !== null && activePointIdx >= 0 && activePointIdx < timeline.length
        ? activePointIdx
        : timeline.length - 1;

  const activePoint = safePointIdx >= 0 ? timeline[safePointIdx] : null;
  const activeProdCoord = safePointIdx >= 0 ? prodCurve.points[safePointIdx] ?? null : null;
  const activeDistCoord = safePointIdx >= 0 ? distCurve.points[safePointIdx] ?? null : null;
  const activeTotalCoord = safePointIdx >= 0 ? totalCurve.points[safePointIdx] ?? null : null;

  const selectedGeo = useMemo(
    () => (resolvedSelectedIncident ? getIncidentGeoAnchor(resolvedSelectedIncident) : null),
    [resolvedSelectedIncident],
  );
  const selectedTiming = useMemo(
    () => (resolvedSelectedIncident ? getIncidentTimingStatus(resolvedSelectedIncident) : null),
    [resolvedSelectedIncident],
  );
  const selectedImpact = useMemo(
    () =>
      resolvedSelectedIncident
        ? describeIncidentAreaImpact(resolvedSelectedIncident, areaContext)
        : null,
    [areaContext, resolvedSelectedIncident],
  );

  const handleChartMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (timeline.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rel = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    setActivePointIdx(Math.round(rel * (timeline.length - 1)));
  };

  const handleChartKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (timeline.length === 0) return;
    const cur = safePointIdx >= 0 ? safePointIdx : 0;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActivePointIdx(Math.min(timeline.length - 1, cur + 1));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActivePointIdx(Math.max(0, cur - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActivePointIdx(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActivePointIdx(timeline.length - 1);
    }
  };

  const isLive = feedState === "live" && Boolean(payload);
  const resolutionLabel = `${granularity.charAt(0).toUpperCase()}${granularity.slice(1)} · ${startDate} to ${endDate}`;

  const yTicks = useMemo(
    () =>
      buildYAxisTicks(0, maxSeriesMw, 4, (val) =>
        formatPowerAxisTick(val, unit, maxSeriesMw),
      ),
    [maxSeriesMw, unit],
  );

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div>
          <p>INCIDENTS</p>
          <h1>Energy Incidents & System Disruptions</h1>
        </div>
        <AnalyticalFilterBar
          areaLabel="Region"
          areas={REGIONS}
          selectedArea={country}
          onAreaChange={(nextCountry) => {
            setFeedState("loading");
            setSelectedIncidentId(null);
            setCountry(nextCountry);
          }}
          range={range}
          onRangeChange={handleRangeChange}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={handleStartDateChange}
          onEndDateChange={handleEndDateChange}
          granularity={granularity}
          onGranularityChange={setGranularity}
        />
      </header>

      <div className="telemetry-banner">
        <span>
          {isLive
            ? "Live telemetry"
            : feedState === "unavailable"
              ? "Source unavailable"
              : "Syncing live feed…"}
        </span>
        <b>
          {country} · {range}
        </b>
        <small>
          {resolutionLabel} · {isLive ? payload?.source : liveReason ?? "Fetching Nord Pool REMIT UMM"}
        </small>
      </div>

      <section className="incidents-kpi-grid" aria-label="Production and distribution disruption metrics">
        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Production capacity offline</span>
          <strong className="tabular-nums">{formatCapacity(summary.productionMw, unit)}</strong>
          <small className="tabular-nums">
            {summary.productionCount} unit outage{summary.productionCount === 1 ? "" : "s"} ·{" "}
            {summary.pctOfInstalledFleet}% of fleet capacity
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Distribution & grid limits</span>
          <strong className="tabular-nums">{formatCapacity(summary.distributionMw, unit)}</strong>
          <small className="tabular-nums">
            {summary.distributionCount} grid notice{summary.distributionCount === 1 ? "" : "s"} ·{" "}
            {summary.corridorsAffectedCount} corridor{summary.corridorsAffectedCount === 1 ? "" : "s"} restricted
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Total disrupted capacity</span>
          <strong className="tabular-nums">{formatCapacity(summary.totalImpactMw, unit)}</strong>
          <small className="tabular-nums">
            {summary.ongoingNowCount} ongoing now · {summary.upcomingCount} scheduled
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Unplanned (Forced) share</span>
          <strong className="tabular-nums">{summary.forcedSharePct}%</strong>
          <small className="tabular-nums">
            {formatCapacity(summary.forcedMw, unit)} forced · {formatCapacity(summary.plannedMw, unit)} planned
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Impact on live area output</span>
          <strong className="tabular-nums">{summary.pctOfLiveGeneration}%</strong>
          <small className="tabular-nums">
            vs {formatCapacity(areaContext.liveGenerationMw, unit)} live gen ·{" "}
            {areaContext.netExchangeMw >= 0 ? "Net export balance" : "Net import reliance"}
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Peak zone & next recovery</span>
          <strong className="tabular-nums">{summary.topAffectedZone}</strong>
          <small className="tabular-nums">
            {formatCapacity(summary.topAffectedZoneMw, unit)} affected · {summary.nextRecoveryLabel}
          </small>
        </article>
      </section>

      <article className="analytical-panel wide incidents-chart-panel">
        <header className="inc-chart-header">
          <div>
            <p>PRODUCTION VS DISTRIBUTION TIMELINE · {granularity.toUpperCase()}</p>
            <h2>Unavailable Capacity & Grid Constraint Profile ({unit})</h2>
          </div>
          <div className="inc-chart-controls">
            <div className="range-control" role="group" aria-label="Chart series focus">
              {(
                [
                  { id: "combined", label: "Combined" },
                  { id: "production", label: "Production" },
                  { id: "distribution", label: "Distribution" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={seriesFocus === item.id}
                  onClick={() => setSeriesFocus(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="inc-unit-btn"
              onClick={() => setUnit((prev) => (prev === "MW" ? "GW" : "MW"))}
            >
              Unit: {unit}
            </button>
          </div>
        </header>

        <div className="incidents-chart-context">
          <p>{summary.chartContextSummary}</p>
          <div className="inc-legend-row">
            <span className="inc-legend-item">
              <i className="swatch-prod" /> Generation production outages
            </span>
            <span className="inc-legend-item">
              <i className="swatch-dist" /> Transmission & corridor distribution limits
            </span>
            {seriesFocus === "combined" && (
              <span className="inc-legend-item">
                <i className="swatch-total" /> Combined unavailable MW
              </span>
            )}
          </div>
        </div>

        <div className="inc-chart-frame">
          <div className="inc-y-axis tabular-nums" aria-label={`Unavailable capacity axis (${unit})`}>
            <span className="chart-axis-title">Unavail. ({unit})</span>
            <div className="chart-axis-ticks">
              {yTicks.map((tick, idx) => (
                <span key={`${tick}-${idx}`}>{tick}</span>
              ))}
            </div>
          </div>

          <div
            className="analytical-chart inc-plot-box"
            role="region"
            aria-label="Production outages and distribution constraints chart"
            tabIndex={0}
            onMouseMove={handleChartMouseMove}
            onMouseLeave={() => setActivePointIdx(null)}
            onKeyDown={handleChartKeyDown}
          >
            <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label="Disrupted MW timeline">
              <defs>
                <linearGradient id="incProdFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(241, 184, 102, 0.28)" />
                  <stop offset="100%" stopColor="rgba(241, 184, 102, 0.02)" />
                </linearGradient>
                <linearGradient id="incDistFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(99, 170, 244, 0.24)" />
                  <stop offset="100%" stopColor="rgba(99, 170, 244, 0.02)" />
                </linearGradient>
              </defs>

              <line x1="16" y1="20" x2="784" y2="20" stroke="#1b2b39" strokeDasharray="4 4" />
              <line x1="16" y1="109" x2="784" y2="109" stroke="#1b2b39" strokeDasharray="4 4" />
              <line x1="16" y1="198" x2="784" y2="198" stroke="#223445" />

              {seriesFocus !== "distribution" && prodCurve.areaPath && (
                <>
                  <path d={prodCurve.areaPath} fill="url(#incProdFill)" />
                  <path d={prodCurve.linePath} fill="none" stroke="#f1b866" strokeWidth="2.8" />
                </>
              )}

              {seriesFocus !== "production" && distCurve.areaPath && (
                <>
                  <path d={distCurve.areaPath} fill="url(#incDistFill)" />
                  <path d={distCurve.linePath} fill="none" stroke="#63aaf4" strokeWidth="2.8" />
                </>
              )}

              {seriesFocus === "combined" && totalCurve.linePath && (
                <path
                  d={totalCurve.linePath}
                  fill="none"
                  stroke="#dceafa"
                  strokeWidth="1.9"
                  strokeDasharray="6 4"
                />
              )}

              {activeTotalCoord && (
                <line
                  x1={activeTotalCoord.x}
                  y1="14"
                  x2={activeTotalCoord.x}
                  y2="198"
                  stroke="rgba(220, 234, 250, 0.4)"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
              )}

              {seriesFocus !== "distribution" && activeProdCoord && (
                <circle cx={activeProdCoord.x} cy={activeProdCoord.y} r="4.5" fill="#f1b866" stroke="#091018" strokeWidth="1.5" />
              )}
              {seriesFocus !== "production" && activeDistCoord && (
                <circle cx={activeDistCoord.x} cy={activeDistCoord.y} r="4.5" fill="#63aaf4" stroke="#091018" strokeWidth="1.5" />
              )}
              {seriesFocus === "combined" && activeTotalCoord && (
                <circle cx={activeTotalCoord.x} cy={activeTotalCoord.y} r="4" fill="#edf3f7" stroke="#091018" strokeWidth="1.5" />
              )}
            </svg>

            <div className="analytical-axis">
              {(axisTicks.length > 0 ? axisTicks : ["—"]).map((tick, index) => (
                <span key={`${tick}-${index}`}>{tick}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="incidents-readout-grid tabular-nums" aria-label="Selected time point reading">
          <div>
            <span>Selected bucket</span>
            <strong>{activePoint ? activePoint.fullLabel : "—"}</strong>
          </div>
          <div>
            <span>Production outages</span>
            <strong>{activePoint ? formatCapacity(activePoint.productionMw, unit) : `— ${unit}`}</strong>
          </div>
          <div>
            <span>Distribution limits</span>
            <strong>{activePoint ? formatCapacity(activePoint.distributionMw, unit) : `— ${unit}`}</strong>
          </div>
          <div>
            <span>Total disrupted</span>
            <strong>{activePoint ? formatCapacity(activePoint.totalMw, unit) : `— ${unit}`}</strong>
          </div>
          <div>
            <span>Active notices</span>
            <strong>{activePoint ? `${activePoint.activeCount} UMM` : "—"}</strong>
          </div>
          <div>
            <span>Share of live gen</span>
            <strong>{activePoint ? `${activePoint.pctOfLiveGen}%` : "—%"}</strong>
          </div>
        </div>
      </article>

      <div className="inc-filter-toolbar">
        <div className="inc-filter-groups">
          <div className="range-control" role="group" aria-label="Incident severity filter">
            {SEVERITIES.map((sev) => (
              <button
                key={sev}
                type="button"
                aria-pressed={severityFilter === sev}
                onClick={() => setSeverityFilter(sev)}
              >
                {sev === "All" ? "All severities" : sev}
              </button>
            ))}
          </div>

          <div className="range-control" role="group" aria-label="Disruption category filter">
            {(
              [
                { id: "all", label: "All scopes" },
                { id: "production", label: "Production outages" },
                { id: "distribution", label: "Distribution & grid" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={scopeFilter === opt.id}
                onClick={() => setScopeFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="inc-search-input">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Filter asset, zone, or TSO..."
            aria-label="Filter incidents by asset, zone, or operator"
          />
        </label>
      </div>

      <section className="incidents-workspace-grid">
        <article className="analytical-panel inc-list-panel">
          <header>
            <div>
              <p>ACTIVE REMIT NOTICES</p>
              <h2>Active Incidents & Disruptions</h2>
            </div>
            <span className="inc-count-label tabular-nums">
              {visibleIncidents.length} notice{visibleIncidents.length === 1 ? "" : "s"}
            </span>
          </header>

          {visibleIncidents.length === 0 ? (
            <div className="inc-empty-state">
              <strong>No active incidents match the current filters</strong>
              <p>
                Adjust the selected severity, scope, region, or date range to inspect live Nordic and Baltic REMIT notices.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSeverityFilter("All");
                  setScopeFilter("all");
                  setSearchQuery("");
                }}
              >
                Reset incident filters
              </button>
            </div>
          ) : (
            <div className="inc-feed-list">
              {visibleIncidents.map((inc) => {
                const isSelected = resolvedSelectedIncident?.id === inc.id;
                const geo = getIncidentGeoAnchor(inc);
                const timing = getIncidentTimingStatus(inc);
                const isProd = isIncidentProduction(inc);
                const detailHref = `/dashboards/incidents/${encodeURIComponent(inc.id)}`;

                return (
                  <div
                    key={inc.id}
                    className={`inc-feed-row${isSelected ? " active" : ""}`}
                  >
                    <button
                      type="button"
                      className="inc-row-select"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedIncidentId(inc.id)}
                    >
                      <div className="inc-row-top">
                        <span className={`severity ${inc.level}`}>{inc.severity}</span>
                        <span className="inc-row-meta">
                          {isProd ? "Production" : "Distribution"}
                          <span aria-hidden="true"> · </span>
                          {inc.unavailabilityType ?? "Operational"}
                          <span aria-hidden="true"> · </span>
                          {geo.zoneCode} ({inc.country})
                        </span>
                        <span className="inc-row-timing tabular-nums">{timing.label}</span>
                      </div>
                      <strong className="inc-row-title">{inc.title}</strong>
                      <div className="inc-row-stats tabular-nums">
                        <span>
                          {inc.impactMw > 0
                            ? `${formatCapacity(inc.impactMw, unit)} unavailable`
                            : "Operational monitoring notice"}
                        </span>
                        {inc.installedMw ? (
                          <span>
                            {" "}
                            of {formatCapacity(inc.installedMw, unit)} installed ({formatCapacity(inc.availableMw ?? 0, unit)} avail)
                          </span>
                        ) : null}
                      </div>
                      <span className="inc-row-operator">
                        {inc.tso} · {inc.startedAt} → {inc.expectedResolution}
                      </span>
                    </button>

                    <div className="inc-row-actions">
                      <span className="inc-row-geo">
                        <MapPin size={12} aria-hidden="true" />
                        {geo.isCorridor ? geo.zoneLabel : `${geo.zoneCode} · ${inc.affectedAsset}`}
                      </span>
                      <Link href={detailHref} className="inc-detail-link">
                        More details <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <div className="inc-geo-column">
          <IncidentLocationMap
            incidents={visibleIncidents}
            selectedIncident={resolvedSelectedIncident}
            onSelectIncident={setSelectedIncidentId}
            title={
              selectedGeo
                ? `Pinned: ${selectedGeo.zoneLabel}`
                : "Nordic & Baltic incident map"
            }
          />

          {resolvedSelectedIncident && selectedGeo && selectedTiming && selectedImpact && (
            <article className="analytical-panel inc-impact-panel" aria-label="Selected incident impact breakdown">
              <header>
                <div>
                  <p>SELECTED INCIDENT AREA IMPACT</p>
                  <h2>{resolvedSelectedIncident.title}</h2>
                </div>
                <span className={`severity ${resolvedSelectedIncident.level}`}>
                  {resolvedSelectedIncident.severity}
                </span>
              </header>

              <div className="inc-impact-meta">
                <span>{selectedImpact.scopeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedGeo.zoneLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedTiming.label}</span>
                <span aria-hidden="true">·</span>
                <span>{resolvedSelectedIncident.unavailabilityType ?? "Operational"}</span>
              </div>

              <p className="inc-impact-headline">{selectedImpact.headline}</p>

              <div className="inc-effect-blocks">
                <div>
                  <span>Effect on Energy Production</span>
                  <p>{selectedImpact.productionEffect}</p>
                </div>
                <div>
                  <span>Effect on Grid Distribution</span>
                  <p>{selectedImpact.distributionEffect}</p>
                </div>
                <div>
                  <span>Regional Market & System Balance</span>
                  <p>{selectedImpact.balanceNote}</p>
                </div>
              </div>

              <div className="inc-spec-grid tabular-nums">
                <div>
                  <span>Unavailable capacity</span>
                  <strong>{formatCapacity(resolvedSelectedIncident.impactMw, unit)}</strong>
                </div>
                <div>
                  <span>Installed / Available</span>
                  <strong>
                    {resolvedSelectedIncident.installedMw
                      ? `${formatCapacity(resolvedSelectedIncident.installedMw, unit)} / ${formatCapacity(
                          resolvedSelectedIncident.availableMw ?? 0,
                          unit,
                        )}`
                      : "See UMM notice"}
                  </strong>
                </div>
                <div>
                  <span>Area live gen share</span>
                  <strong>{selectedImpact.pctOfAreaGeneration}%</strong>
                </div>
                <div>
                  <span>Active window</span>
                  <strong>{selectedTiming.durationLabel}</strong>
                </div>
              </div>

              {resolvedSelectedIncident.remarks && (
                <p className="inc-remarks-note">
                  <strong>Operator remark:</strong> {resolvedSelectedIncident.remarks}
                </p>
              )}

              <div className="inc-panel-actions">
                <Link
                  href={`/dashboards/incidents/${encodeURIComponent(resolvedSelectedIncident.id)}`}
                  className="inc-primary-action"
                >
                  Open full incident page <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                {resolvedSelectedIncident.externalUrl && (
                  <a
                    href={resolvedSelectedIncident.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inc-secondary-action"
                  >
                    Nord Pool UMM <ExternalLink size={13} aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          )}
        </div>
      </section>
    </main>
  );
}
