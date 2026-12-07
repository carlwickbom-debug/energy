"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import worldTopology from "@/lib/nordic-topology.json";
import { useOptionalAuth } from "@/components/auth-provider";
import { InterconnectorInspector } from "@/components/interconnector-inspector";
import { calculateNetBalance, calculateRenewableShare } from "@/lib/energy-kpis";
import { isGreatBritainPolygon, isMainlandDenmarkPolygon, isMainlandNorwayPolygon } from "@/lib/geography";
import {
  INTERCONNECTOR_CORRIDORS,
  formatCorridorFlow,
  getCorridorDisplayFlow,
  type FlowTimeHorizon,
} from "@/lib/interconnectors";
import { SYSTEM_INCIDENTS } from "@/lib/incidents";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Menu,
  Search,
  X,
} from "lucide-react";

const countries = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland", "Estonia", "Latvia", "Lithuania"];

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

function round2(n: number) {
  return Math.round(n * 100) / 100;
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
  const [timeRange, setTimeRange] = useState<FlowTimeHorizon>("24H");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [unit, setUnit] = useState<"MW" | "GW">("MW");
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [liveSpotEur, setLiveSpotEur] = useState<number | null>(null);
  const [liveGenerationPoints, setLiveGenerationPoints] = useState<EntsoePoint[] | null>(null);
  const [liveLoadPoints, setLiveLoadPoints] = useState<EntsoePoint[] | null>(null);

  useEffect(() => {
    if (!selectedCorridorId && !selectedIncidentId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedCorridorId(null);
        setSelectedIncidentId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedCorridorId, selectedIncidentId]);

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
    const names = [
      "Norway",
      "Sweden",
      "Finland",
      "Denmark",
      "Estonia",
      "Latvia",
      "Lithuania",
      "United Kingdom",
      "Germany",
      "Poland",
    ];
    const collection = feature(
      worldTopology as never,
      (worldTopology as unknown as { objects: { countries: never } }).objects.countries,
    ) as unknown as { features: Array<{ properties: { name: string }; type: "Feature"; geometry: never }> };

    const selectedCountries = collection.features
      .filter((country) => names.includes(country.properties.name))
      .map((country) => {
        const geometry = country.geometry as unknown as { type: string; coordinates: unknown[] };
        if (geometry.type !== "MultiPolygon") return country;

        if (country.properties.name === "Denmark") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isMainlandDenmarkPolygon(polygon as never)),
            },
          };
        }
        if (country.properties.name === "Norway") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isMainlandNorwayPolygon(polygon as never)),
            },
          };
        }
        if (country.properties.name === "United Kingdom") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isGreatBritainPolygon(polygon as never)),
            },
          };
        }
        return country;
      });

    // Fit projection from Great Britain (50°N, -6.5°E) to northern mainland Norway/Finland (71.2°N, 31.6°E),
    // naturally framing northern Germany and northern Poland along the southern edge of the viewport.
    const fitBoundsFeature = {
      type: "Feature",
      geometry: {
        type: "MultiPoint",
        coordinates: [
          [-6.5, 50.0],
          [31.6, 71.2],
        ],
      },
    };
    const projection = geoMercator().fitExtent([[50, 18], [566, 602]], fitBoundsFeature as never);
    const path = geoPath(projection).digits(2);

    const zoneCoordinates: Array<[string, number, number]> = [
      ["NO4", 19.2, 69.2],
      ["NO3", 10.6, 63.6],
      ["NO5", 6.2, 60.8],
      ["NO1", 10.7, 60.4],
      ["NO2", 7.8, 58.7],
      ["SE1", 20.2, 66.8],
      ["SE2", 16.2, 63.2],
      ["SE3", 15.6, 59.3],
      ["SE4", 14.2, 56.6],
      ["FI", 26.2, 63.6],
      ["DK1", 9.2, 56.2],
      ["DK2", 11.8, 55.5],
      ["EE", 25.6, 58.8],
      ["LV", 24.9, 57.0],
      ["LT", 23.9, 55.3],
      ["GB", -1.8, 53.6],
      ["DE", 10.4, 53.1],
      ["PL", 18.2, 53.3],
    ];
    const zones = zoneCoordinates.map(([name, lon, lat]) => {
      const pt = projection([lon, lat]) as [number, number];
      return {
        name,
        point: [round2(pt[0]), round2(pt[1])] as [number, number],
      };
    });

    const flows = INTERCONNECTOR_CORRIDORS.map((corridor) => {
      const rawStart = projection(corridor.start) as [number, number];
      const rawEnd = projection(corridor.end) as [number, number];
      const dx = rawEnd[0] - rawStart[0];
      const dy = rawEnd[1] - rawStart[1];
      const dist = Math.hypot(dx, dy) || 1;
      const startInset = Math.min(12, dist * 0.22);
      const endInset = Math.min(13, dist * 0.22);
      const start: [number, number] = [
        round2(rawStart[0] + (dx / dist) * startInset),
        round2(rawStart[1] + (dy / dist) * startInset),
      ];
      const end: [number, number] = [
        round2(rawEnd[0] - (dx / dist) * endInset),
        round2(rawEnd[1] - (dy / dist) * endInset),
      ];
      const ctrlX = round2((start[0] + end[0]) / 2 + corridor.bendX);
      const ctrlY = round2((start[1] + end[1]) / 2 + corridor.bendY);
      const midX = 0.25 * start[0] + 0.5 * ctrlX + 0.25 * end[0];
      const midY = 0.25 * start[1] + 0.5 * ctrlY + 0.25 * end[1];
      return {
        corridor,
        start,
        end,
        ctrl: [ctrlX, ctrlY] as [number, number],
        labelX: round2(midX + corridor.labelDx),
        labelY: round2(midY + corridor.labelDy),
      };
    });

    return {
      countries: selectedCountries.map((country) => ({ name: country.properties.name, path: path(country as never) ?? "" })),
      zones,
      flows,
    };
  }, []);

  const selectedCorridor = useMemo(
    () => INTERCONNECTOR_CORRIDORS.find((item) => item.id === selectedCorridorId) ?? null,
    [selectedCorridorId],
  );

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
    return SYSTEM_INCIDENTS.filter((incident) => {
      const matchesCountry = selected === "Nordic & Baltic" || incident.country === selected;
      const matchesQuery =
        !query ||
        incident.title.toLowerCase().includes(query) ||
        incident.detail.toLowerCase().includes(query) ||
        incident.country.toLowerCase().includes(query) ||
        incident.area.toLowerCase().includes(query) ||
        incident.category.toLowerCase().includes(query) ||
        incident.affectedAsset.toLowerCase().includes(query) ||
        incident.tso.toLowerCase().includes(query);
      return matchesCountry && matchesQuery;
    });
  }, [searchQuery, selected]);

  const selectedIncident = useMemo(
    () => filteredIncidents.find((item) => item.id === selectedIncidentId) ?? null,
    [filteredIncidents, selectedIncidentId],
  );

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
            {(["1H", "24H", "7D", "30D"] as const).map((range) => (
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
            <header className="panel-header">
              <div><p>REGIONAL VIEW</p><h2>Nordic & Baltic system</h2></div>
              <div className="map-header-meta">
                <span className="map-hint">Click any arrow for flow details</span>
                <span className="live-badge"><i /> {values.isLive ? "LIVE ENTSO-E" : "MOCK DATA"}</span>
              </div>
            </header>
            <div className={selectedCorridor ? "map-panel-body has-inspector" : "map-panel-body"}>
              <div className="region-map reference-map" role="img" aria-label="Nordic and Baltic transmission map">
                <svg viewBox="0 0 600 620">
                  <defs>
                    <marker id="flowArrowNormal" markerWidth="6.5" markerHeight="6.5" refX="5.2" refY="3.25" orient="auto">
                      <path d="M0 0.4L6.5 3.25L0 6.1Z" fill="#205f83" />
                    </marker>
                    <marker id="flowArrowLimited" markerWidth="6.5" markerHeight="6.5" refX="5.2" refY="3.25" orient="auto">
                      <path d="M0 0.4L6.5 3.25L0 6.1Z" fill="#c97a16" />
                    </marker>
                    <marker id="flowArrowActive" markerWidth="7" markerHeight="7" refX="5.4" refY="3.5" orient="auto">
                      <path d="M0 0.4L7 3.5L0 6.6Z" fill="#0d3b5c" />
                    </marker>
                    <pattern id="seaGrid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#d8e7e9" strokeWidth=".6" /></pattern>
                  </defs>
                  <rect width="600" height="620" fill="url(#seaGrid)" pointerEvents="none" />
                  <g className="reference-countries" pointerEvents="none">
                    {geographicMap.countries.map((country) => <path key={country.name} className={country.name.toLowerCase().replaceAll(" ", "-")} d={country.path} />)}
                  </g>

                  <g className="reference-flows">
                    {geographicMap.flows.map(({ corridor, start, end, ctrl, labelX, labelY }) => {
                      const display = getCorridorDisplayFlow(corridor, timeRange);
                      const flowText = formatCorridorFlow(display.flowMw, unit);
                      const isLimited = corridor.status === "limited" || display.utilizationPct >= 85;
                      const isSelected = selectedCorridorId === corridor.id;
                      const pathD = `M${start[0]},${start[1]} Q${ctrl[0]},${ctrl[1]} ${end[0]},${end[1]}`;
                      const markerId = isSelected
                        ? "url(#flowArrowActive)"
                        : isLimited
                          ? "url(#flowArrowLimited)"
                          : "url(#flowArrowNormal)";
                      const toggleSelect = () =>
                        setSelectedCorridorId((curr) => (curr === corridor.id ? null : corridor.id));

                      return (
                        <g
                          key={corridor.id}
                          className={[
                            "reference-flow-group",
                            isLimited ? "limited" : "normal",
                            isSelected ? "selected" : "",
                          ].filter(Boolean).join(" ")}
                          onClick={toggleSelect}
                        >
                          <path d={pathD} className="reference-flow-hit" />
                          {isSelected && <path d={pathD} className="reference-flow-halo" />}
                          <path
                            d={pathD}
                            className="reference-flow-line"
                            markerEnd={markerId}
                          />
                          <path
                            d={pathD}
                            className="reference-flow-stream"
                          />
                          <g
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            aria-label={`${corridor.fromZone} to ${corridor.toZone} interconnector: ${flowText}, ${Math.round(display.utilizationPct)}% of ${formatCorridorFlow(display.capacityMw, unit)} capacity. Click for details.`}
                            className="reference-flow-trigger"
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                toggleSelect();
                              }
                            }}
                          >
                            <rect
                              x={round2(labelX - 24)}
                              y={round2(labelY - 8)}
                              width="48"
                              height="21"
                              rx="3"
                              fill="transparent"
                            />
                            <text x={labelX} y={labelY} className="reference-flow-label">{corridor.label}</text>
                            <text x={labelX} y={round2(labelY + 9.5)} className="reference-flow-value">{flowText}</text>
                          </g>
                        </g>
                      );
                    })}
                  </g>
                  <g className="reference-zones">
                    {geographicMap.zones.map((zone) => (
                      <text key={zone.name} x={zone.point[0]} y={zone.point[1]}>{zone.name}</text>
                    ))}
                  </g>
                </svg>
                <div className="reference-map-caption">
                  <span>{liveSpotEur !== null ? "SE3 live spot" : "System price"}</span>
                  <strong>{liveSpotEur !== null ? `${liveSpotEur.toFixed(2)} €` : "36.28 €"}</strong>
                </div>
                <div className="map-legend"><span><i className="link-normal" />Available flow</span><span><i className="link-limited" />Capacity limited</span></div>
              </div>
              {selectedCorridor && (
                <InterconnectorInspector
                  key={selectedCorridor.id}
                  corridor={selectedCorridor}
                  unit={unit}
                  defaultHorizon={timeRange}
                  onClose={() => setSelectedCorridorId(null)}
                />
              )}
            </div>
          </article>

          <article className="panel incidents-panel">
            <header className="panel-header">
              <div>
                <p>SYSTEM STATUS</p>
                <h2>Active incidents</h2>
              </div>
              <div className="incidents-header-actions">
                <span className="incidents-count tabular-nums">{filteredIncidents.length} active</span>
                <Link href="/dashboards/incidents" className="text-button">View all</Link>
              </div>
            </header>

            <div className="incidents-list">
              {filteredIncidents.length === 0 ? (
                <div className="incident-empty">
                  <span className="severity low">—</span>
                  <div>
                    <strong>No matching incidents</strong>
                    <small>Adjust the country or search filter</small>
                  </div>
                  <time>Now</time>
                </div>
              ) : (
                filteredIncidents.map((incident) => {
                  const isSelected = selectedIncident?.id === incident.id;
                  return (
                    <button
                      key={incident.id}
                      type="button"
                      aria-expanded={isSelected}
                      className={isSelected ? "incident-item active" : "incident-item"}
                      onClick={() =>
                        setSelectedIncidentId((curr) => (curr === incident.id ? null : incident.id))
                      }
                    >
                      <span className={`severity ${incident.level}`}>{incident.severity}</span>
                      <div className="incident-main">
                        <div className="incident-title-row">
                          <strong>{incident.title}</strong>
                        </div>
                        <small className="incident-meta-line">
                          {incident.country} · {incident.detail}
                        </small>
                        <small className="incident-sub-line">
                          {incident.affectedAsset} · Est. return {incident.expectedResolution}
                        </small>
                      </div>
                      <div className="incident-right">
                        <time className="tabular-nums">{incident.age}</time>
                        <ChevronRight size={14} className={isSelected ? "incident-chevron open" : "incident-chevron"} aria-hidden="true" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {selectedIncident && (
              <div
                className="incident-detail-drawer"
                role="region"
                aria-label={`Incident details for ${selectedIncident.title}`}
              >
                <div className="incident-detail-head">
                  <div>
                    <div className="incident-detail-meta">
                      <span className={`severity ${selectedIncident.level}`}>{selectedIncident.severity}</span>
                      <span>{selectedIncident.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedIncident.status}</span>
                    </div>
                    <h3>{selectedIncident.title}</h3>
                  </div>
                  <button
                    type="button"
                    className="inspector-close"
                    aria-label="Close incident details"
                    onClick={() => setSelectedIncidentId(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <p className="incident-detail-summary">{selectedIncident.summary}</p>

                <div className="incident-detail-grid tabular-nums">
                  <div>
                    <span>Area & Country</span>
                    <strong>{selectedIncident.area} · {selectedIncident.country}</strong>
                  </div>
                  <div>
                    <span>Impacted capacity</span>
                    <strong>{formatMw(selectedIncident.impactMw, unit)}</strong>
                  </div>
                  <div>
                    <span>Asset & TSO</span>
                    <strong>{selectedIncident.affectedAsset} ({selectedIncident.tso})</strong>
                  </div>
                  <div>
                    <span>Timeline</span>
                    <strong>{selectedIncident.startedAt} → {selectedIncident.expectedResolution}</strong>
                  </div>
                </div>

                <div className="incident-detail-actions">
                  {selectedIncident.corridorId && (
                    <button
                      type="button"
                      className="incident-map-btn"
                      onClick={() => setSelectedCorridorId(selectedIncident.corridorId ?? null)}
                    >
                      Inspect {selectedIncident.corridorId.replace("-", "–")} on map
                    </button>
                  )}
                  <Link href="/dashboards/incidents" className="inspector-grid-link">
                    Open incident log
                  </Link>
                </div>
              </div>
            )}
          </article>
        </section>
      </main>
    </div>
  );
}
