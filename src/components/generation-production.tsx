"use client";

import { useEffect, useMemo, useState } from "react";
import { calculateRenewableShare } from "@/lib/energy-kpis";
import {
  AnalyticalFilterBar,
  getChartViewModel,
  useAnalyticalFilters,
} from "./analytical-filter-bar";

const DEFAULT_SOURCES = [
  ["Hydro", 42, "#4ba8d1"],
  ["Wind", 24, "#78c69a"],
  ["Nuclear", 18, "#a78bfa"],
  ["Thermal", 10, "#e2a84b"],
  ["Solar", 6, "#e8d76e"],
] as const;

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
  const [liveReason, setLiveReason] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const queryCountry = country === "Nordic & Baltic" ? "Sweden" : country;
    fetch(`/api/energy/entsoe?country=${encodeURIComponent(queryCountry)}&dataset=generation`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const body = await response.json();
        if (!active) return;
        if (
          response.ok &&
          body?.status === "ok" &&
          body?.dataStatus === "live" &&
          body?.source === "ENTSO-E Transparency Platform" &&
          Array.isArray(body.data) &&
          body.data.length > 0
        ) {
          setLivePoints(body.data);
          setLiveReason(null);
        } else {
          setLivePoints(null);
          setLiveReason(typeof body?.reason === "string" ? body.reason : "ENTSO-E unavailable");
        }
      })
      .catch(() => {
        if (active) {
          setLivePoints(null);
          setLiveReason("ENTSO-E unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, [country]);

  const scale =
    country === "Sweden"
      ? 0.21
      : country === "Norway"
        ? 0.19
        : country === "Denmark"
          ? 0.16
          : country === "Finland"
            ? 0.18
            : 1;

  const liveSummary = useMemo(() => {
    if (!livePoints || livePoints.length === 0) return null;
    const latestTs = livePoints.reduce((max, p) => (p.timestamp > max ? p.timestamp : max), livePoints[0].timestamp);
    const latestSlice = livePoints.filter((p) => p.timestamp === latestTs);
    const byType = new Map<string, number>();
    let total = 0;
    for (const p of latestSlice) {
      if (!Number.isFinite(p.value)) continue;
      total += p.value;
      byType.set(p.subcategory, (byType.get(p.subcategory) ?? 0) + p.value);
    }
    if (total <= 0) return null;
    const mix = Array.from(byType.entries())
      .map(([label, mw]) => [label, Math.round((mw / total) * 100), SOURCE_COLORS[label] ?? "#8494a5"] as const)
      .sort((a, b) => b[1] - a[1]);
    const renewableMw = (byType.get("Hydro") ?? 0) + (byType.get("Wind") ?? 0) + (byType.get("Solar") ?? 0);
    return {
      generation: Math.round(total),
      renewablePct: Math.round(calculateRenewableShare(renewableMw, total) ?? 0),
      mix,
    };
  }, [livePoints]);

  const values = useMemo(
    () => ({
      capacity: Math.round(63400 * scale),
      generation: liveSummary?.generation ?? Math.round(48240 * scale),
      factor: country === "Nordic & Baltic" ? 76 : 68,
      renewablePct: liveSummary?.renewablePct ?? 72,
    }),
    [country, liveSummary, scale],
  );
  const sources = liveSummary?.mix ?? DEFAULT_SOURCES;
  const isLive = Boolean(liveSummary);
  const chart = getChartViewModel(granularity, startDate, endDate);

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>GENERATION</p><h1>Generation & Production</h1></div>
        <AnalyticalFilterBar
          areaLabel="Country"
          areas={COUNTRIES}
          selectedArea={country}
          onAreaChange={setCountry}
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
      <div className="mock-banner">
        <span>{isLive ? "Live ENTSO-E" : "Mock dataset"}</span>
        <b>{country} · {range}</b>
        <small>
          {chart.resolutionLabel} · {isLive ? "ENTSO-E Transparency Platform (A75)" : (liveReason ?? "Illustrative generation")}
        </small>
      </div>
      <section className="analytical-kpis">
        <article><span>Total generation</span><strong>{values.generation.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></article>
        <article><span>Installed capacity</span><strong>{values.capacity.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></article>
        <article><span>Capacity factor</span><strong>{values.factor}%</strong></article>
        <article><span>Renewable share</span><strong>{values.renewablePct}%</strong></article>
      </section>
      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header><div><p>PRODUCTION · {granularity.toUpperCase()}</p><h2>Generation curve & source mix</h2></div></header>
          <div className="analytical-chart">
            <svg viewBox="0 0 800 220" role="img" aria-label={`Generation ${granularity} trend`}>
              <path d={chart.primaryPath} fill="none" stroke="#4ba8d1" strokeWidth="4" />
              <path d={chart.secondaryPath} fill="none" stroke="#78c69a" strokeWidth="3" strokeDasharray="7 6" />
            </svg>
            <div className="analytical-axis">
              {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
            </div>
          </div>
          <div className="source-bars">{sources.map(([label, value, color]) => <div key={label}><span>{label}</span><i><b style={{ width: `${Math.min(100, value * 2)}%`, background: color }} /></i><strong>{value}%</strong></div>)}</div>
        </article>
        <article className="analytical-panel"><header><div><p>FORECAST</p><h2>Actual vs forecast</h2></div></header><div className="forecast-list"><div><span>Actual</span><strong>{values.generation.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></div><div><span>Forecast</span><strong>{Math.round(values.generation * 1.018).toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></div><div><span>Forecast error</span><strong>−1.8%</strong></div></div></article>
      </section>
      <footer className="analytical-footer">
        {isLive
          ? `Live generation data · Source: ENTSO-E Transparency Platform · ${chart.resolutionLabel} · Quality: high · Unit: MW`
          : `Mock generation data · Source: internal demonstration dataset · ${chart.resolutionLabel} · Quality: low · Unit: MW`}
      </footer>
    </main>
  );
}
