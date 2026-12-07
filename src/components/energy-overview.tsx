"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import worldTopology from "@/lib/nordic-topology.json";
import { useOptionalAuth } from "@/components/auth-provider";
import { calculateNetBalance, calculateRenewableShare } from "@/lib/energy-kpis";
import { isMainlandDenmarkPolygon } from "@/lib/geography";
import {
  Bell,
  ChevronDown,
  Menu,
  Search,
} from "lucide-react";

const countries = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland", "Estonia", "Latvia", "Lithuania"];

const INCIDENTS = [
  { severity: "S2", level: "moderate", title: "Hydro unit maintenance", detail: "SE3 · 280 MW unavailable", age: "14h", country: "Sweden" },
  { severity: "S1", level: "low", title: "Interconnector capacity reduced", detail: "DK1–DE · 420 MW", age: "3h", country: "Denmark" },
  { severity: "S1", level: "low", title: "Wind forecast revision", detail: "NO2 · −680 MW expected", age: "1h", country: "Norway" },
] as const;

const mix = [
  { label: "Hydro", value: 42, color: "#35a7d7" },
  { label: "Wind", value: 24, color: "#74c69d" },
  { label: "Nuclear", value: 18, color: "#a78bfa" },
  { label: "Thermal", value: 10, color: "#f59e0b" },
  { label: "Solar", value: 6, color: "#f7d774" },
];

function formatMw(value: number, unit: "MW" | "GW" = "MW") {
  const display = unit === "GW" ? value / 1000 : value;
  return `${display.toLocaleString("en-US", { maximumFractionDigits: unit === "GW" ? 2 : 0 })} ${unit}`;
}

const SOURCE_COLORS: Record<string, string> = {
  Hydro: "#35a7d7",
  Wind: "#74c69d",
  Nuclear: "#a78bfa",
  Thermal: "#f59e0b",
  Solar: "#f7d774",
  Biomass: "#66bb6a",
  Other: "#8494a5",
};

interface EntsoePoint {
  timestamp: string;
  subcategory: string;
  value: number;
}

