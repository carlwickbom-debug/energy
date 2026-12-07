"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  AnalyticalFilterBar,
  getChartViewModel,
  useAnalyticalFilters,
} from "./analytical-filter-bar";

function formatInteger(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

interface BreakdownEntry {
  label: string;
  pct: number;
  detail: string;
  severity?: "S1" | "S2" | "S3" | "S4";
  area?: string;
}

interface DomainProfile {
  kpis: (scale: number, country: string, liveFlowMw: number | null) => ReadonlyArray<readonly [string, string]>;
  trendLabel: string;
  breakdownTitle: string;
  breakdown: ReadonlyArray<BreakdownEntry>;
  unitLabel: string;
}

const COUNTRY_SCALE: Record<string, number> = {
  "Nordic & Baltic": 1,
  Sweden: 0.34,
  Norway: 0.28,
  Finland: 0.21,
  Denmark: 0.17,
};

const DOMAIN_PROFILES: Record<string, DomainProfile> = {
  TRANSMISSION: {
    kpis: (scale, country, liveFlowMw) => [
      ["Cross-border flow", `${formatInteger(liveFlowMw ?? Math.round(6420 * scale))} MW`],
      ["NTC utilization", `${Math.round(64 + 10 * scale)}%`],
      ["Congestion events", `${Math.max(1, Math.round(4 * scale))} active`],
      ["System frequency", country === "Denmark" ? "50.00 Hz" : "50.01 Hz"],
    ],
    trendLabel: "Interconnector net transfer capacity",
    breakdownTitle: "Corridor utilization",
    breakdown: [
      { label: "NO1–SE1", pct: 81, detail: "2,140 MW / 2,640 MW NTC · Eastbound export", area: "Norway" },
      { label: "SE2–FI", pct: 68, detail: "1,490 MW / 2,200 MW NTC · Fenno-Skan corridor", area: "Sweden" },
      { label: "SE3–DK1", pct: 59, detail: "430 MW / 730 MW NTC · Konti-Skan HVDC", area: "Denmark" },
      { label: "LV–LT", pct: 46, detail: "620 MW / 1,350 MW NTC · Baltic synch corridor", area: "Finland" },
    ],
    unitLabel: "MW",
  },
  INFRASTRUCTURE: {
    kpis: (scale) => [
      ["Monitored assets", `${Math.round(312 * scale)} units`],
      ["Installed capacity", `${(63.4 * scale).toFixed(1)} GW`],
      ["Fleet availability", `${(92.5 + 1.6 * scale).toFixed(1)}%`],
      ["Planned outages", `${formatInteger(Math.round(1480 * scale))} MW`],
    ],
    trendLabel: "Available generation & grid capacity",
    breakdownTitle: "Capacity by technology",
    breakdown: [
      { label: "Hydro stations", pct: 42, detail: "Regulated reservoirs and run-of-river plants across NO1–NO5 & SE1–SE2" },
      { label: "Wind parks", pct: 26, detail: "Onshore northern clusters and offshore Baltic/North Sea arrays" },
      { label: "Nuclear units", pct: 18, detail: "Forsmark, Ringhals, Oskarshamn & Olkiluoto baseload reactors" },
      { label: "Thermal & CHP", pct: 14, detail: "District heating cogeneration and flexible peaking units" },
    ],
    unitLabel: "GW",
  },
  INCIDENTS: {
    kpis: (scale) => [
      ["Active incidents", `${Math.max(1, Math.round(4 * scale))} notices`],
      ["Affected capacity", `${formatInteger(Math.round(1380 * scale))} MW`],
      ["Highest severity", scale >= 0.3 ? "S2 · Moderate" : "S1 · Low"],
      ["Mean resolution", "6.4 h"],
    ],
    trendLabel: "Outage & derating impact timeline",
    breakdownTitle: "Incidents by area",
    breakdown: [
      { label: "SE3 Hydro", pct: 45, severity: "S2", area: "Sweden", detail: "280 MW scheduled turbine inspection · Expected return 18:00 CET" },
      { label: "DK1–DE Link", pct: 28, severity: "S1", area: "Denmark", detail: "420 MW thermal derating on southern cross-border interconnector" },
      { label: "NO2 Wind", pct: 17, severity: "S1", area: "Norway", detail: "Forecast revision −680 MW due to passing low-pressure trough" },
      { label: "FI Grid", pct: 10, severity: "S3", area: "Finland", detail: "Preventive substation maintenance in western transmission ring" },
    ],
    unitLabel: "MW",
  },
  "SYSTEM RISK": {
    kpis: (scale) => [
      ["Reserve margin", `${(13.2 + 1.6 * scale).toFixed(1)}%`],
      ["Adequacy status", "Adequate"],
      ["Price volatility", scale < 0.25 ? "Elevated" : "Moderate"],
      ["Compound alerts", `${Math.max(1, Math.round(2 * scale))} advisory`],
    ],
    trendLabel: "Net adequacy & reserve margin index",
    breakdownTitle: "Risk contributors",
    breakdown: [
      { label: "Wind forecast spread", pct: 38, detail: "P10–P90 spread widening beyond ±1,100 MW in next 24h window" },
      { label: "Cold snap demand", pct: 29, detail: "Heating sensitivity +420 MW per °C drop below −5 °C" },
      { label: "Corridor constraints", pct: 21, detail: "North–south internal bottleneck between SE2 and SE3" },
      { label: "Thermal maintenance", pct: 12, detail: "Planned CHP downtime ahead of winter peak ramp" },
    ],
    unitLabel: "%",
  },
};

const DEFAULT_PROFILE: DomainProfile = {
  kpis: (scale) => [
    ["Primary indicator", `${(48.2 * scale).toFixed(1)} GW`],
    ["Regional capacity", `${(63.4 * scale).toFixed(1)} GW`],
    ["Current deviation", "+2.6%"],
    ["Data confidence", "Demo · Low"],
  ],
  trendLabel: "Regional indicator trend",
  breakdownTitle: "Regional distribution",
  breakdown: [
    { label: "Sweden", pct: 38, detail: "SE1–SE4 hydro, nuclear & wind portfolio" },
    { label: "Norway", pct: 27, detail: "NO1–NO5 flexible reservoir hydro" },
    { label: "Finland", pct: 21, detail: "Olkiluoto nuclear, CHP & Baltic interconnector" },
    { label: "Denmark", pct: 14, detail: "DK1–DK2 offshore/onshore wind & Continental links" },
  ],
  unitLabel: "GW",
};

const REGIONS = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland"] as const;
const SEVERITIES = ["All", "S1", "S2", "S3", "S4"] as const;

interface EntsoeFlowPoint {
  timestamp: string;
  value: number;
}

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
  const [liveFlows, setLiveFlows] = useState<EntsoeFlowPoint[] | null>(null);
  const [liveReason, setLiveReason] = useState<string | null>(null);

  useEffect(() => {
    if (eyebrow !== "TRANSMISSION") return;
    let active = true;
    const queryCountry = country === "Nordic & Baltic" ? "Sweden" : country;
    fetch(`/api/energy/entsoe?country=${encodeURIComponent(queryCountry)}&dataset=flows`, {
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
          setLiveFlows(body.data);
          setLiveReason(null);
        } else {
          setLiveFlows(null);
          setLiveReason(typeof body?.reason === "string" ? body.reason : "ENTSO-E unavailable");
        }
      })
      .catch(() => {
        if (active) {
          setLiveFlows(null);
          setLiveReason("ENTSO-E unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, [country, eyebrow]);

  const profile = DOMAIN_PROFILES[eyebrow] ?? DEFAULT_PROFILE;
  const scale = COUNTRY_SCALE[country] ?? 1;

  const liveFlowMw = useMemo(() => {
    if (!liveFlows || liveFlows.length === 0) return null;
    const latest = liveFlows[liveFlows.length - 1];
    return typeof latest?.value === "number" && Number.isFinite(latest.value)
      ? Math.round(latest.value)
      : null;
  }, [liveFlows]);

  const isLive = eyebrow === "TRANSMISSION" && liveFlowMw !== null;
  const kpis = useMemo(
    () => profile.kpis(scale, country, liveFlowMw),
    [country, liveFlowMw, profile, scale],
  );

  const visibleBreakdown = useMemo(() => {
    return profile.breakdown.filter((item) => {
      const matchesCountry =
        country === "Nordic & Baltic" || !item.area || item.area === country;
      const matchesSeverity =
        eyebrow !== "INCIDENTS" || severityFilter === "All" || item.severity === severityFilter;
      return matchesCountry && matchesSeverity;
    });
  }, [country, eyebrow, profile.breakdown, severityFilter]);

  const unitLabel = selectedUnit ?? profile.unitLabel;
  const chart = getChartViewModel(granularity, startDate, endDate);

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>{eyebrow}</p><h1>{title}</h1></div>
        <AnalyticalFilterBar
          areaLabel="Region"
          areas={REGIONS}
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
          {chart.resolutionLabel} · {isLive ? "ENTSO-E Transparency Platform (A11)" : (liveReason ?? "Illustrative values")}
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

      <section className="analytical-kpis">
        {kpis.map(([label, value]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>

      <section className="analytical-grid">
        <article className="analytical-panel wide">
          <header>
            <div><p>REGIONAL TREND · {granularity.toUpperCase()}</p><h2>{profile.trendLabel}</h2></div>
            <button
              type="button"
              aria-label="Chart unit"
              onClick={() => {
                if (profile.unitLabel === "MW") {
                  setSelectedUnit((curr) => (curr === "GW" ? "MW" : "GW"));
                }
              }}
            >
              {unitLabel} <ChevronDown size={14} />
            </button>
          </header>
          <div className="analytical-chart">
            <svg viewBox="0 0 800 220" role="img" aria-label={`${title} ${granularity} trend`}>
              <path d={chart.primaryPath} fill="none" stroke="#77bdf4" strokeWidth="4" />
              <path d={chart.secondaryPath} fill="none" stroke="#78d6a3" strokeWidth="3" strokeDasharray="7 6" />
            </svg>
            <div className="analytical-axis">
              {chart.ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
            </div>
          </div>
        </article>
        <article className="analytical-panel">
          <header><div><p>BREAKDOWN</p><h2>{profile.breakdownTitle}</h2></div></header>
          <div className="distribution-list">
            {visibleBreakdown.length === 0 ? (
              <div className="text-xs text-[#8494a5]">No entries match the current region or severity filter.</div>
            ) : (
              visibleBreakdown.map((item) => (
                <div
                  key={item.label}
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
          ? `Live transmission flows · Source: ENTSO-E Transparency Platform · ${chart.resolutionLabel} · Quality: high`
          : `Illustrative mock · Source: Internal demo dataset · ${chart.resolutionLabel} · Quality: Low`}
      </footer>
    </main>
  );
}
