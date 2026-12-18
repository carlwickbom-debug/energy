"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  buildYAxisTicks,
  computeCurveBounds,
  formatPowerAxisTick,
} from "@/lib/chart-axis";
import { calculateRenewableShare } from "@/lib/energy-kpis";
import {
  buildGenerationSourceDeepDive,
  type GenerationDetailsPayload,
} from "@/lib/generation-analytics";
import {
  aggregateGroupedSeries,
  buildSvgCurvePath,
  diffIsoDays,
  pickAxisTicks,
  type BucketResolution,
} from "@/lib/time-granularity";
import {
  AnalyticalFilterBar,
  useAnalyticalFilters,
} from "./analytical-filter-bar";
import { GenerationSourceDetail } from "./generation-source-detail";

const SOURCE_COLORS: Record<string, string> = {
  Hydro: "#4ba8d1",
  Wind: "#78c69a",
  Nuclear: "#a78bfa",
  Thermal: "#e2a84b",
  Solar: "#e8d76e",
  Biomass: "#66bb6a",
  Other: "#8494a5",
};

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

interface EntsoePoint {
  timestamp: string;
  subcategory: string;
  value: number;
  status: string;
  source: string;
}

type GenerationWidgetId =
  | "kpi-total"
  | "kpi-capacity"
  | "kpi-factor"
  | "kpi-renewable"
  | `fuel:${string}`
  | `telemetry:${string}`;

function buildTrendSvg(
  points: Array<{ label: string; totalMw: number; renewableMw: number; fuelMw?: number | null }>,
  hasFuelOverlay: boolean,
) {
  if (points.length === 0) {
    return {
      primaryPath: "",
      secondaryPath: "",
      fuelPath: "",
      ticks: ["Syncing", "live", "series"],
      minVal: 0,
      maxVal: 100,
    };
  }
  const allVals = points.flatMap((p) =>
    hasFuelOverlay && typeof p.fuelMw === "number"
      ? [p.totalMw, p.renewableMw, p.fuelMw]
      : [p.totalMw, p.renewableMw],
  );
  const bounds = computeCurveBounds(allVals, { floorZero: true });
  return {
    primaryPath: buildSvgCurvePath(
      points.map((p) => p.totalMw),
      { width: 800, height: 190, padY: 34, min: bounds.min, max: bounds.max },
    ),
    secondaryPath: buildSvgCurvePath(
      points.map((p) => p.renewableMw),
      { width: 800, height: 190, padY: 34, min: bounds.min, max: bounds.max },
    ),
    fuelPath: hasFuelOverlay
      ? buildSvgCurvePath(
          points.map((p) => p.fuelMw ?? 0),
          { width: 800, height: 190, padY: 34, min: bounds.min, max: bounds.max },
        )
      : "",
    ticks: pickAxisTicks(points.map((p) => p.label), 5),
    minVal: bounds.min,
    maxVal: bounds.max,
  };
}