export function EnergyOverview() {
  const auth = useOptionalAuth();
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState("24H");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [unit, setUnit] = useState<"MW" | "GW">("MW");
  const [liveSpotEur, setLiveSpotEur] = useState<number | null>(null);
  const [liveGenerationPoints, setLiveGenerationPoints] = useState<EntsoePoint[] | null>(null);
  const [liveLoadPoints, setLiveLoadPoints] = useState<EntsoePoint[] | null>(null);

  const savedCountry = auth?.preferences?.preferredCountry;
  const selected = localSelected ?? (savedCountry && countries.includes(savedCountry) ? savedCountry : "Nordic & Baltic");

  useEffect(() => {
    let active = true;
    fetch("/api/markets/prices?zone=SE3", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const body = await res.json();
        if (!active || body?.dataStatus !== "live" || !Array.isArray(body?.data) || body.data.length === 0) return;
        const latest = body.data[body.data.length - 1];
        if (typeof latest?.value === "number" && Number.isFinite(latest.value)) {
          setLiveSpotEur(latest.value);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const queryCountry = selected === "Nordic & Baltic" ? "Sweden" : selected;
    Promise.all([
      fetch(`/api/energy/entsoe?country=${encodeURIComponent(queryCountry)}&dataset=generation`, { cache: "no-store" })
        .then(async (res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch(`/api/energy/entsoe?country=${encodeURIComponent(queryCountry)}&dataset=load`, { cache: "no-store" })
        .then(async (res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([genBody, loadBody]) => {
      if (!active) return;
      if (genBody?.status === "ok" && genBody?.dataStatus === "live" && Array.isArray(genBody.data) && genBody.data.length > 0) {
        setLiveGenerationPoints(genBody.data);
      } else {
        setLiveGenerationPoints(null);
      }
      if (loadBody?.status === "ok" && loadBody?.dataStatus === "live" && Array.isArray(loadBody.data) && loadBody.data.length > 0) {
        setLiveLoadPoints(loadBody.data);
      } else {
        setLiveLoadPoints(null);
      }
    });
    return () => {
      active = false;
    };
  }, [selected]);

  const selectCountry = (country: string) => {
    setLocalSelected(country);
    if (auth?.user && auth.preferences) {
      void auth.savePreferences({ ...auth.preferences, preferredCountry: country });
    }
  };

  const geographicMap = useMemo(() => {
    const names = ["Norway", "Sweden", "Finland", "Denmark", "Estonia", "Latvia", "Lithuania", "United Kingdom", "Germany"];
    const collection = feature(
      worldTopology as never,
      (worldTopology as unknown as { objects: { countries: never } }).objects.countries,
    ) as unknown as { features: Array<{ properties: { name: string }; type: "Feature"; geometry: never }> };
    const selected = collection.features
      .filter((country) => names.includes(country.properties.name))
      .map((country) => {
        if (country.properties.name !== "Denmark") return country;
        const geometry = country.geometry as unknown as { type: "MultiPolygon"; coordinates: unknown[] };
        if (geometry.type !== "MultiPolygon") return country;
        const mainland = geometry.coordinates.filter((polygon) => isMainlandDenmarkPolygon(polygon as never));
        return { ...country, geometry: { type: "MultiPolygon", coordinates: mainland } };
      });
    const projection = geoMercator().fitExtent([[75, 18], [690, 430]], { type: "FeatureCollection", features: selected } as never);
    const path = geoPath(projection);

    const zoneCoordinates: Array<[string, number, number]> = [
      ["NO5", 8.0, 62.8], ["NO4", 9.2, 66.8], ["NO3", 7.8, 64.2], ["NO2", 7.2, 60.2], ["NO1", 9.4, 58.8],
      ["SE1", 20.0, 67.0], ["SE2", 16.8, 63.2], ["SE3", 16.2, 59.6], ["SE4", 14.2, 56.4],
      ["FI", 27.0, 64.8], ["DK1", 9.5, 56.4], ["DK2", 12.2, 55.5], ["EE", 25.7, 58.8], ["LV", 24.8, 57.1], ["LT", 24.1, 55.1],
    ];
    const zones = zoneCoordinates.map(([name, lon, lat]) => ({ name, point: projection([lon, lat]) as [number, number] }));

    const flowCoordinates: Array<[string, [number, number], [number, number]]> = [
      ["NO1–SE1", [10.8, 59.7], [18.8, 67.1]],
      ["SE2–FI", [16.2, 63.0], [26.0, 64.4]],
      ["SE3–DK1", [16.0, 59.5], [9.2, 56.2]],
      ["DK1–SE4", [9.2, 56.2], [14.1, 56.2]],
      ["LV–LT", [24.1, 56.9], [23.9, 55.2]],
      ["LT–PL", [23.9, 55.2], [19.2, 52.0]],
      
    ];
    const flows = flowCoordinates.map(([label, start, end]) => ({
      label,
      start: projection(start) as [number, number],
      end: projection(end) as [number, number],
    }));

    return {
      countries: selected.map((country) => ({ name: country.properties.name, path: path(country as never) ?? "" })),
      zones,
      flows,
    };
  }, []);

  const values = useMemo(() => {
    if (liveGenerationPoints && liveGenerationPoints.length > 0 && liveLoadPoints && liveLoadPoints.length > 0) {
      const latestGenTs = liveGenerationPoints.reduce((max, p) => (p.timestamp > max ? p.timestamp : max), liveGenerationPoints[0].timestamp);
      const latestGenSlice = liveGenerationPoints.filter((p) => p.timestamp === latestGenTs);
      const byType = new Map<string, number>();
      let generationTotal = 0;
      for (const p of latestGenSlice) {
        if (!Number.isFinite(p.value)) continue;
        generationTotal += p.value;
        byType.set(p.subcategory, (byType.get(p.subcategory) ?? 0) + p.value);
      }
      const latestLoad = liveLoadPoints[liveLoadPoints.length - 1];
      if (generationTotal > 0 && latestLoad && Number.isFinite(latestLoad.value)) {
        const generation = Math.round(generationTotal);
        const consumption = Math.round(latestLoad.value);
        const mixForLive = Array.from(byType.entries())
          .map(([label, mw]) => ({
            label,
            value: Math.round((mw / generationTotal) * 100),
            color: SOURCE_COLORS[label] ?? "#8494a5",
          }))
          .sort((a, b) => b.value - a.value);
        const renewableMw = (byType.get("Hydro") ?? 0) + (byType.get("Wind") ?? 0) + (byType.get("Solar") ?? 0);
        const renewable = Math.round(calculateRenewableShare(renewableMw, generationTotal) ?? 0);
        return {
          generation,
          consumption,
          net: calculateNetBalance(generation, consumption),
          renewable,
          mix: mixForLive,
          isLive: true,
        };
      }
    }

    const scale = selected === "Nordic & Baltic" ? 1 : selected === "Sweden" ? 0.21 : selected === "Norway" ? 0.19 : selected === "Denmark" ? 0.16 : selected === "Finland" ? 0.18 : 0.13;
    const generation = Math.round(48240 * scale);
    const consumption = Math.round(45920 * scale);
    const mixForSelection = selected === "Nordic & Baltic"
      ? mix
      : mix.map((item) => ({
          ...item,
          value: item.label === "Hydro" ? Math.round(item.value * (scale < 0.2 ? 0.8 : 1)) : item.value,
        }));
    const renewable = mixForSelection
      .filter((item) => ["Hydro", "Wind", "Solar"].includes(item.label))
      .reduce((sum, item) => sum + item.value, 0);
    return { generation, consumption, net: calculateNetBalance(generation, consumption), renewable, mix: mixForSelection, isLive: false };
  }, [liveGenerationPoints, liveLoadPoints, selected]);

  const filteredIncidents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return INCIDENTS.filter((incident) => {
      const matchesCountry = selected === "Nordic & Baltic" || incident.country === selected;
      const matchesQuery =
        !query ||
        incident.title.toLowerCase().includes(query) ||
        incident.detail.toLowerCase().includes(query) ||
        incident.country.toLowerCase().includes(query);
      return matchesCountry && matchesQuery;
    });
  }, [searchQuery, selected]);

  return (
    <div className="overview-content">
      {/* sidebar is provided by the persistent app layout */}


      <main className="main-canvas">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><Menu size={20} /></button>
          <div>
            <p className="eyebrow">SITUATIONAL AWARENESS</p>
            <h1>Energy Overview</h1>
          </div>
          <div className="top-actions">
            <label className="search-box">
              <Search size={16} />
              <input aria-label="Search assets and events" placeholder="Search assets or areas" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
            </label>
            <button className="icon-button" aria-label="Notifications" aria-expanded={notificationOpen} onClick={() => setNotificationOpen((open) => !open)}><Bell size={18} /><span className="alert-dot" /></button>
          </div>
        </header>

        {notificationOpen && <div className="notification-panel"><strong>3 system notices</strong><span>Two incidents and one forecast revision are active.</span></div>}

        <section className="filterbar" aria-label="Global filters">
          <div className="country-tabs">
            {countries.slice(0, 5).map((country) => (
              <button
                key={country}
                className={selected === country ? "filter-chip active" : "filter-chip"}
                onClick={() => selectCountry(country)}
                aria-label={country}
                aria-pressed={selected === country}
              >
                {country === "Nordic & Baltic" ? "Region" : country}
              </button>
            ))}
            <div className="country-menu-wrap">
              <button className="filter-chip" aria-label="More countries" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>+ 4 <ChevronDown size={13} /></button>
              {menuOpen && <div className="country-menu">{countries.slice(5).map((country) => <button key={country} onClick={() => { selectCountry(country); setMenuOpen(false); }}>{country}</button>)}</div>}
            </div>
          </div>
          <div className="time-tabs">
            {["1H", "24H", "7D", "30D"].map((range) => (
              <button key={range} className={timeRange === range ? "time-chip active" : "time-chip"} onClick={() => setTimeRange(range)} aria-pressed={timeRange === range}>{range}</button>
            ))}
          </div>
        </section>

        {selected !== "Nordic & Baltic" && <div className="selection-banner"><strong>{selected} view</strong><span>Filtered across applicable widgets</span><button onClick={() => selectCountry("Nordic & Baltic")}>Reset</button></div>}

        <section className="kpi-grid">
          <article className="kpi-card"><span className="kpi-label">Total generation</span><strong>{formatMw(values.generation, unit)}</strong><small className="positive">{values.isLive ? "Live ENTSO-E (A75)" : <>↑ 3.8% <b>vs previous 24h · mock</b></>}</small></article>
          <article className="kpi-card"><span className="kpi-label">Total consumption</span><strong>{formatMw(values.consumption, unit)}</strong><small>{values.isLive ? "Live ENTSO-E (A65)" : <>Demand is stable <b>−0.6% · mock</b></>}</small></article>
          <article className="kpi-card"><span className="kpi-label">Net balance</span><strong>{values.net >= 0 ? "+" : ""}{formatMw(values.net, unit)}</strong><small className="positive">{values.net >= 0 ? "Export balance" : "Import balance"} <b>{values.isLive ? "live ENTSO-E" : "mock indicator"}</b></small></article>
          <article className="kpi-card"><span className="kpi-label">Renewable share</span><strong>{values.renewable}%</strong><small className="positive">{values.isLive ? "From live generation mix" : <>↑ 1.9 pp <b>vs 30-day avg</b></>}</small></article>
        </section>

        <section className="dashboard-grid">
          <article className="panel generation-panel">
            <header className="panel-header"><div><p>PRODUCTION MIX</p><h2>Generation & consumption · {timeRange}</h2></div><button onClick={() => setUnit((current) => current === "MW" ? "GW" : "MW")}>{unit} <ChevronDown size={14} /></button></header>
            <div className="chart-wrap">
              <div className="y-label">MW × 1,000</div>
              <div className="line-chart">
                <div className="grid-lines"><i /><i /><i /><i /></div>
                <svg viewBox="0 0 800 220" role="img" aria-label="Generation and consumption trend">
                  <path d="M0 150 C70 145 85 160 145 132 S250 100 310 118 S420 75 500 88 S600 45 670 65 S760 52 800 40" fill="none" stroke="#59a9ff" strokeWidth="3" />
                  <path d="M0 138 C80 140 120 150 180 142 S280 128 350 136 S470 112 530 118 S650 105 800 92" fill="none" stroke="#78d6a3" strokeWidth="3" strokeDasharray="7 6" />
                </svg>
                <div className="x-labels"><span>00:00</span><span>04:00</span><span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span><span>24:00</span></div>
              </div>
            </div>
            <div className="chart-legend"><span><i className="blue" /> Generation</span><span><i className="green" /> Consumption</span></div>
          </article>

          <article className="panel mix-panel">
            <header className="panel-header"><div><p>GENERATION</p><h2>Source mix</h2></div></header>
            <div className="mix-content">
              <div className="donut" aria-label={`Renewable share ${values.renewable} percent`}><span><strong>{values.renewable}%</strong><small>Renewable</small></span></div>
              <div className="mix-list">{values.mix.map((item) => <div key={item.label}><span><i style={{ background: item.color }} />{item.label}</span><strong>{item.value}%</strong></div>)}</div>
            </div>
          </article>

          <article className="panel map-panel">
            <header className="panel-header"><div><p>REGIONAL VIEW</p><h2>Nordic & Baltic system</h2></div><span className="live-badge"><i /> {values.isLive ? "LIVE ENTSO-E" : "MOCK DATA"}</span></header>
            <div className="region-map reference-map" role="img" aria-label="Nordic and Baltic transmission map">
              <svg viewBox="0 0 760 470" aria-hidden="true">
                <defs>
                  <marker id="flowArrowReference" markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#205f83" /></marker>
                  <pattern id="seaGrid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#d8e7e9" strokeWidth=".5" /></pattern>
                </defs>
                <rect width="760" height="470" fill="url(#seaGrid)" />
                <g className="reference-countries">
                  {geographicMap.countries.map((country) => <path key={country.name} className={country.name.toLowerCase().replaceAll(" ", "-")} d={country.path} />)}
                </g>

                <g className="reference-borders"><path d="M330 40L370 30L402 52L420 83" /><path d="M420 83L456 55L493 62L523 88" /><path d="M494 238L532 224L566 236" /><path d="M528 268L574 270L604 286" /></g>
                <g className="reference-flows">
                  {geographicMap.flows.map((flow) => {
                    const midX = (flow.start[0] + flow.end[0]) / 2;
                    const midY = (flow.start[1] + flow.end[1]) / 2;
                    const bend = Math.min(42, Math.abs(flow.end[0] - flow.start[0]) * 0.16);
                    return <g key={flow.label}><path d={`M${flow.start[0]},${flow.start[1]} Q${midX},${midY - bend} ${flow.end[0]},${flow.end[1]}`} markerEnd="url(#flowArrowReference)" /><text x={midX} y={midY - bend - 5}>{flow.label}</text></g>;
                  })}
                </g>
                <g className="reference-zones"><text x="282" y="82">NO5</text><text x="282" y="110">NO4</text><text x="300" y="154">NO3</text><text x="290" y="206">NO2</text><text x="286" y="242">NO1</text><text x="374" y="94">SE1</text><text x="392" y="158">SE2</text><text x="407" y="220">SE3</text><text x="390" y="250">SE4</text><text x="482" y="118">FI</text><text x="342" y="295">DK1</text><text x="348" y="342">DK2</text><text x="530" y="252">EE</text><text x="558" y="289">LV</text><text x="550" y="330">LT</text></g>
                <g className="reference-flow-values"><text x="382" y="144">1 420 MW</text><text x="350" y="198">980 MW</text><text x="388" y="274">740 MW</text><text x="420" y="342">610 MW</text><text x="548" y="246">640 MW</text><text x="590" y="316">1 180 MW</text><text x="608" y="360">880 MW</text></g>
              </svg>
              <div className="reference-map-caption">
                <span>{liveSpotEur !== null ? "SE3 live spot" : "System price"}</span>
                <strong>{liveSpotEur !== null ? `${liveSpotEur.toFixed(2)} €` : "36.28 €"}</strong>
              </div>
              <div className="map-legend"><span><i className="link-normal" />Available flow</span><span><i className="link-limited" />Capacity limited</span></div>
            </div>
          </article>

          <article className="panel incidents-panel">
            <header className="panel-header"><div><p>SYSTEM STATUS</p><h2>Active incidents</h2></div><Link href="/dashboards/incidents" className="text-button">View all</Link></header>
            {filteredIncidents.length === 0 ? (
              <div className="incident"><span className="severity low">—</span><div><strong>No matching incidents</strong><small>Adjust the country or search filter</small></div><time>Now</time></div>
            ) : (
              filteredIncidents.map((incident) => (
                <div key={incident.title} className="incident">
                  <span className={`severity ${incident.level}`}>{incident.severity}</span>
                  <div><strong>{incident.title}</strong><small>{incident.detail}</small></div>
                  <time>{incident.age}</time>
                </div>
              ))
            )}
          </article>
        </section>
      </main>
    </div>
  );
}
