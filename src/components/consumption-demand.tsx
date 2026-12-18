"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  buildYAxisTicks,
  computeCurveBounds,
  formatPowerAxisTick,
} from "@/lib/chart-axis";
import {
  aggregateNumericSeries,
  buildSvgCurvePath,
  diffIsoDays,
  pickAxisTicks,
  type BucketResolution,
} from "@/lib/time-granularity";
import {
  AnalyticalFilterBar,
  useAnalyticalFilters,
} from "./analytical-filter-bar";

const COUNTRIES = [
  "Nordic & Baltic",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

interface EntsoeLoadPoint {
  timestamp: string;
  value: number;
}

type ConsumptionWidgetId =
  | "kpi-avg"
  | "kpi-peak"
  | "kpi-min"
  | "kpi-swing"
  | "ind-latest"
  | "ind-start"
  | "ind-avg";

function buildLoadSvg(points: Array<{ label: string; value: number }>) {
  if (points.length === 0) {
    return { path: "", ticks: ["Syncing", "live", "series"], minVal: 0, maxVal: 100 };
  }
  const vals = points.map((p) => p.value);
  const bounds = computeCurveBounds(vals);
  return {
    path: buildSvgCurvePath(vals, {
      width: 800,
      height: 188,
      padY: 38,
      min: bounds.min,
      max: bounds.max,
    }),
    ticks: pickAxisTicks(points.map((p) => p.label), 5),
    minVal: bounds.min,
    maxVal: bounds.max,
  };
}

export function ConsumptionDemand() {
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

  const [livePoints, setLivePoints] = useState<EntsoeLoadPoint[] | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>("Statnett & Energy-Charts");
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [liveReason, setLiveReason] = useState<string | null>(null);
  const [unit, setUnit] = useState<"MW" | "GW">("MW");
  const [selectedWidget, setSelectedWidget] = useState<ConsumptionWidgetId | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      country,
      dataset: "load",
      range,
      granularity,
      startDate,
      endDate,
    });
    fetch(`/api/energy/entsoe?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!active || controller.signal.aborted) return;
        if (
          response.ok &&
          body?.status === "ok" &&
          body?.dataStatus === "live" &&
          Array.isArray(body.data) &&
          body.data.length > 0
        ) {
          setLivePoints(body.data);
          setSourceLabel(typeof body.source === "string" ? body.source : "Statnett & Energy-Charts");
          setFeedState("live");
          setLiveReason(null);
        } else {
          setLivePoints(null);
          setFeedState("unavailable");
          setLiveReason(typeof body?.reason === "string" ? body.reason : "Live load telemetry unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setLivePoints(null);
          setFeedState("unavailable");
          setLiveReason("Live load telemetry unavailable");
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [country, range, granularity, startDate, endDate]);

  const bucketResolution: BucketResolution =
    range === "1H" && granularity === "hourly" ? "15m" : granularity;
  const spanDays = useMemo(() => {
    if (range === "7D") return 7;
    if (range === "30D") return 30;
    if (range === "6M" || granularity === "monthly") return 180;
    if (range === "Custom") return Math.max(1, diffIsoDays(startDate, endDate));
    return 1;
  }, [endDate, granularity, range, startDate]);

  const stats = useMemo(() => {
    if (!livePoints || livePoints.length === 0) return null;
    const bucketed = aggregateNumericSeries(
      livePoints.filter((p) => Number.isFinite(p.value) && p.value > 0),
      bucketResolution,
      { spanDays },
    );
    if (bucketed.length === 0) return null;
    const vals = bucketed.map((p) => p.value);
    const average = Math.round(vals.reduce((sum, v) => sum + v, 0) / vals.length);
    const peak = Math.round(Math.max(...vals));
    const min = Math.round(Math.min(...vals));
    const peakBucket = bucketed.reduce((best, b) => (b.value > best.value ? b : best), bucketed[0]);
    const minBucket = bucketed.reduce((best, b) => (b.value < best.value ? b : best), bucketed[0]);
    const latest = Math.round(vals[vals.length - 1]);
    const first = Math.round(vals[0]);
    const periodDeltaPct = first > 0 ? Number((((latest - first) / first) * 100).toFixed(1)) : 0;
    const vsAvgPct = average > 0 ? Number((((latest - average) / average) * 100).toFixed(1)) : 0;
    const swingPct = average > 0 ? Number((((peak - min) / average) * 100).toFixed(1)) : 0;
    const loadFactorPct = peak > 0 ? Number(((average / peak) * 100).toFixed(1)) : 0;
    return {
      average,
      peak,
      min,
      peakLabel: peakBucket.label,
      minLabel: minBucket.label,
      swingMw: Math.max(0, peak - min),
      loadFactorPct,
      latest,
      periodDeltaPct,
      vsAvgPct,
      swingPct,
      bucketed,
    };
  }, [bucketResolution, livePoints, spanDays]);

  const chart = useMemo(() => buildLoadSvg(stats?.bucketed ?? []), [stats]);
  const yTicks = useMemo(() => {
    if (!stats || stats.bucketed.length === 0) return ["—", "—", "—", "—"];
    const span = Math.max(1, chart.maxVal - chart.minVal);
    return buildYAxisTicks(chart.minVal, chart.maxVal, 4, (val) =>
      formatPowerAxisTick(val, unit, span),
    );
  }, [chart.maxVal, chart.minVal, stats, unit]);
  const resolutionLabel = `${granularity.charAt(0).toUpperCase()}${granularity.slice(1)} · ${startDate} to ${endDate}`;
  const isLive = feedState === "live" && Boolean(stats);

  const toggleWidget = (id: ConsumptionWidgetId) => {
    setSelectedWidget((curr) => (curr === id ? null : id));
  };

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>DEMAND</p><h1>Consumption & Demand</h1></div>
        <AnalyticalFilterBar
          areaLabel="Country"
          areas={COUNTRIES}
          selectedArea={country}
          onAreaChange={(nextCountry) => {
            setFeedState("loading");
            setSelectedWidget(null);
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
          {resolutionLabel} · {isLive ? sourceLabel : (liveReason ?? "Fetching real-time demand profile")}
        </small>
      </div>
      <section className="analytical-kpis" aria-label="Interactive consumption KPIs">
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-avg" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-avg"}
          onClick={() => toggleWidget("kpi-avg")}
        >
          <span>Average demand</span>
          <strong>{stats ? `${stats.average.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-peak" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-peak"}
          onClick={() => toggleWidget("kpi-peak")}
        >
          <span>Peak demand</span>
          <strong>{stats ? `${stats.peak.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-min" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-min"}
          onClick={() => toggleWidget("kpi-min")}
        >
          <span>Minimum demand</span>
          <strong>{stats ? `${stats.min.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-swing" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-swing"}
          onClick={() => toggleWidget("kpi-swing")}
        >
          <span>{granularity === "hourly" ? "Diurnal range" : "Period range"}</span>
          <strong>{stats ? `${stats.swingPct}%` : "—%"}</strong>
        </button>
      </section>

      {selectedWidget && (
        <section className="analytical-insight-drawer tabular-nums" role="region" aria-label="Demand widget details">
          <div className="analytical-drawer-head">
            <div>
              <p>DEMAND INSIGHT · {country.toUpperCase()}</p>
              <h3>
                {selectedWidget === "kpi-avg" && "Mean Demand & Load Factor"}
                {selectedWidget === "kpi-peak" && "Peak Load Timing & Magnitude"}
                {selectedWidget === "kpi-min" && "Baseload Floor & Trough Window"}
                {selectedWidget === "kpi-swing" && "Ramp Spread & Flexibility Need"}
                {selectedWidget.startsWith("ind-") && "Live Demand Trajectory vs Baseline"}
              </h3>
            </div>
            <button
              type="button"
              className="inspector-close"
              aria-label="Close demand widget details"
              onClick={() => setSelectedWidget(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="analytical-drawer-grid">
            <div>
              <span>Peak / Trough window</span>
              <strong>
                {stats ? `${stats.peak.toLocaleString("en-US")} MW (${stats.peakLabel}) · ${stats.min.toLocaleString("en-US")} MW (${stats.minLabel})` : "—"}
              </strong>
              <small>Absolute MW spread: {stats ? `${stats.swingMw.toLocaleString("en-US")} MW` : "—"}</small>
            </div>
            <div>
              <span>System load factor</span>
              <strong>{stats ? `${stats.loadFactorPct}%` : "—"}</strong>
              <small>Ratio of average load ({stats?.average.toLocaleString("en-US") ?? "—"} MW) to peak demand.</small>
            </div>
            <div>
              <span>Spot price coupling</span>
              <strong>{stats ? `${stats.vsAvgPct >= 0 ? "+" : ""}${stats.vsAvgPct}% vs mean` : "—"}</strong>
              <small>
                <Link href="/dashboards/markets" className="text-[#8ec8f5] hover:underline">Compare with spot prices</Link> ·{" "}
                <Link href="/dashboards/generation" className="text-[#8ec8f5] hover:underline">Generation supply</Link>
              </small>
            </div>
          </div>
        </section>
      )}

      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header>
            <div><p>LOAD CURVE · {granularity.toUpperCase()}</p><h2>Consumption profile</h2></div>
            <button
              type="button"
              aria-label="Chart unit"
              onClick={() => setUnit((u) => (u === "MW" ? "GW" : "MW"))}
            >
              {unit} <ChevronDown size={14} />
            </button>
          </header>
          <div className="analytical-chart-frame">
            <div className="chart-y-axis tabular-nums" aria-label={`Demand axis (${unit})`}>
              <span className="chart-axis-title">Demand ({unit})</span>
              <div className="chart-axis-ticks">
                {yTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
            <div className="analytical-chart">
              <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label={`Consumption ${granularity} load curve`}>
                {chart.path && <path d={chart.path} fill="none" stroke="#78d6a3" strokeWidth="4" />}
              </svg>
              <div className="analytical-axis">
                {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
              </div>
            </div>
          </div>
        </article>
        <article className="analytical-panel">
          <header><div><p>TRENDS</p><h2>Demand indicators</h2></div></header>
          <div className="forecast-list">
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "ind-latest" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "ind-latest"}
              onClick={() => toggleWidget("ind-latest")}
            >
              <span>Latest demand</span>
              <strong>{stats ? `${stats.latest.toLocaleString("en-US")} MW` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "ind-start" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "ind-start"}
              onClick={() => toggleWidget("ind-start")}
            >
              <span>vs period start</span>
              <strong>{stats ? `${stats.periodDeltaPct >= 0 ? "+" : ""}${stats.periodDeltaPct}%` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "ind-avg" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "ind-avg"}
              onClick={() => toggleWidget("ind-avg")}
            >
              <span>vs period average</span>
              <strong>{stats ? `${stats.vsAvgPct >= 0 ? "+" : ""}${stats.vsAvgPct}%` : "—"}</strong>
            </button>
          </div>
        </article>
      </section>
      <footer className="analytical-footer">
        {isLive
          ? `Live consumption data · Source: ${sourceLabel} · ${resolutionLabel} · Quality: high · Unit: MW`
          : `Live telemetry status: ${feedState} · ${liveReason ?? "Waiting for upstream feed"} · ${resolutionLabel}`}
      </footer>
    </main>
  );
}
