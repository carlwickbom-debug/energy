"use client";

import { useEffect, useState } from "react";
import {
  AnalyticalFilterBar,
  getChartViewModel,
  useAnalyticalFilters,
} from "./analytical-filter-bar";

const COUNTRIES = [
  "Nordic & Baltic",
  "Norway",
  "Sweden",
  "Finland",
  "Denmark",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

const CAPITAL_FOR_COUNTRY: Record<string, string> = {
  "Nordic & Baltic": "Oslo",
  Norway: "Oslo",
  Sweden: "Stockholm",
  Finland: "Helsinki",
  Denmark: "Copenhagen",
  Estonia: "Tallinn",
  Latvia: "Riga",
  Lithuania: "Vilnius",
};

const BASIN_STORAGE = [
  { name: "NO1–NO5 Fjords", country: "Norway", fillPct: 74, storedGwh: "62,400 GWh" },
  { name: "SE1–SE2 Northern Basins", country: "Sweden", fillPct: 71, storedGwh: "26,800 GWh" },
  { name: "Kemijoki & Oulujoki", country: "Finland", fillPct: 68, storedGwh: "3,950 GWh" },
  { name: "Daugava Cascade", country: "Latvia", fillPct: 64, storedGwh: "1,120 GWh" },
] as const;

export function HydroStorage() {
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

  const [livePrecipMm, setLivePrecipMm] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const city = CAPITAL_FOR_COUNTRY[country] ?? "Oslo";
    fetch(`/api/weather/forecast?location=${encodeURIComponent(city)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!active || body?.dataStatus !== "live" || !Array.isArray(body?.data)) return;
        const precip = body.data.find((p: { subcategory?: string; value?: number }) => p.subcategory === "precipitation");
        if (typeof precip?.value === "number" && Number.isFinite(precip.value)) {
          setLivePrecipMm(precip.value);
        }
      })
      .catch(() => {
        if (active) setLivePrecipMm(null);
      });
    return () => {
      active = false;
    };
  }, [country]);

  const scale =
    country === "Norway"
      ? 0.31
      : country === "Sweden"
        ? 0.29
        : country === "Finland"
          ? 0.18
          : country === "Denmark"
            ? 0.06
            : 1;
  const chart = getChartViewModel(granularity, startDate, endDate);
  const visibleBasins = BASIN_STORAGE.filter(
    (basin) => country === "Nordic & Baltic" || basin.country === country,
  );

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>HYDROLOGY</p><h1>Hydro & Storage</h1></div>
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
        <span>Mock dataset</span>
        <b>{country} · {range}</b>
        <small>{chart.resolutionLabel} · Illustrative reservoirs</small>
      </div>
      <section className="analytical-kpis">
        <article><span>Reservoir fill</span><strong>{Math.round(68 * scale + 21)}%</strong></article>
        <article><span>Stored energy</span><strong>{Math.round(184000 * scale).toLocaleString()} GWh</strong></article>
        <article><span>Hydro output</span><strong>{Math.round(12600 * scale).toLocaleString()} MW</strong></article>
        <article><span>Pumped storage</span><strong>{Math.round(3200 * scale).toLocaleString()} MW</strong></article>
      </section>
      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header><div><p>RESERVOIRS · {granularity.toUpperCase()}</p><h2>Reservoir fill trend</h2></div></header>
          <div className="analytical-chart">
            <svg viewBox="0 0 800 220" role="img" aria-label={`Reservoir ${granularity} fill trend`}>
              <path d={chart.primaryPath} fill="none" stroke="#55a9d6" strokeWidth="4" />
            </svg>
            <div className="analytical-axis">
              {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
            </div>
          </div>
          {visibleBasins.length > 0 && (
            <div className="source-bars">
              {visibleBasins.map((basin) => (
                <div key={basin.name}>
                  <span>{basin.name}</span>
                  <i><b style={{ width: `${basin.fillPct}%`, background: "#55a9d6" }} /></i>
                  <strong>{basin.fillPct}%</strong>
                </div>
              ))}
            </div>
          )}
        </article>
        <article className="analytical-panel">
          <header><div><p>STORAGE</p><h2>Storage status</h2></div></header>
          <div className="forecast-list">
            <div><span>Hydrological status</span><strong>Normal</strong></div>
            <div><span>vs seasonal average</span><strong>+3.8%</strong></div>
            <div><span>Battery utilization</span><strong>{Math.round(42 * scale)}%</strong></div>
            <div>
              <span>Live inflow precipitation ({CAPITAL_FOR_COUNTRY[country] ?? "Oslo"})</span>
              <strong>{livePrecipMm !== null ? `${livePrecipMm.toFixed(1)} mm/h` : "Unavailable"}</strong>
            </div>
          </div>
        </article>
      </section>
      <footer className="analytical-footer">
        Mock hydro/storage data · Source: internal demonstration dataset · Inflow weather: Open-Meteo (CC BY 4.0) · {chart.resolutionLabel} · Quality: low · Unit: GWh/MW
      </footer>
    </main>
  );
}
