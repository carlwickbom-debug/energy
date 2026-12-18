"use client";

import Link from "next/link";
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

interface HydroPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  source: string;
  city: string;
  latestDate: string;
  trendSubtitle?: string;
  trendTitle?: string;
  unitLabel?: "%" | "MW";
  minValue?: number;
  maxValue?: number;
  kpis: {
    reservoirFillPct: number;
    storedGwh: number;
    capacityGwh: number;
    hydroOutputMw: number;
    windOutputMw: number;
    weeklyChangePct: number;
    hydroSharePct: number;
  };
  precipitationMm: number | null;
  areas: Array<{
    code: string;
    label: string;
    fillPct: number;
    storedTwh: number;
    capacityTwh: number;
    changePct: number;
    date: string;
  }>;
  trendPath: string;
  ticks: string[];
}

type HydroWidgetId =
  | "kpi-fill"
  | "kpi-stored"
  | "kpi-output"
  | "kpi-delta"
  | `basin:${string}`
  | `status:${string}`;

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

  const [hydroData, setHydroData] = useState<HydroPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [powerUnit, setPowerUnit] = useState<"MW" | "GW">("MW");
  const [selectedWidget, setSelectedWidget] = useState<HydroWidgetId | null>(null);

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
    fetch(`/api/energy/hydro?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as HydroPayload | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.dataStatus === "live") {
          setHydroData(body);
          setFeedState("live");
        } else {
          setHydroData(null);
          setFeedState("unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setHydroData(null);
          setFeedState("unavailable");
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [country, range, granularity, startDate, endDate]);

  const resolutionLabel = `${granularity.charAt(0).toUpperCase()}${granularity.slice(1)} · ${startDate} to ${endDate}`;
  const isLive = feedState === "live" && Boolean(hydroData);

  const hydroUnitLabel =
    hydroData?.unitLabel === "MW" ? powerUnit : (hydroData?.unitLabel ?? "%");

  const hydroYTicks = useMemo(() => {
    if (!hydroData || typeof hydroData.minValue !== "number" || typeof hydroData.maxValue !== "number") {
      return hydroUnitLabel === "%" ? ["100%", "67%", "33%", "0%"] : ["—", "—", "—", "—"];
    }
    const min = hydroData.minValue;
    const max = hydroData.maxValue;
    const span = Math.max(1, max - min);
    if (hydroUnitLabel === "%") {
      return buildYAxisTicks(min, max, 4, formatPercentAxisTick);
    }
    return buildYAxisTicks(min, max, 4, (val) =>
      formatPowerAxisTick(val, hydroUnitLabel, span),
    );
  }, [hydroData, hydroUnitLabel]);

  const hydroYAxisTitle =
    hydroUnitLabel === "%" ? "Fill (%)" : `Hydro (${hydroUnitLabel})`;

  const toggleWidget = (id: HydroWidgetId) => {
    setSelectedWidget((curr) => (curr === id ? null : id));
  };

  const selectedBasin =
    selectedWidget?.startsWith("basin:") && hydroData
      ? hydroData.areas.find((b) => b.code === selectedWidget.slice(6)) ?? null
      : null;

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>HYDROLOGY</p><h1>Hydro & Storage</h1></div>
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
        <span>{isLive ? "Live NVE & Statnett" : feedState === "unavailable" ? "Source unavailable" : "Syncing live feed…"}</span>
        <b>{country} · {range}</b>
        <small>
          {resolutionLabel} · {isLive ? `NVE Week ${hydroData?.latestDate} · Open-Meteo inflow` : "Fetching NVE reservoir statistics"}
        </small>
      </div>
      <section className="analytical-kpis" aria-label="Interactive hydrology KPIs">
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-fill" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-fill"}
          onClick={() => toggleWidget("kpi-fill")}
        >
          <span>NVE reservoir fill</span>
          <strong>{hydroData ? `${hydroData.kpis.reservoirFillPct.toFixed(1)}%` : "—%"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-stored" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-stored"}
          onClick={() => toggleWidget("kpi-stored")}
        >
          <span>Stored hydro energy</span>
          <strong>{hydroData ? `${hydroData.kpis.storedGwh.toLocaleString("en-US")} GWh` : "— GWh"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-output" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-output"}
          onClick={() => toggleWidget("kpi-output")}
        >
          <span>Live hydro output ({country === "Nordic & Baltic" ? "Nordic" : country})</span>
          <strong>{hydroData ? `${hydroData.kpis.hydroOutputMw.toLocaleString("en-US")} MW` : "— MW"}</strong>
        </button>
        <button
          type="button"
          className={`analytical-kpi-btn${selectedWidget === "kpi-delta" ? " is-selected" : ""}`}
          aria-pressed={selectedWidget === "kpi-delta"}
          onClick={() => toggleWidget("kpi-delta")}
        >
          <span>Weekly reservoir delta</span>
          <strong>
            {hydroData
              ? `${hydroData.kpis.weeklyChangePct >= 0 ? "+" : ""}${hydroData.kpis.weeklyChangePct.toFixed(1)} pp`
              : "— pp"}
          </strong>
        </button>
      </section>

      {selectedWidget && hydroData && (
        <section className="analytical-insight-drawer tabular-nums" role="region" aria-label="Hydrology widget details">
          <div className="analytical-drawer-head">
            <div>
              <p>HYDROLOGY DETAIL · {country.toUpperCase()}</p>
              <h3>
                {selectedBasin
                  ? `${selectedBasin.label} Basin Storage Balance`
                  : "Nordic Hydro Reservoir Headroom & Inflow Balance"}
              </h3>
            </div>
            <button
              type="button"
              className="inspector-close"
              aria-label="Close hydrology widget details"
              onClick={() => setSelectedWidget(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="analytical-drawer-grid">
            {selectedBasin ? (
              <>
                <div>
                  <span>Stored vs basin capacity</span>
                  <strong>{selectedBasin.storedTwh} / {selectedBasin.capacityTwh} TWh</strong>
                  <small>Fill rate: {selectedBasin.fillPct.toFixed(1)}% · Remaining headroom: {(selectedBasin.capacityTwh - selectedBasin.storedTwh).toFixed(2)} TWh</small>
                </div>
                <div>
                  <span>Weekly change</span>
                  <strong>{selectedBasin.changePct >= 0 ? "+" : ""}{selectedBasin.changePct.toFixed(1)} pp</strong>
                  <small>Reported as of NVE snapshot {selectedBasin.date}</small>
                </div>
                <div>
                  <span>Zone price coupling</span>
                  <strong>{selectedBasin.code} Spot Market</strong>
                  <small>
                    <Link href="/dashboards/markets" className="text-[#8ec8f5] hover:underline">Open {selectedBasin.code} market prices</Link>
                  </small>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span>Unused reservoir headroom</span>
                  <strong>{Math.max(0, hydroData.kpis.capacityGwh - hydroData.kpis.storedGwh).toLocaleString("en-US")} GWh</strong>
                  <small>Out of {hydroData.kpis.capacityGwh.toLocaleString("en-US")} GWh total NVE capacity.</small>
                </div>
                <div>
                  <span>Hydro + Wind live synergy</span>
                  <strong>{(hydroData.kpis.hydroOutputMw + hydroData.kpis.windOutputMw).toLocaleString("en-US")} MW</strong>
                  <small>Hydro {hydroData.kpis.hydroSharePct}% of total regional generation.</small>
                </div>
                <div>
                  <span>Inflow weather driver</span>
                  <strong>
                    {hydroData.precipitationMm !== null ? `${hydroData.precipitationMm.toFixed(1)} mm/h (${hydroData.city})` : "Monitoring"}
                  </strong>
                  <small>
                    <Link href="/dashboards/weather" className="text-[#8ec8f5] hover:underline">Open hydrological rainfall forecast</Link>
                  </small>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header>
            <div>
              <p>{hydroData?.trendSubtitle ?? "RESERVOIRS · 24-WEEK NVE SERIES"}</p>
              <h2>{hydroData?.trendTitle ?? "Reservoir fill trend"}</h2>
            </div>
            {hydroData?.unitLabel === "MW" && (
              <button
                type="button"
                aria-label="Chart unit"
                onClick={() => setPowerUnit((u) => (u === "MW" ? "GW" : "MW"))}
              >
                {powerUnit} <ChevronDown size={14} />
              </button>
            )}
          </header>
          <div className="analytical-chart-frame">
            <div className="chart-y-axis tabular-nums" aria-label={hydroYAxisTitle}>
              <span className="chart-axis-title">{hydroYAxisTitle}</span>
              <div className="chart-axis-ticks">
                {hydroYTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
            <div className="analytical-chart">
              <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label={`Reservoir ${granularity} fill trend`}>
                {hydroData?.trendPath && <path d={hydroData.trendPath} fill="none" stroke="#55a9d6" strokeWidth="4" />}
              </svg>
              <div className="analytical-axis">
                {(hydroData?.ticks ?? ["Syncing", "NVE", "history"]).map((tick, index) => (
                  <span key={`${tick}-${index}`}>{tick}</span>
                ))}
              </div>
            </div>
          </div>
          {hydroData?.areas && hydroData.areas.length > 0 && (
            <div className="source-bars">
              {hydroData.areas.map((basin) => (
                <button
                  key={basin.code}
                  type="button"
                  className={`clickable-bar-row${selectedWidget === `basin:${basin.code}` ? " is-selected" : ""}`}
                  aria-pressed={selectedWidget === `basin:${basin.code}`}
                  onClick={() => toggleWidget(`basin:${basin.code}`)}
                >
                  <span>{basin.label} ({basin.storedTwh} TWh)</span>
                  <i><b style={{ width: `${Math.min(100, basin.fillPct)}%`, background: "#55a9d6" }} /></i>
                  <strong>{basin.fillPct.toFixed(1)}%</strong>
                </button>
              ))}
            </div>
          )}
        </article>
        <article className="analytical-panel">
          <header><div><p>STORAGE</p><h2>Hydrology status</h2></div></header>
          <div className="forecast-list">
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "status:share" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "status:share"}
              onClick={() => toggleWidget("status:share")}
            >
              <span>Hydro share of generation</span>
              <strong>{hydroData ? `${hydroData.kpis.hydroSharePct}%` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "status:cap" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "status:cap"}
              onClick={() => toggleWidget("status:cap")}
            >
              <span>Total NVE capacity</span>
              <strong>{hydroData ? `${(hydroData.kpis.capacityGwh / 1000).toFixed(1)} TWh` : "—"}</strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "status:change" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "status:change"}
              onClick={() => toggleWidget("status:change")}
            >
              <span>Weekly fill change</span>
              <strong>
                {hydroData
                  ? `${hydroData.kpis.weeklyChangePct >= 0 ? "+" : ""}${hydroData.kpis.weeklyChangePct.toFixed(1)}%`
                  : "—"}
              </strong>
            </button>
            <button
              type="button"
              className={`clickable-stat-row${selectedWidget === "status:precip" ? " is-selected" : ""}`}
              aria-pressed={selectedWidget === "status:precip"}
              onClick={() => toggleWidget("status:precip")}
            >
              <span>Live inflow precipitation ({hydroData?.city ?? "Oslo"})</span>
              <strong>
                {hydroData?.precipitationMm !== null && hydroData?.precipitationMm !== undefined
                  ? `${hydroData.precipitationMm.toFixed(1)} mm/h`
                  : "—"}
              </strong>
            </button>
          </div>
        </article>
      </section>
      <footer className="analytical-footer">
        {isLive
          ? `Live hydro telemetry · Source: ${hydroData?.source} · ${resolutionLabel} · Quality: high · Unit: GWh/MW`
          : `Live hydro telemetry status: ${feedState} · ${resolutionLabel}`}
      </footer>
    </main>
  );
}
