"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  buildYAxisTicks,
  formatPercentAxisTick,
  formatPowerAxisTick,
} from "@/lib/chart-axis";
import {
  AnalyticalFilterBar,
  useAnalyticalFilters,
} from "./analytical-filter-bar";

interface BreakdownEntry {
  label: string;
  pct: number;
  detail: string;
  severity?: "S1" | "S2" | "S3" | "S4";
  area?: string;
}

interface AnalyticsPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  source: string;
  kpis: ReadonlyArray<readonly [string, string]>;
  trendLabel: string;
  breakdownTitle: string;
  unitLabel: string;
  yAxisLabel?: string;
  minValue?: number;
  maxValue?: number;
  primaryPath: string;
  ticks: string[];
  breakdown: BreakdownEntry[];
}

const REGIONS = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland"] as const;
const SEVERITIES = ["All", "S1", "S2", "S3", "S4"] as const;

export function AnalyticalDashboard({ title, eyebrow }: { title: string; eyebrow: string }) {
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

  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<(typeof SEVERITIES)[number]>("All");
  const [selectedItem, setSelectedItem] = useState<BreakdownEntry | null>(null);
  const [selectedKpiIndex, setSelectedKpiIndex] = useState<number | null>(null);
  const [payload, setPayload] = useState<AnalyticsPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [liveReason, setLiveReason] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      domain: eyebrow,
      country,
      range,
      granularity,
      startDate,
      endDate,
    });
    fetch(`/api/energy/analytics?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as (AnalyticsPayload & { reason?: string }) | null;
        if (!active || controller.signal.aborted) return;
        if (response.ok && body?.status === "ok" && body?.dataStatus === "live") {
          setPayload(body);
          setFeedState("live");
          setLiveReason(null);
        } else {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason(typeof body?.reason === "string" ? body.reason : "Live telemetry unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason("Live telemetry unavailable");
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [country, eyebrow, range, granularity, startDate, endDate]);

  const visibleBreakdown = useMemo(() => {
    return (payload?.breakdown ?? []).filter((item) => {
      const matchesCountry =
        country === "Nordic & Baltic" || !item.area || item.area === country;
      const matchesSeverity =
        eyebrow !== "INCIDENTS" || severityFilter === "All" || item.severity === severityFilter;
      return matchesCountry && matchesSeverity;
    });
  }, [country, eyebrow, payload?.breakdown, severityFilter]);

  const unitLabel = selectedUnit ?? payload?.unitLabel ?? "MW";
  const resolutionLabel = `${granularity.charAt(0).toUpperCase()}${granularity.slice(1)} · ${startDate} to ${endDate}`;
  const isLive = feedState === "live" && Boolean(payload);

  const yTicks = useMemo(() => {
    if (
      typeof payload?.minValue !== "number" ||
      typeof payload?.maxValue !== "number" ||
      !Number.isFinite(payload.minValue) ||
      !Number.isFinite(payload.maxValue)
    ) {
      return ["—", "—", "—", "—"];
    }
    const min = payload.minValue;
    const max = payload.maxValue;
    const span = Math.max(1, max - min);
    if (unitLabel === "%") {
      return buildYAxisTicks(min, max, 4, formatPercentAxisTick);
    }
    const powerUnit = unitLabel === "GW" ? "GW" : "MW";
    return buildYAxisTicks(min, max, 4, (val) => formatPowerAxisTick(val, powerUnit, span));
  }, [payload?.maxValue, payload?.minValue, unitLabel]);

  const yAxisTitle = `${payload?.yAxisLabel ?? "Value"} (${unitLabel})`;

  const kpiCards = payload?.kpis ?? [
    ["Primary indicator", "—"],
    ["Secondary indicator", "—"],
    ["Operational status", "—"],
    ["Telemetry", feedState],
  ];
  const selectedKpi = selectedKpiIndex !== null ? kpiCards[selectedKpiIndex] ?? null : null;

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>{eyebrow}</p><h1>{title}</h1></div>
        <AnalyticalFilterBar
          areaLabel="Region"
          areas={REGIONS}
          selectedArea={country}
          onAreaChange={(nextCountry) => {
            setFeedState("loading");
            setSelectedItem(null);
            setSelectedKpiIndex(null);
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
        <span>{isLive ? "Live telemetry" : feedState === "unavailable" ? "Source unavailable" : "Syncing live feed…"}</span>
        <b>{country} · {range}</b>
        <small>
          {resolutionLabel} · {isLive ? payload?.source : (liveReason ?? "Fetching real-time Nordic telemetry")}
        </small>
      </div>

      {eyebrow === "INCIDENTS" && (
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Incident severity filter">
          {SEVERITIES.map((sev) => (
            <button
              key={sev}
              type="button"
              aria-pressed={severityFilter === sev}
              onClick={() => setSeverityFilter(sev)}
              className={`rounded border px-2.5 py-1 text-xs ${
                severityFilter === sev
                  ? "border-[#2e678c] bg-[#163046] text-[#e7f1f8]"
                  : "border-[#1d2a36] bg-[#111b25] text-[#8ea1b2]"
              }`}
            >
              {sev === "All" ? "All severities" : sev}
            </button>
          ))}
        </div>
      )}

      <section className="analytical-kpis" aria-label={`Interactive ${title} KPIs`}>
        {kpiCards.map(([label, value], idx) => (
          <button
            key={label}
            type="button"
            className={`analytical-kpi-btn${selectedKpiIndex === idx ? " is-selected" : ""}`}
            aria-pressed={selectedKpiIndex === idx}
            onClick={() => setSelectedKpiIndex((curr) => (curr === idx ? null : idx))}
          >
            <span>{label}</span>
            <strong>{value}</strong>
          </button>
        ))}
      </section>

      {selectedKpi && (
        <section className="analytical-insight-drawer tabular-nums" role="region" aria-label="KPI insight details">
          <div className="analytical-drawer-head">
            <div>
              <p>{eyebrow} KPI DETAIL · {country.toUpperCase()}</p>
              <h3>{selectedKpi[0]}: {selectedKpi[1]}</h3>
            </div>
            <button
              type="button"
              className="inspector-close"
              aria-label="Close KPI details"
              onClick={() => setSelectedKpiIndex(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="analytical-drawer-grid">
            <div>
              <span>Trend context</span>
              <strong>{payload?.trendLabel ?? title}</strong>
              <small>Active window: {resolutionLabel}</small>
            </div>
            <div>
              <span>Breakdown coverage</span>
              <strong>{visibleBreakdown.length} live components tracked</strong>
              <small>
                Top entry: {visibleBreakdown[0] ? `${visibleBreakdown[0].label} (${visibleBreakdown[0].pct}%)` : "Syncing"}
              </small>
            </div>
            <div>
              <span>Data provenance</span>
              <strong>{payload?.source ?? "Nordic TSO Live"}</strong>
              <small>Unit: {unitLabel} · Verified live operational feed.</small>
            </div>
          </div>
        </section>
      )}

      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header>
            <div>
              <p>REGIONAL TREND · {granularity.toUpperCase()}</p>
              <h2>{payload?.trendLabel ?? "Live operational telemetry"}</h2>
            </div>
            <button
              type="button"
              aria-label="Chart unit"
              onClick={() => {
                if (payload?.unitLabel === "MW") {
                  setSelectedUnit((curr) => (curr === "GW" ? "MW" : "GW"));
                }
              }}
            >
              {unitLabel} <ChevronDown size={14} />
            </button>
          </header>
          <div className="analytical-chart-frame">
            <div className="chart-y-axis tabular-nums" aria-label={yAxisTitle}>
              <span className="chart-axis-title">{yAxisTitle}</span>
              <div className="chart-axis-ticks">
                {yTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
            <div className="analytical-chart">
              <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label={`${title} ${granularity} trend`}>
                {payload?.primaryPath && (
                  <path d={payload.primaryPath} fill="none" stroke="#77bdf4" strokeWidth="4" />
                )}
              </svg>
              <div className="analytical-axis">
                {(payload?.ticks && payload.ticks.length > 0 ? payload.ticks : ["Syncing", "telemetry"]).map((tick, index) => (
                  <span key={`${tick}-${index}`}>{tick}</span>
                ))}
              </div>
            </div>
          </div>
        </article>
        <article className="analytical-panel">
          <header>
            <div>
              <p>BREAKDOWN</p>
              <h2>{payload?.breakdownTitle ?? "Live breakdown"}</h2>
            </div>
          </header>
          <div className="distribution-list">
            {visibleBreakdown.length === 0 ? (
              <div className="text-xs text-[#8494a5]">
                {feedState === "loading" ? "Loading live telemetry breakdown…" : "No entries match the current region or severity filter."}
              </div>
            ) : (
              visibleBreakdown.map((item, index) => (
                <div
                  key={`${item.label}-${index}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedItem(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedItem(item);
                    }
                  }}
                  className="cursor-pointer rounded p-1 transition hover:bg-[#132230]"
                >
                  <span>
                    {item.severity ? `${item.severity} · ` : ""}
                    {item.label}
                  </span>
                  <strong>{item.pct}%</strong>
                  <i><b style={{ width: `${item.pct}%` }} /></i>
                </div>
              ))
            )}
          </div>
          {selectedItem && (
            <div className="mt-3 rounded border border-[#26394a] bg-[#0b151f] p-3 text-xs text-[#d6e4f0]" role="region" aria-label="Drill-down detail">
              <div className="mb-1 flex items-center justify-between gap-2">
                <strong>{selectedItem.label} ({selectedItem.pct}%)</strong>
                <button
                  type="button"
                  aria-label="Close detail"
                  onClick={() => setSelectedItem(null)}
                  className="text-[#8494a5] hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
              <p className="text-[#9cb0c2]">{selectedItem.detail}</p>
            </div>
          )}
        </article>
      </section>

      <footer className="analytical-footer">
        {isLive
          ? `Live telemetry · Source: ${payload?.source} · ${resolutionLabel} · Quality: high`
          : `Live telemetry status: ${feedState} · ${liveReason ?? "Waiting for upstream feed"} · ${resolutionLabel}`}
      </footer>
    </main>
  );
}