export function GenerationProduction() {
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

  const [livePoints, setLivePoints] = useState<EntsoePoint[] | null>(null);
  const [liveDetails, setLiveDetails] = useState<GenerationDetailsPayload | null>(null);
  const [installedCapacityMw, setInstalledCapacityMw] = useState<number | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>("Statnett & Energy-Charts");
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [liveReason, setLiveReason] = useState<string | null>(null);
  const [unit, setUnit] = useState<"MW" | "GW">("MW");
  const [selectedWidget, setSelectedWidget] = useState<GenerationWidgetId | null>(null);

  useEffect(() => {
    const syncSourceFromUrl = () => {
      const sourceParam = new URLSearchParams(window.location.search).get("source")?.trim();
      if (sourceParam) {
        setSelectedWidget(`fuel:${sourceParam}`);
      }
    };
    syncSourceFromUrl();
    window.addEventListener("popstate", syncSourceFromUrl);
    return () => window.removeEventListener("popstate", syncSourceFromUrl);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({
      country,
      dataset: "generation",
      range,
      granularity,
      startDate,
      endDate,
      includeDetails: "1",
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
          setLiveDetails(body.details ?? null);
          setInstalledCapacityMw(
            typeof body.installedCapacityMw === "number" && body.installedCapacityMw > 0
              ? body.installedCapacityMw
              : null,
          );
          setSourceLabel(typeof body.source === "string" ? body.source : "Nordic Live TSO Feeds");
          setFeedState("live");
          setLiveReason(null);
        } else {
          setLivePoints(null);
          setLiveDetails(null);
          setInstalledCapacityMw(null);
          setFeedState("unavailable");
          setLiveReason(typeof body?.reason === "string" ? body.reason : "Live generation feed unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setLivePoints(null);
          setLiveDetails(null);
          setInstalledCapacityMw(null);
          setFeedState("unavailable");
          setLiveReason("Live generation feed unavailable");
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

  const liveSummary = useMemo(() => {
    if (!livePoints || livePoints.length === 0) return null;

    const bucketed = aggregateGroupedSeries(
      livePoints
        .filter((p) => Number.isFinite(p.value) && p.value > 0)
        .map((p) => ({ timestamp: p.timestamp, group: p.subcategory, value: p.value })),
      bucketResolution,
      { spanDays },
    );
    if (bucketed.length === 0) return null;

    const series = bucketed.map((bucket) => {
      const renewableMw =
        (bucket.groups.Hydro ?? 0) +
        (bucket.groups.Wind ?? 0) +
        (bucket.groups.Solar ?? 0);
      return {
        label: bucket.label,
        totalMw: Math.round(bucket.total),
        renewableMw: Math.round(renewableMw),
        groups: bucket.groups,
      };
    });

    const latestBucket = bucketed[bucketed.length - 1];
    const total = latestBucket.total;
    if (total <= 0) return null;

    const usePeriodAvg = bucketResolution === "daily" || bucketResolution === "monthly";
    const mixTotals = new Map<string, number>();
    const targetBuckets = usePeriodAvg ? bucketed : [latestBucket];
    for (const b of targetBuckets) {
      for (const [label, mw] of Object.entries(b.groups)) {
        mixTotals.set(label, (mixTotals.get(label) ?? 0) + mw);
      }
    }
    const mixSum = Array.from(mixTotals.values()).reduce((s, v) => s + v, 0) || total;

    const mix = Array.from(mixTotals.entries())
      .map(([label, mw]) => {
        const avgMw = Math.round(mw / targetBuckets.length);
        return {
          label,
          pct: Math.round((mw / mixSum) * 100),
          mw: avgMw,
          color: SOURCE_COLORS[label] ?? "#8494a5",
        };
      })
      .sort((a, b) => b.pct - a.pct);

    const renewableSum =
      (mixTotals.get("Hydro") ?? 0) + (mixTotals.get("Wind") ?? 0) + (mixTotals.get("Solar") ?? 0);
    const trailingAvgMw = Math.round(series.reduce((s, item) => s + item.totalMw, 0) / series.length);
    const peakMw = Math.max(...series.map((s) => s.totalMw));
    const minMw = Math.min(...series.map((s) => s.totalMw));
    const activeGen = usePeriodAvg ? trailingAvgMw : Math.round(total);
    const spreadPct = trailingAvgMw > 0 ? Number((((total - trailingAvgMw) / trailingAvgMw) * 100).toFixed(1)) : 0;

    return {
      generation: activeGen,
      latestGeneration: Math.round(total),
      renewablePct: Math.round(calculateRenewableShare(renewableSum, mixSum) ?? 0),
      renewableMw: Math.round(renewableSum / targetBuckets.length),
      mix,
      series,
      trailingAvgMw,
      peakMw,
      minMw,
      spreadPct,
      isPeriodAvg: usePeriodAvg,
    };
  }, [bucketResolution, livePoints, spanDays]);

  const selectedFuelItem = useMemo(() => {
    if (!selectedWidget?.startsWith("fuel:") || !liveSummary) return null;
    const requested = selectedWidget.slice(5).trim().toLowerCase();
    return (
      liveSummary.mix.find((m) => m.label.toLowerCase() === requested) ??
      liveSummary.mix.find((m) => m.label.toLowerCase().includes(requested)) ??
      null
    );
  }, [liveSummary, selectedWidget]);

  const selectedFuelDetail = useMemo(() => {
    if (!selectedFuelItem || !liveSummary) return null;
    return buildGenerationSourceDeepDive({
      fuelLabel: selectedFuelItem.label,
      country,
      color: selectedFuelItem.color,
      spanDays,
      series: liveSummary.series,
      totalMixPct: selectedFuelItem.pct,
      activeFuelMw: selectedFuelItem.mw,
      details: liveDetails,
    });
  }, [country, liveDetails, liveSummary, selectedFuelItem, spanDays]);

  const chartSeries = useMemo(() => {
    if (!liveSummary) return [];
    const targetLabel = selectedFuelItem?.label ?? null;
    return liveSummary.series.map((pt) => ({
      label: pt.label,
      totalMw: pt.totalMw,
      renewableMw: pt.renewableMw,
      fuelMw: targetLabel ? Math.round(pt.groups[targetLabel] ?? 0) : null,
    }));
  }, [liveSummary, selectedFuelItem]);

  const chart = useMemo(
    () => buildTrendSvg(chartSeries, Boolean(selectedFuelItem)),
    [chartSeries, selectedFuelItem],
  );
  const yTicks = useMemo(() => {
    if (!liveSummary || chartSeries.length === 0) return ["—", "—", "—", "—"];
    const span = Math.max(1, chart.maxVal - chart.minVal);
    return buildYAxisTicks(chart.minVal, chart.maxVal, 4, (val) =>
      formatPowerAxisTick(val, unit, span),
    );
  }, [chart.maxVal, chart.minVal, chartSeries.length, liveSummary, unit]);
  const resolutionLabel = `${granularity.charAt(0).toUpperCase()}${granularity.slice(1)} · ${startDate} to ${endDate}`;
  const isLive = feedState === "live" && Boolean(liveSummary);
  const capacityFactor =
    liveSummary && installedCapacityMw && installedCapacityMw > 0
      ? Math.min(100, Math.round((liveSummary.generation / installedCapacityMw) * 100))
      : null;

  const toggleWidget = (id: GenerationWidgetId) => {
    setSelectedWidget((curr) => (curr === id ? null : id));
  };

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>GENERATION</p><h1>Generation & Production</h1></div>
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
          {resolutionLabel} · {isLive ? sourceLabel : (liveReason ?? "Fetching real-time Nordic TSO output")}
        </small>
      </div>
      <section className="analytical-kpis" aria-label="Interactive generation KPIs">
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-total" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-total"}
          onClick={() => toggleWidget("kpi-total")}
        >
          <span>{liveSummary?.isPeriodAvg ? "Period avg generation" : "Total generation"}</span>
          <strong>{liveSummary ? `${liveSummary.generation.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-capacity" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-capacity"}
          onClick={() => toggleWidget("kpi-capacity")}
        >
          <span>Installed capacity</span>
          <strong>{installedCapacityMw ? `${installedCapacityMw.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-factor" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-factor"}
          onClick={() => toggleWidget("kpi-factor")}
        >
          <span>Capacity factor</span>
          <strong>{capacityFactor !== null ? `${capacityFactor}%` : "—%"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-renewable" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-renewable"}
          onClick={() => toggleWidget("kpi-renewable")}
        >
          <span>Renewable share</span>
          <strong>{liveSummary ? `${liveSummary.renewablePct}%` : "—%"}</strong>
        </button>
      </section>

      {liveSummary && liveSummary.mix.length > 0 && (
        <section className="gen-source-strip-wrap" aria-label="Energy source selector">
          <span className="gen-strip-caption">Explore energy type:</span>
          <div className="gen-source-strip" role="tablist" aria-label="Energy types">
            <button
              type="button"
              role="tab"
              aria-selected={!selectedFuelItem}
              className={`gen-source-tab${!selectedFuelItem ? " is-active" : ""}`}
              onClick={() => {
                if (selectedWidget?.startsWith("fuel:")) {
                  setSelectedWidget(null);
                }
              }}
            >
              All sources
            </button>
            {liveSummary.mix.map((item) => {
              const active = selectedFuelItem?.label === item.label;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`gen-source-tab${active ? " is-active" : ""}`}
                  onClick={() => toggleWidget(`fuel:${item.label}`)}
                >
                  <i style={{ background: item.color }} aria-hidden="true" />
                  <span>{item.label}</span>
                  <small>{item.pct}%</small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {selectedFuelDetail ? (
        <GenerationSourceDetail
          key={`${country}:${selectedFuelDetail.fuelLabel}`}
          detail={selectedFuelDetail}
          unit={unit}
          rangeLabel={`${range} · ${granularity}`}
          onSelectCountry={(nextCountry) => {
            if (COUNTRIES.includes(nextCountry as (typeof COUNTRIES)[number]) && nextCountry !== country) {
              setFeedState("loading");
              setCountry(nextCountry);
            }
          }}
          onClose={() => setSelectedWidget(null)}
        />
      ) : selectedWidget ? (
        <section className="analytical-insight-drawer tabular-nums" role="region" aria-label="Generation widget details">
          <div className="analytical-drawer-head">
            <div>
              <p>WIDGET INSIGHT · {country.toUpperCase()}</p>
              <h3>
                {selectedWidget === "kpi-total" && "Total & Period Generation Output"}
                {selectedWidget === "kpi-capacity" && "Installed Fleet Nameplate Capacity"}
                {selectedWidget === "kpi-factor" && "Fleet Utilization & Headroom"}
                {selectedWidget === "kpi-renewable" && "Renewable Generation Share"}
                {selectedWidget.startsWith("telemetry:") && "Period Output vs Baseline Comparison"}
              </h3>
            </div>
            <button
              type="button"
              className="inspector-close"
              aria-label="Close widget details"
              onClick={() => setSelectedWidget(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="analytical-drawer-grid">
            <div>
              <span>Active generation / peak</span>
              <strong>
                {liveSummary
                  ? `${liveSummary.generation.toLocaleString("en-US")} MW (Peak ${liveSummary.peakMw.toLocaleString("en-US")} MW)`
                  : "—"}
              </strong>
              <small>Window low: {liveSummary ? `${liveSummary.minMw.toLocaleString("en-US")} MW` : "—"}</small>
            </div>
            <div>
              <span>Renewable vs thermal headroom</span>
              <strong>
                {liveSummary ? `${liveSummary.renewableMw.toLocaleString("en-US")} MW clean (${liveSummary.renewablePct}%)` : "—"}
              </strong>
              <small>Hydro + Wind + Solar share across {country}.</small>
            </div>
            <div>
              <span>Spare dispatchable margin</span>
              <strong>
                {installedCapacityMw && liveSummary
                  ? `${Math.max(0, installedCapacityMw - liveSummary.generation).toLocaleString("en-US")} MW available`
                  : "—"}
              </strong>
              <small>
                <Link href="/dashboards/hydro" className="text-[#8ec8f5] hover:underline">Hydro reserves</Link> ·{" "}
                <Link href="/dashboards/weather" className="text-[#8ec8f5] hover:underline">Weather wind/solar forecast</Link>
              </small>
            </div>
          </div>
        </section>
      ) : null}

      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header>
            <div>
              <p>PRODUCTION · {granularity.toUpperCase()}</p>
              <h2>
                {selectedFuelItem
                  ? `${selectedFuelItem.label} output & total generation curve`
                  : "Generation curve & source mix"}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Chart unit"
              onClick={() => setUnit((u) => (u === "MW" ? "GW" : "MW"))}
            >
              {unit} <ChevronDown size={14} />
            </button>
          </header>
          <div className="analytical-chart-frame">
            <div className="chart-y-axis tabular-nums" aria-label={`Power axis (${unit})`}>
              <span className="chart-axis-title">Power ({unit})</span>
              <div className="chart-axis-ticks">
                {yTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
            <div className="analytical-chart">
              <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label={`Generation ${granularity} trend`}>
                {chart.primaryPath && <path d={chart.primaryPath} fill="none" stroke="#4ba8d1" strokeWidth="4" />}
                {chart.secondaryPath && <path d={chart.secondaryPath} fill="none" stroke="#78c69a" strokeWidth="3" strokeDasharray="7 6" />}
                {selectedFuelItem && chart.fuelPath && (
                  <path d={chart.fuelPath} fill="none" stroke={selectedFuelItem.color} strokeWidth="3" />
                )}
              </svg>
              <div className="analytical-axis">
                {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
              </div>
            </div>
          </div>
          <div className="chart-legend px-4 pt-1 pb-2">
            <span><i className="blue" /> Total generation</span>
            <span><i className="green" /> Renewable (Hydro + Wind + Solar)</span>
            {selectedFuelItem && (
              <span>
                <i style={{ background: selectedFuelItem.color }} /> {selectedFuelItem.label} ({selectedFuelItem.pct}%)
              </span>
            )}
          </div>
          <div className="source-bars">
            {liveSummary ? (
              liveSummary.mix.map((item) => {
                const isFuelSelected = selectedFuelItem?.label === item.label;
                return (
                  <button
                    key={item.label}
                    type="button"
                    className={`clickable-bar-row${isFuelSelected ? " is-selected" : ""}`}
                    aria-pressed={isFuelSelected}
                    onClick={() => toggleWidget(`fuel:${item.label}`)}
                  >
                    <span>{item.label}</span>
                    <i><b style={{ width: `${Math.min(100, item.pct * 2)}%`, background: item.color }} /></i>
                    <strong>{item.pct}%</strong>
                  </button>
                );
              })
            ) : (
              <div className="text-xs text-[#8494a5]">
                {feedState === "unavailable" ? "Generation mix unavailable." : "Loading live generation mix…"}
              </div>
            )}
          </div>
        </article>
        <article className="analytical-panel">
          <header><div><p>TELEMETRY</p><h2>Current vs period avg</h2></div></header>
          <div className="forecast-list">
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "telemetry:latest" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "telemetry:latest"}
              onClick={() => toggleWidget("telemetry:latest")}
            >
              <span>Latest generation</span>
              <strong>{liveSummary ? `${liveSummary.latestGeneration.toLocaleString("en-US")} MW` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "telemetry:avg" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "telemetry:avg"}
              onClick={() => toggleWidget("telemetry:avg")}
            >
              <span>Period average</span>
              <strong>{liveSummary ? `${liveSummary.trailingAvgMw.toLocaleString("en-US")} MW` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "telemetry:dev" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "telemetry:dev"}
              onClick={() => toggleWidget("telemetry:dev")}
            >
              <span>Deviation vs avg</span>
              <strong>{liveSummary ? `${liveSummary.spreadPct >= 0 ? "+" : ""}${liveSummary.spreadPct}%` : "—"}</strong>
            </button>
          </div>
        </article>
      </section>
      <footer className="analytical-footer">
        {isLive
          ? `Live generation data · Source: ${sourceLabel} · ${resolutionLabel} · Quality: high · Unit: MW`
          : `Live telemetry status: ${feedState} · ${liveReason ?? "Waiting for upstream feed"} · ${resolutionLabel}`}
      </footer>
    </main>
  );
}
