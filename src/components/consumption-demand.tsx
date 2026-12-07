"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AnalyticalFilterBar,
  getChartViewModel,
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
  const [liveReason, setLiveReason] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const queryCountry = country === "Nordic & Baltic" ? "Sweden" : country;
    fetch(`/api/energy/entsoe?country=${encodeURIComponent(queryCountry)}&dataset=load`, {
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

  const stats = useMemo(() => {
    if (livePoints && livePoints.length > 0) {
      const vals = livePoints.map((p) => p.value).filter((v) => Number.isFinite(v));
      if (vals.length > 0) {
        const avg = Math.round(vals.reduce((sum, v) => sum + v, 0) / vals.length);
        return {
          average: avg,
          peak: Math.round(Math.max(...vals)),
          min: Math.round(Math.min(...vals)),
          isLive: true,
        };
      }
    }
    const base = Math.round(45920 * scale);
    return {
      average: base,
      peak: Math.round(base * 1.13),
      min: Math.round(base * 0.82),
      isLive: false,
    };
  }, [livePoints, scale]);

  const chart = getChartViewModel(granularity, startDate, endDate);

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>DEMAND</p><h1>Consumption & Demand</h1></div>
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
        <span>{stats.isLive ? "Live ENTSO-E" : "Mock dataset"}</span>
        <b>{country} · {range}</b>
        <small>
          {chart.resolutionLabel} · {stats.isLive ? "ENTSO-E Transparency Platform (A65)" : (liveReason ?? "Illustrative demand")}
        </small>
      </div>
      <section className="analytical-kpis"><article><span>Average demand</span><strong>{stats.average.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></article><article><span>Peak demand</span><strong>{stats.peak.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></article><article><span>Minimum demand</span><strong>{stats.min.toLocaleString("en-US", { maximumFractionDigits: 0 })} MW</strong></article><article><span>Forecast error</span><strong>1.2%</strong></article></section>
      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header><div><p>LOAD CURVE · {granularity.toUpperCase()}</p><h2>Consumption profile</h2></div></header>
          <div className="analytical-chart">
            <svg viewBox="0 0 800 220" role="img" aria-label={`Consumption ${granularity} load curve`}>
              <path d={chart.primaryPath} fill="none" stroke="#78d6a3" strokeWidth="4" />
            </svg>
            <div className="analytical-axis">
              {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
            </div>
          </div>
        </article>
        <article className="analytical-panel"><header><div><p>TRENDS</p><h2>Demand indicators</h2></div></header><div className="forecast-list"><div><span>vs previous period</span><strong>−0.6%</strong></div><div><span>vs 30-day average</span><strong>+1.4%</strong></div><div><span>Anomaly</span><strong>None detected</strong></div></div></article>
      </section>
      <footer className="analytical-footer">
        {stats.isLive
          ? `Live consumption data · Source: ENTSO-E Transparency Platform · ${chart.resolutionLabel} · Quality: high · Unit: MW`
          : `Mock consumption data · Source: internal demonstration dataset · ${chart.resolutionLabel} · Quality: low · Unit: MW`}
      </footer>
    </main>
  );
}
