"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import worldTopology from "@/lib/nordic-topology.json";
import { useOptionalAuth } from "@/components/auth-provider";
import { buildYAxisTicks, formatPowerAxisTick } from "@/lib/chart-axis";
import { InterconnectorInspector } from "@/components/interconnector-inspector";
import { ZonePriceInspector } from "@/components/zone-price-inspector";
import { isGreatBritainPolygon, isMainlandDenmarkPolygon, isMainlandNorwayPolygon } from "@/lib/geography";
import {
  CORRIDOR_METADATA,
  formatCorridorFlow,
  getCorridorDisplayFlow,
  type FlowTimeHorizon,
  type InterconnectorCorridor,
} from "@/lib/interconnectors";
import {
  describeIncidentAreaImpact,
  getIncidentGeoAnchor,
  getIncidentTimingStatus,
  NORDIC_ZONE_GEO,
  type AreaTelemetryContext,
} from "@/lib/incidents-analytics";
import type { SystemIncident } from "@/lib/incidents";
import {
  BASE_MAP_HEIGHT,
  BASE_MAP_WIDTH,
  clampMapZoom,
  computeMapViewBox,
  projectToStagePercent,
} from "@/lib/overview-map";
import {
  classifyZonePriceTier,
  computeZonePriceComparison,
  formatCompactZonePrice,
  getZonePriceSourceMeta,
} from "@/lib/zone-prices";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MapPin,
  Menu,
  Minus,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

const countries = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland", "Estonia", "Latvia", "Lithuania"];

function formatMw(value: number | null, unit: "MW" | "GW" = "MW") {
  if (value === null || !Number.isFinite(value)) return `— ${unit}`;
  const display = unit === "GW" ? value / 1000 : value;
  return `${display.toLocaleString("en-US", { maximumFractionDigits: unit === "GW" ? 2 : 0 })} ${unit}`;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

interface SystemPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  source: string;
  measuredAt: string;
  kpis: {
    generationMw: number;
    consumptionMw: number;
    netBalanceMw: number;
    renewablePct: number;
    genDeltaPct: number;
    consDeltaPct: number;
  };
  mix: Array<{ label: string; mw: number; value: number; color: string }>;
  curve: {
    generationPath: string;
    consumptionPath: string;
    ticks: string[];
    minMw?: number;
    maxMw?: number;
  };
  se3SpotEur: number | null;
  zonePrices?: Record<string, number>;
  corridors: InterconnectorCorridor[];
  incidents: SystemIncident[];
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
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [activeOverviewWidget, setActiveOverviewWidget] = useState<string | null>(null);
  const [selectedMixSource, setSelectedMixSource] = useState<string | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(1);
  const [mapFocus, setMapFocus] = useState<[number, number] | null>(null);
  const [systemData, setSystemData] = useState<SystemPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const mapBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncCorridorFromUrl = () => {
      const param = new URLSearchParams(window.location.search).get("corridor");
      if (param) {
        setSelectedZone(null);
        setSelectedCorridorId(param);
      }
    };
    syncCorridorFromUrl();
    const handleCustomSelect = (event: Event) => {
      const corridorId = (event as CustomEvent<string>).detail;
      if (corridorId) {
        setSelectedZone(null);
        setSelectedCorridorId(corridorId);
      }
    };
    window.addEventListener("popstate", syncCorridorFromUrl);
    window.addEventListener("grid-select-corridor", handleCustomSelect);
    return () => {
      window.removeEventListener("popstate", syncCorridorFromUrl);
      window.removeEventListener("grid-select-corridor", handleCustomSelect);
    };
  }, []);

  useEffect(() => {
    if (!selectedCorridorId && !selectedZone) return;
    const selector = selectedCorridorId ? ".interconnector-inspector" : ".zone-price-inspector";
    const inspectorEl = mapBodyRef.current?.querySelector(selector);
    if (inspectorEl && typeof inspectorEl.scrollIntoView === "function") {
      inspectorEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedCorridorId, selectedZone]);

  useEffect(() => {
    if (!selectedCorridorId && !selectedIncidentId && !selectedZone && !hoveredZone) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedCorridorId(null);
        setSelectedZone(null);
        setHoveredZone(null);
        setSelectedIncidentId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hoveredZone, selectedCorridorId, selectedIncidentId, selectedZone]);

  const savedCountry = auth?.preferences?.preferredCountry;
  const selected = localSelected ?? (savedCountry && countries.includes(savedCountry) ? savedCountry : "Nordic & Baltic");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch(
      `/api/energy/system?country=${encodeURIComponent(selected)}&range=${encodeURIComponent(timeRange)}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as SystemPayload | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.dataStatus === "live") {
          setSystemData(body);
          setFeedState("live");
        } else {
          setSystemData(null);
          setFeedState("unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setSystemData(null);
          setFeedState("unavailable");
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selected, timeRange]);

  const selectCountry = (country: string) => {
    setLocalSelected(country);
    setFeedState("loading");
    if (auth?.user && auth.preferences) {
      void auth.savePreferences({ ...auth.preferences, preferredCountry: country });
    }
  };

  const liveCorridorMap = useMemo(() => {
    const map = new Map<string, InterconnectorCorridor>();
    for (const c of systemData?.corridors ?? []) {
      map.set(c.id, c);
    }
    return map;
  }, [systemData]);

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
    const projection = geoMercator().fitExtent(
      [
        [72, 16],
        [BASE_MAP_WIDTH - 46, BASE_MAP_HEIGHT - 16],
      ],
      fitBoundsFeature as never,
    );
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

    const flows = CORRIDOR_METADATA.map((meta) => {
      const rawStart = projection(meta.start) as [number, number];
      const rawEnd = projection(meta.end) as [number, number];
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
      const ctrlX = round2((start[0] + end[0]) / 2 + meta.bendX);
      const ctrlY = round2((start[1] + end[1]) / 2 + meta.bendY);
      const midX = 0.25 * start[0] + 0.5 * ctrlX + 0.25 * end[0];
      const midY = 0.25 * start[1] + 0.5 * ctrlY + 0.25 * end[1];
      return {
        meta,
        start,
        end,
        ctrl: [ctrlX, ctrlY] as [number, number],
        mid: [round2(midX), round2(midY)] as [number, number],
        labelX: round2(midX + meta.labelDx),
        labelY: round2(midY + meta.labelDy),
      };
    });

    return {
      countries: selectedCountries.map((country) => ({ name: country.properties.name, path: path(country as never) ?? "" })),
      zones,
      flows,
    };
  }, []);

  const selectedCorridor = useMemo<InterconnectorCorridor | null>(() => {
    if (!selectedCorridorId) return null;
    const live = liveCorridorMap.get(selectedCorridorId);
    if (live) return live;
    const meta = CORRIDOR_METADATA.find((item) => item.id === selectedCorridorId);
    if (!meta) return null;
    const emptyPoint = {
      label: "Syncing",
      flowMw: 0,
      capacityMw: meta.nominalCapacityMw,
      utilizationPct: 0,
      priceSpreadEur: 0,
    };
    return {
      ...meta,
      availableCapacityMw: meta.nominalCapacityMw,
      currentFlowMw: 0,
      status: "normal",
      statusNote:
        feedState === "unavailable"
          ? "Live TSO feed temporarily unavailable — physical corridor specification shown."
          : "Syncing live cross-border telemetry from Nordic TSOs…",
      fromPriceEur: null,
      toPriceEur: null,
      dataSource: `${meta.tsoOperators} (syncing live)`,
      historyByRange: {
        "1H": [emptyPoint],
        "24H": [emptyPoint],
        "7D": [emptyPoint],
        "30D": [emptyPoint],
      },
    };
  }, [feedState, liveCorridorMap, selectedCorridorId]);

  const filteredIncidents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return (systemData?.incidents ?? []).filter((incident) => {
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
  }, [searchQuery, selected, systemData]);

  const selectedIncident = useMemo(
    () => filteredIncidents.find((item) => item.id === selectedIncidentId) ?? null,
    [filteredIncidents, selectedIncidentId],
  );

  const selectedIncidentContext = useMemo(() => {
    if (!selectedIncident) return null;
    const liveGen = systemData?.kpis?.generationMw ?? 52000;
    const liveCons = systemData?.kpis?.consumptionMw ?? 48000;
    const netEx = systemData?.kpis?.netBalanceMw ?? liveGen - liveCons;
    const areaContext: AreaTelemetryContext = {
      country: selected === "Nordic & Baltic" ? selectedIncident.country : selected,
      liveGenerationMw: liveGen,
      liveConsumptionMw: liveCons,
      netExchangeMw: netEx,
      installedCapacityMw: Math.round(liveGen * 1.85),
    };
    return {
      impact: describeIncidentAreaImpact(selectedIncident, areaContext),
      geo: getIncidentGeoAnchor(selectedIncident),
      timing: getIncidentTimingStatus(selectedIncident),
    };
  }, [selected, selectedIncident, systemData?.kpis]);

  const mapViewBox = useMemo(
    () => computeMapViewBox(mapZoom, mapFocus, BASE_MAP_WIDTH, BASE_MAP_HEIGHT),
    [mapFocus, mapZoom],
  );

  const zonePriceMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of systemData?.corridors ?? []) {
      if (typeof c.fromPriceEur === "number" && Number.isFinite(c.fromPriceEur)) {
        map[c.fromZone] = c.fromPriceEur;
      }
      if (typeof c.toPriceEur === "number" && Number.isFinite(c.toPriceEur)) {
        map[c.toZone] = c.toPriceEur;
      }
    }
    if (typeof systemData?.se3SpotEur === "number" && Number.isFinite(systemData.se3SpotEur)) {
      map.SE3 = systemData.se3SpotEur;
    }
    if (systemData?.zonePrices) {
      for (const [zoneCode, eur] of Object.entries(systemData.zonePrices)) {
        if (typeof eur === "number" && Number.isFinite(eur)) {
          map[zoneCode] = eur;
        }
      }
    }
    return map;
  }, [systemData]);

  const hoveredZonePreview = useMemo(() => {
    if (!hoveredZone) return null;
    const zoneGeo = geographicMap.zones.find((z) => z.name === hoveredZone);
    if (!zoneGeo) return null;
    const summary = computeZonePriceComparison(zonePriceMap, hoveredZone, systemData?.corridors ?? []);
    const sourceMeta = getZonePriceSourceMeta(hoveredZone);
    const { leftPct, topPct } = projectToStagePercent(zoneGeo.point, mapViewBox);
    const placeLeft = leftPct > 55;
    const style = placeLeft
      ? {
          right: `${Math.min(72, Math.max(3, 100 - leftPct + 3.5)).toFixed(1)}%`,
          top: `${Math.min(68, Math.max(6, topPct - 8)).toFixed(1)}%`,
        }
      : {
          left: `${Math.min(58, Math.max(3, leftPct + 3.5)).toFixed(1)}%`,
          top: `${Math.min(68, Math.max(6, topPct - 8)).toFixed(1)}%`,
        };
    return {
      zone: hoveredZone,
      label: NORDIC_ZONE_GEO[hoveredZone]?.label ?? hoveredZone,
      summary,
      sourceMeta,
      style,
    };
  }, [geographicMap.zones, hoveredZone, mapViewBox, systemData?.corridors, zonePriceMap]);

  const toggleZoneSelect = (zoneCode: string) => {
    setSelectedCorridorId(null);
    const zoneGeo = geographicMap.zones.find((z) => z.name === zoneCode);
    if (zoneGeo) {
      setMapFocus(zoneGeo.point);
    }
    setSelectedZone((curr) => (curr === zoneCode ? null : zoneCode));
  };

  const focusMapFromIncident = (incident: SystemIncident) => {
    const geo = getIncidentGeoAnchor(incident);
    if (incident.corridorId) {
      const flow = geographicMap.flows.find((f) => f.meta.id === incident.corridorId);
      if (flow) setMapFocus(flow.mid);
      setSelectedZone(null);
      setSelectedCorridorId(incident.corridorId);
    } else {
      const zoneGeo = geographicMap.zones.find((z) => z.name === geo.zoneCode);
      if (zoneGeo) setMapFocus(zoneGeo.point);
      setSelectedCorridorId(null);
      setSelectedZone(geo.zoneCode);
    }
    if (typeof mapBodyRef.current?.scrollIntoView === "function") {
      mapBodyRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const kpis = systemData?.kpis;
  const mixList = useMemo(() => systemData?.mix ?? [], [systemData?.mix]);
  const curve = systemData?.curve;
  const curveMinMw = curve?.minMw;
  const curveMaxMw = curve?.maxMw;
  const liveSpotEur = systemData?.se3SpotEur ?? null;

  const overviewYAxisTicks = useMemo(() => {
    if (
      typeof curveMinMw === "number" &&
      typeof curveMaxMw === "number" &&
      Number.isFinite(curveMinMw) &&
      Number.isFinite(curveMaxMw)
    ) {
      const spanMw = Math.max(1, curveMaxMw - curveMinMw);
      return buildYAxisTicks(curveMinMw, curveMaxMw, 4, (val) =>
        formatPowerAxisTick(val, unit, spanMw),
      );
    }
    return ["—", "—", "—", "—"];
  }, [curveMaxMw, curveMinMw, unit]);

  const selectedMixItem = useMemo(() => {
    if (mixList.length === 0) return null;
    if (selectedMixSource) {
      return mixList.find((item) => item.label === selectedMixSource) ?? mixList[0];
    }
    return null;
  }, [mixList, selectedMixSource]);

  const selectedMixDetail = useMemo(() => {
    if (!selectedMixItem) return null;
    const labelLower = selectedMixItem.label.toLowerCase();
    const matchedIncidents = (systemData?.incidents ?? []).filter((inc) => {
      if (selected !== "Nordic & Baltic" && inc.country !== selected) return false;
      const fuel = (inc.fuelType ?? "").toLowerCase();
      const title = inc.title.toLowerCase();
      if (labelLower === "thermal") {
        return (
          fuel.includes("thermal") ||
          fuel.includes("gas") ||
          fuel.includes("coal") ||
          fuel.includes("oil") ||
          fuel.includes("biomass") ||
          fuel.includes("chp")
        );
      }
      if (labelLower === "other") {
        return fuel.includes("other") || fuel.includes("storage") || fuel.includes("solar");
      }
      return fuel.includes(labelLower) || title.includes(labelLower);
    });
    const unavailableMw = matchedIncidents.reduce((sum, inc) => sum + inc.impactMw, 0);
    const descriptions: Record<string, string> = {
      Hydro:
        "Dispatchable reservoir and run-of-river hydro fleet providing primary balancing and flexibility across Norway, Sweden, Finland, and Latvia.",
      Wind:
        "Onshore and offshore wind generation concentrated across Denmark, Sweden, Finland, Norway, and the Baltic states; driven by surface wind forecasts.",
      Nuclear:
        "Zero-carbon baseload thermal nuclear units operating across SE3 (Forsmark, Ringhals, Oskarshamn) and Finland (Olkiluoto, Loviisa).",
      Thermal:
        "Combined heat and power (CHP), biomass, waste-to-energy, and condensing reserve capacity stabilizing peak winter and evening demand.",
      Solar:
        "Utility-scale and distributed photovoltaic generation ramping across midday hours, primarily in Denmark, southern Sweden, and the Baltics.",
      Other:
        "Industrial autoproducers, energy storage, and miscellaneous synchronous grid generation.",
    };
    return {
      item: selectedMixItem,
      description: descriptions[selectedMixItem.label] ?? "Live Nordic & Baltic telemetry fuel contribution.",
      outageCount: matchedIncidents.length,
      unavailableMw,
      topOutage: matchedIncidents[0] ?? null,
    };
  }, [selected, selectedMixItem, systemData?.incidents]);

  return (
    <div className="overview-content">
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
            <button className="icon-button" aria-label="Notifications" aria-expanded={notificationOpen} onClick={() => setNotificationOpen((open) => !open)}><Bell size={18} />{filteredIncidents.length > 0 && <span className="alert-dot" />}</button>
          </div>
        </header>

        {notificationOpen && (
          <div className="notification-panel">
            <strong>{filteredIncidents.length} live REMIT UMM notices</strong>
            <span>{filteredIncidents[0] ? filteredIncidents[0].title : "All monitored Nordic grid corridors active."}</span>
          </div>
        )}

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

        {selected !== "Nordic & Baltic" && <div className="selection-banner"><strong>{selected} view</strong><span>Filtered across live TSO telemetry widgets</span><button onClick={() => selectCountry("Nordic & Baltic")}>Reset</button></div>}

        <section className="kpi-grid" aria-label="Interactive system KPIs">
          <button
            type="button"
            className={`kpi-card kpi-card-btn${activeOverviewWidget === "gen" ? " is-selected" : ""}`}
            aria-pressed={activeOverviewWidget === "gen"}
            onClick={() => setActiveOverviewWidget((c) => (c === "gen" ? null : "gen"))}
          >
            <span className="kpi-label">Total generation</span>
            <strong>{formatMw(kpis?.generationMw ?? null, unit)}</strong>
            <small className="positive">
              {kpis
                ? `${kpis.genDeltaPct >= 0 ? "↑" : "↓"} ${Math.abs(kpis.genDeltaPct).toFixed(1)}% (${timeRange}) · Statnett live`
                : feedState === "unavailable"
                  ? "Statnett feed unavailable"
                  : "Syncing live feed…"}
            </small>
          </button>
          <button
            type="button"
            className={`kpi-card kpi-card-btn${activeOverviewWidget === "cons" ? " is-selected" : ""}`}
            aria-pressed={activeOverviewWidget === "cons"}
            onClick={() => setActiveOverviewWidget((c) => (c === "cons" ? null : "cons"))}
          >
            <span className="kpi-label">Total consumption</span>
            <strong>{formatMw(kpis?.consumptionMw ?? null, unit)}</strong>
            <small>
              {kpis
                ? `${kpis.consDeltaPct >= 0 ? "+" : ""}${kpis.consDeltaPct.toFixed(1)}% (${timeRange}) · Statnett live`
                : feedState === "unavailable"
                  ? "Statnett feed unavailable"
                  : "Syncing live feed…"}
            </small>
          </button>
          <button
            type="button"
            className={`kpi-card kpi-card-btn${activeOverviewWidget === "balance" ? " is-selected" : ""}`}
            aria-pressed={activeOverviewWidget === "balance"}
            onClick={() => setActiveOverviewWidget((c) => (c === "balance" ? null : "balance"))}
          >
            <span className="kpi-label">Net balance</span>
            <strong>{kpis ? `${kpis.netBalanceMw >= 0 ? "+" : ""}${formatMw(kpis.netBalanceMw, unit)}` : `— ${unit}`}</strong>
            <small className="positive">
              {kpis ? (kpis.netBalanceMw >= 0 ? "Export balance · live" : "Import balance · live") : "—"}
            </small>
          </button>
          <button
            type="button"
            className={`kpi-card kpi-card-btn${activeOverviewWidget === "renew" ? " is-selected" : ""}`}
            aria-pressed={activeOverviewWidget === "renew"}
            onClick={() => setActiveOverviewWidget((c) => (c === "renew" ? null : "renew"))}
          >
            <span className="kpi-label">Renewable share</span>
            <strong>{kpis ? `${kpis.renewablePct}%` : "—%"}</strong>
            <small className="positive">{kpis ? "Hydro + wind · live TSO mix" : "—"}</small>
          </button>
        </section>

        {activeOverviewWidget && (
          <section className="overview-insight-banner tabular-nums" role="region" aria-label="Overview widget details">
            <div className="overview-insight-main">
              <div>
                <p className="eyebrow">SYSTEM INSIGHT · {selected.toUpperCase()} · {timeRange}</p>
                <strong>
                  {activeOverviewWidget === "gen" && `Live Generation Output: ${formatMw(kpis?.generationMw ?? null, unit)}`}
                  {activeOverviewWidget === "cons" && `Live Regional Load: ${formatMw(kpis?.consumptionMw ?? null, unit)}`}
                  {activeOverviewWidget === "balance" && `Net Cross-Border Exchange: ${kpis ? `${kpis.netBalanceMw >= 0 ? "+" : ""}${formatMw(kpis.netBalanceMw, unit)}` : "—"}`}
                  {activeOverviewWidget === "renew" && `Clean Renewable Generation Share: ${kpis ? `${kpis.renewablePct}%` : "—"}`}
                  {activeOverviewWidget.startsWith("mix:") && `${activeOverviewWidget.slice(4)} Production Breakdown`}
                </strong>
                <small>
                  {activeOverviewWidget === "gen" && `Production mix across Hydro, Wind, Nuclear & Thermal telemetry for ${selected}.`}
                  {activeOverviewWidget === "cons" && `Period demand change: ${kpis ? `${kpis.consDeltaPct >= 0 ? "+" : ""}${kpis.consDeltaPct}%` : "—"} over ${timeRange}.`}
                  {activeOverviewWidget === "balance" && `${(systemData?.corridors ?? []).filter((c) => c.status === "limited").length} congested/limited corridors currently active on the map.`}
                  {activeOverviewWidget === "renew" && `Spot reference SE3: ${liveSpotEur !== null ? `${liveSpotEur.toFixed(2)} €/MWh` : "—"} across ${Object.keys(zonePriceMap).length} priced zones.`}
                  {activeOverviewWidget.startsWith("mix:") && (() => {
                    const item = mixList.find((m) => m.label === activeOverviewWidget.slice(4));
                    return item ? `${formatMw(item.mw, unit)} active output (${item.value}% of regional generation).` : "Live source contribution.";
                  })()}
                </small>
              </div>
              <div className="overview-insight-links">
                <Link
                  href={
                    activeOverviewWidget === "cons"
                      ? "/dashboards/consumption"
                      : activeOverviewWidget === "balance"
                        ? "/dashboards/grid"
                        : activeOverviewWidget === "renew" || activeOverviewWidget === "mix:Hydro"
                          ? "/dashboards/hydro"
                          : "/dashboards/generation"
                  }
                  className="overview-insight-link"
                >
                  Open detailed dashboard
                </Link>
                <Link href="/dashboards/markets" className="overview-insight-link">
                  18-zone spot prices
                </Link>
                <button
                  type="button"
                  className="inspector-close"
                  aria-label="Close overview widget details"
                  onClick={() => setActiveOverviewWidget(null)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </section>
        )}

        <section className="dashboard-grid">
          <article className="panel map-panel">
            <header className="panel-header">
              <div><p>REGIONAL VIEW</p><h2>Nordic & Baltic system</h2></div>
              <div className="map-header-meta">
                <span className="map-hint">Click arrow for flow or zone for spot price</span>
                <div className="map-zoom-controls" role="group" aria-label="Map zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom out map"
                    disabled={mapZoom <= 1}
                    onClick={() => setMapZoom((z) => clampMapZoom(z - 0.35))}
                  >
                    <Minus size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset map zoom"
                    disabled={mapZoom <= 1}
                    className="tabular-nums"
                    onClick={() => {
                      setMapZoom(1);
                      setMapFocus(null);
                    }}
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    <span>{Math.round(mapZoom * 100)}%</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in map"
                    disabled={mapZoom >= 2.2}
                    onClick={() => setMapZoom((z) => clampMapZoom(z + 0.35))}
                  >
                    <Plus size={13} aria-hidden="true" />
                  </button>
                </div>
                <span className="live-badge">
                  <i />{" "}
                  {feedState === "live"
                    ? "LIVE TELEMETRY"
                    : feedState === "unavailable"
                      ? "SOURCE UNAVAILABLE"
                      : "SYNCING LIVE"}
                </span>
              </div>
            </header>
            <div ref={mapBodyRef} className={selectedCorridor || selectedZone ? "map-panel-body has-inspector" : "map-panel-body"}>
              <div className="region-map reference-map" role="region" aria-label="Nordic and Baltic transmission map">
                <div className="reference-map-stage">
                  <svg viewBox={`${mapViewBox.x} ${mapViewBox.y} ${mapViewBox.width} ${mapViewBox.height}`} preserveAspectRatio="xMidYMid meet">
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
                    <rect x="-240" y="-120" width={BASE_MAP_WIDTH + 480} height={BASE_MAP_HEIGHT + 240} fill="url(#seaGrid)" pointerEvents="none" />
                    <g className="reference-countries" pointerEvents="none">
                      {geographicMap.countries.map((country) => <path key={country.name} className={country.name.toLowerCase().replaceAll(" ", "-")} d={country.path} />)}
                    </g>

                    <g className="reference-flows">
                      {geographicMap.flows.map(({ meta, start, end, ctrl, mid, labelX, labelY }) => {
                        const liveCorridor = liveCorridorMap.get(meta.id);
                        const display = liveCorridor
                          ? getCorridorDisplayFlow(liveCorridor, timeRange)
                          : { flowMw: Number.NaN, capacityMw: meta.nominalCapacityMw, utilizationPct: 0 };
                        const flowText = formatCorridorFlow(display.flowMw, unit);
                        const isLimited = liveCorridor ? liveCorridor.status === "limited" || display.utilizationPct >= 85 : false;
                        const isSelected = selectedCorridorId === meta.id;
                        const pathD = `M${start[0]},${start[1]} Q${ctrl[0]},${ctrl[1]} ${end[0]},${end[1]}`;
                        const markerId = isSelected
                          ? "url(#flowArrowActive)"
                          : isLimited
                            ? "url(#flowArrowLimited)"
                            : "url(#flowArrowNormal)";
                        const toggleSelect = () => {
                          setSelectedZone(null);
                          setMapFocus(mid);
                          setSelectedCorridorId((curr) => (curr === meta.id ? null : meta.id));
                        };

                        return (
                          <g
                            key={meta.id}
                            data-corridor-id={meta.id}
                            className={[
                              "reference-flow-group",
                              isLimited ? "limited" : "normal",
                              isSelected ? "selected" : "",
                            ].filter(Boolean).join(" ")}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleSelect();
                            }}
                          >
                            <title>{`${meta.label}: ${flowText} (${Math.round(display.utilizationPct)}% of ${formatCorridorFlow(display.capacityMw, unit)} capacity) — Click for details`}</title>
                            <path d={pathD} className="reference-flow-hit" data-corridor-hit={meta.id} />
                            <circle cx={mid[0]} cy={mid[1]} r="7" fill="transparent" data-corridor-mid={meta.id} />
                            <circle cx={end[0]} cy={end[1]} r="8" className="reference-flow-arrow-hit" />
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
                              aria-label={`${meta.fromZone} to ${meta.toZone} interconnector: ${flowText}, ${Math.round(display.utilizationPct)}% of ${formatCorridorFlow(display.capacityMw, unit)} capacity. Click for details.`}
                              className="reference-flow-trigger"
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleSelect();
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  toggleSelect();
                                }
                              }}
                            >
                              <rect
                                x={round2(labelX - 22)}
                                y={round2(labelY - 8)}
                                width="44"
                                height="20"
                                rx="3"
                                fill="transparent"
                              />
                              <text x={labelX} y={labelY} className="reference-flow-label">{meta.label}</text>
                              <text x={labelX} y={round2(labelY + 9.5)} className="reference-flow-value">{flowText}</text>
                            </g>
                          </g>
                        );
                      })}
                    </g>
                    <g className="reference-zones">
                      {geographicMap.zones.map((zone) => {
                        const rawPrice = zonePriceMap[zone.name];
                        const priceEur = typeof rawPrice === "number" && Number.isFinite(rawPrice) ? rawPrice : null;
                        const tierMeta = classifyZonePriceTier(priceEur);
                        const priceLabel = formatCompactZonePrice(priceEur);
                        const isSelected = selectedZone === zone.name;
                        const isHovered = hoveredZone === zone.name;
                        const zx = zone.point[0];
                        const zy = zone.point[1];
                        const geo = NORDIC_ZONE_GEO[zone.name];

                        return (
                          <g
                            key={zone.name}
                            role="button"
                            tabIndex={0}
                            data-zone-id={zone.name}
                            aria-pressed={isSelected}
                            aria-label={`Inspect ${geo?.label ?? zone.name} zone spot price: ${priceEur !== null ? `${priceEur.toFixed(2)} EUR per MWh, ${tierMeta.label}` : "price unavailable"}`}
                            className={[
                              "reference-zone-node",
                              `tier-${tierMeta.tier}`,
                              isSelected ? "selected" : "",
                              isHovered ? "hovered" : "",
                            ].filter(Boolean).join(" ")}
                            onMouseEnter={() => setHoveredZone(zone.name)}
                            onMouseLeave={() => setHoveredZone((curr) => (curr === zone.name ? null : curr))}
                            onFocus={() => setHoveredZone(zone.name)}
                            onBlur={() => setHoveredZone((curr) => (curr === zone.name ? null : curr))}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleZoneSelect(zone.name);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                toggleZoneSelect(zone.name);
                              }
                            }}
                          >
                            <rect
                              x={round2(zx - 19)}
                              y={round2(zy - 10)}
                              width="38"
                              height="30"
                              rx="5"
                              className="reference-zone-hit"
                            />
                            {(isSelected || isHovered) && (
                              <circle
                                cx={zx}
                                cy={round2(zy + 2)}
                                r="21"
                                className="reference-zone-halo"
                              />
                            )}
                            <text x={zx} y={round2(zy - 1.5)} className="reference-zone-code">
                              {zone.name}
                            </text>
                            <rect
                              x={round2(zx - 16.5)}
                              y={round2(zy + 5.5)}
                              width="33"
                              height="12"
                              rx="3"
                              className={`reference-zone-pill tier-${tierMeta.tier}`}
                            />
                            <text
                              x={zx}
                              y={round2(zy + 11.7)}
                              className={`reference-zone-price tier-${tierMeta.tier}`}
                            >
                              {priceLabel}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                  {hoveredZonePreview && (
                    <div
                      className="map-zone-hover-card"
                      role="status"
                      aria-live="polite"
                      style={hoveredZonePreview.style}
                    >
                      <div className="map-zone-hover-head">
                        <strong>{hoveredZonePreview.label}</strong>
                        <span className={`zone-hover-tier tier-${hoveredZonePreview.summary.tier.tier}`}>
                          {hoveredZonePreview.summary.tier.shortLabel}
                        </span>
                      </div>
                      <div className="map-zone-hover-price tabular-nums">
                        <strong>
                          {hoveredZonePreview.summary.priceEur !== null
                            ? `${hoveredZonePreview.summary.priceEur.toFixed(2)} €/MWh`
                            : "— €/MWh"}
                        </strong>
                        {hoveredZonePreview.summary.deltaVsAvgEur !== null && (
                          <span>
                            {hoveredZonePreview.summary.deltaVsAvgEur >= 0 ? "+" : ""}
                            {hoveredZonePreview.summary.deltaVsAvgEur.toFixed(2)} € vs avg
                          </span>
                        )}
                      </div>
                      <div className="map-zone-hover-meta">
                        <span>
                          {hoveredZonePreview.summary.rank
                            ? `Rank #${hoveredZonePreview.summary.rank.position}/${hoveredZonePreview.summary.rank.total} · `
                            : ""}
                          {hoveredZonePreview.summary.connectedCorridors.length} links · {hoveredZonePreview.sourceMeta.provider}
                        </span>
                        <small>Click zone for 24h prices &amp; spreads</small>
                      </div>
                    </div>
                  )}
                </div>
                <div className="reference-map-caption">
                  <span>SE3 live spot</span>
                  <strong>{liveSpotEur !== null ? `${liveSpotEur.toFixed(2)} €` : "— €"}</strong>
                </div>
                <div className="map-legend">
                  <span><i className="link-normal" />Available flow</span>
                  <span><i className="link-limited" />Limited</span>
                  <span className="legend-divider" aria-hidden="true">|</span>
                  <span><b className="price-dot low" />&lt;30€</span>
                  <span><b className="price-dot moderate" />30–60€</span>
                  <span><b className="price-dot elevated" />60–100€</span>
                  <span><b className="price-dot high" />100€+</span>
                </div>
              </div>
              {selectedCorridor && (
                <InterconnectorInspector
                  key={`${selectedCorridor.id}-${timeRange}`}
                  corridor={selectedCorridor}
                  unit={unit}
                  defaultHorizon={timeRange}
                  onClose={() => setSelectedCorridorId(null)}
                />
              )}
              {!selectedCorridor && selectedZone && (
                <ZonePriceInspector
                  key={selectedZone}
                  zone={selectedZone}
                  zonePrices={zonePriceMap}
                  corridors={systemData?.corridors ?? []}
                  incidents={systemData?.incidents ?? []}
                  unit={unit}
                  onSelectCorridor={(corridorId) => {
                    setSelectedZone(null);
                    setSelectedCorridorId(corridorId);
                  }}
                  onClose={() => setSelectedZone(null)}
                />
              )}
            </div>
          </article>

          <article className="panel generation-panel">
            <header className="panel-header"><div><p>PRODUCTION MIX</p><h2>Generation & consumption · {timeRange}</h2></div><button onClick={() => setUnit((current) => current === "MW" ? "GW" : "MW")}>{unit} <ChevronDown size={14} /></button></header>
            <div className="chart-wrap">
              <div className="y-axis-col tabular-nums" aria-label={`Power axis in ${unit}`}>
                <span className="chart-axis-title">Power ({unit})</span>
                <div className="chart-axis-ticks">
                  {overviewYAxisTicks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{tick}</span>
                  ))}
                </div>
              </div>
              <div className="line-chart">
                <div className="grid-lines"><i /><i /><i /><i /></div>
                <svg viewBox="0 0 800 220" preserveAspectRatio="none" role="img" aria-label="Generation and consumption trend">
                  {curve?.generationPath && <path d={curve.generationPath} fill="none" stroke="#59a9ff" strokeWidth="3" />}
                  {curve?.consumptionPath && <path d={curve.consumptionPath} fill="none" stroke="#78d6a3" strokeWidth="3" strokeDasharray="7 6" />}
                </svg>
                <div className="x-labels">
                  {(curve?.ticks && curve.ticks.length > 0 ? curve.ticks : ["Syncing", "live", "series"]).map((tick, i) => (
                    <span key={`${tick}-${i}`}>{tick}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="chart-legend"><span><i className="blue" /> Generation</span><span><i className="green" /> Consumption</span></div>
          </article>

          <article className="panel mix-panel">
            <header className="panel-header">
              <div><p>GENERATION</p><h2>Source mix</h2></div>
              <Link href="/dashboards/generation">Production view</Link>
            </header>
            <div className="mix-content">
              <button
                type="button"
                className="donut donut-btn"
                aria-label={`Renewable share ${kpis?.renewablePct ?? 0} percent`}
                onClick={() => setActiveOverviewWidget((c) => (c === "renew" ? null : "renew"))}
              >
                <span><strong>{kpis ? `${kpis.renewablePct}%` : "—%"}</strong><small>Renewable</small></span>
              </button>
              <div className="mix-list">
                {mixList.length > 0
                  ? mixList.map((item) => {
                      const isSelected = selectedMixDetail?.item.label === item.label;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          className={`mix-item-btn${isSelected ? " is-selected" : ""}`}
                          aria-pressed={isSelected}
                          onClick={() =>
                            setSelectedMixSource((curr) => (curr === item.label ? null : item.label))
                          }
                        >
                          <span><i style={{ background: item.color }} />{item.label}</span>
                          <strong>{item.value}% · {formatMw(item.mw, unit)}</strong>
                        </button>
                      );
                    })
                  : <div className="text-xs text-[#8494a5]">{feedState === "unavailable" ? "Live mix unavailable" : "Syncing fuel mix…"}</div>}
              </div>
            </div>
            {selectedMixDetail && (
              <div
                className="mix-detail-card tabular-nums"
                role="region"
                aria-label={`${selectedMixDetail.item.label} production details`}
              >
                <div className="mix-detail-head">
                  <div className="mix-detail-title">
                    <i style={{ background: selectedMixDetail.item.color }} />
                    <strong>{selectedMixDetail.item.label} generation</strong>
                    <span>{selectedMixDetail.item.value}% share · {formatMw(selectedMixDetail.item.mw, unit)}</span>
                  </div>
                  <button
                    type="button"
                    className="inspector-close"
                    aria-label={`Close ${selectedMixDetail.item.label} production details`}
                    onClick={() => setSelectedMixSource(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
                <p className="mix-detail-desc">{selectedMixDetail.description}</p>
                <div className="mix-detail-stats">
                  <span>
                    Active notices:{" "}
                    <b>
                      {selectedMixDetail.outageCount > 0
                        ? `${selectedMixDetail.outageCount} (${formatMw(selectedMixDetail.unavailableMw, unit)} offline)`
                        : "0 REMIT outages"}
                    </b>
                  </span>
                  {selectedMixDetail.topOutage && (
                    <span>Top unit notice: <b>{selectedMixDetail.topOutage.affectedAsset}</b></span>
                  )}
                </div>
                <div className="mix-detail-links">
                  <Link
                    href={`/dashboards/generation?source=${encodeURIComponent(selectedMixDetail.item.label)}`}
                    className="mix-detail-primary-link"
                  >
                    Inspect {selectedMixDetail.item.label} in Generation dashboard
                    <ChevronRight size={13} aria-hidden="true" />
                  </Link>
                  {selectedMixDetail.item.label === "Hydro" && (
                    <Link href="/dashboards/hydro" className="mix-detail-secondary-link">
                      Hydro storage &amp; inflows
                    </Link>
                  )}
                  {(selectedMixDetail.item.label === "Wind" || selectedMixDetail.item.label === "Solar") && (
                    <Link href="/dashboards/weather" className="mix-detail-secondary-link">
                      Weather resource forecast
                    </Link>
                  )}
                  {selectedMixDetail.outageCount > 0 && (
                    <Link href="/dashboards/incidents" className="mix-detail-secondary-link">
                      REMIT outage log
                    </Link>
                  )}
                </div>
              </div>
            )}
          </article>

          <article className="panel incidents-panel">
            <header className="panel-header">
              <div>
                <p>SYSTEM STATUS · NORD POOL UMM</p>
                <h2>Active incidents</h2>
              </div>
              <div className="incidents-header-actions">
                <span className="incidents-count tabular-nums">{filteredIncidents.length} active</span>
                <Link href="/dashboards/incidents" className="text-button">View all</Link>
              </div>
            </header>

            <div className={selectedIncident && selectedIncidentContext ? "incidents-body has-selection" : "incidents-body"}>
              <div className="incidents-list">
                {filteredIncidents.length === 0 ? (
                  <div className="incident-empty">
                    <span className="severity low">—</span>
                    <div>
                      <strong>{feedState === "loading" ? "Loading live UMM feed…" : "No matching active incidents"}</strong>
                      <small>{feedState === "loading" ? "Nord Pool REMIT notices syncing" : "Adjust country or search query"}</small>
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
                            {incident.unavailabilityType ? ` · ${incident.unavailabilityType}` : ""}
                          </small>
                          <small className="incident-sub-line">
                            {incident.affectedAsset}
                            {incident.fuelType ? ` · ${incident.fuelType}` : ""} · Est. return {incident.expectedResolution}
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

              {selectedIncident && selectedIncidentContext && (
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
                        <span>{selectedIncident.unavailabilityType ?? "Operational"}</span>
                        {selectedIncident.fuelType && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{selectedIncident.fuelType}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{selectedIncidentContext.timing.label}</span>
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

                  <p className="incident-detail-summary">{selectedIncidentContext.impact.headline}</p>

                  {selectedIncident.installedMw && selectedIncident.installedMw > 0 && (
                    <div className="incident-capacity-box tabular-nums">
                      <div className="incident-capacity-labels">
                        <span>Unit / link capacity unavailable</span>
                        <strong>
                          {formatMw(selectedIncident.impactMw, unit)} / {formatMw(selectedIncident.installedMw, unit)}
                          {selectedIncidentContext.impact.unitOutagePct !== null
                            ? ` (${selectedIncidentContext.impact.unitOutagePct}% offline)`
                            : ""}
                        </strong>
                      </div>
                      <div className="incident-capacity-track" role="progressbar" aria-label="Outage capacity ratio" aria-valuenow={selectedIncidentContext.impact.unitOutagePct ?? 0} aria-valuemin={0} aria-valuemax={100}>
                        <div
                          className={`incident-capacity-fill ${selectedIncident.level}`}
                          style={{ width: `${Math.min(100, Math.max(4, selectedIncidentContext.impact.unitOutagePct ?? 0))}%` }}
                        />
                      </div>
                      <small>
                        Remaining available: {formatMw(selectedIncident.availableMw ?? Math.max(0, selectedIncident.installedMw - selectedIncident.impactMw), unit)}
                      </small>
                    </div>
                  )}

                  <div className="incident-detail-grid tabular-nums">
                    <div>
                      <span>Area & Zone</span>
                      <strong>{selectedIncidentContext.geo.zoneLabel} · {selectedIncident.country}</strong>
                    </div>
                    <div>
                      <span>Impacted capacity</span>
                      <strong>{formatMw(selectedIncident.impactMw, unit)}</strong>
                    </div>
                    <div>
                      <span>Asset & TSO</span>
                      <strong>
                        {selectedIncident.unitName && selectedIncident.unitName !== selectedIncident.affectedAsset
                          ? `${selectedIncident.affectedAsset} (${selectedIncident.unitName})`
                          : selectedIncident.affectedAsset}{" "}
                        · {selectedIncident.tso}
                      </strong>
                    </div>
                    <div>
                      <span>Active window</span>
                      <strong>
                        {selectedIncident.startedAt} → {selectedIncident.expectedResolution} ({selectedIncidentContext.timing.durationLabel})
                      </strong>
                    </div>
                    <div>
                      <span>Share of area output</span>
                      <strong>
                        {selectedIncidentContext.impact.pctOfAreaGeneration}% of live generation
                      </strong>
                    </div>
                    <div>
                      <span>REMIT filing</span>
                      <strong>
                        {selectedIncident.version ? `v${selectedIncident.version}` : "Live UMM"}
                        {selectedIncident.acerId ? ` · ACER ${selectedIncident.acerId}` : ` · ${selectedIncident.status}`}
                      </strong>
                    </div>
                  </div>

                  {(selectedIncident.reason || selectedIncident.remarks) && (
                    <div className="incident-remarks-box">
                      {selectedIncident.reason && (
                        <p>
                          <strong>Reported cause:</strong> {selectedIncident.reason}
                        </p>
                      )}
                      {selectedIncident.remarks && (
                        <p>
                          <strong>Operator remark:</strong> {selectedIncident.remarks}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="incident-impact-notes">
                    <p>
                      <strong>Production impact:</strong> {selectedIncidentContext.impact.productionEffect}
                    </p>
                    <p>
                      <strong>Distribution & flow effect:</strong> {selectedIncidentContext.impact.distributionEffect}
                    </p>
                  </div>

                  {selectedIncident.affectedCorridors && selectedIncident.affectedCorridors.length > 0 && (
                    <div className="incident-corridors-strip tabular-nums">
                      <span className="incident-corridors-label">Affected transmission borders:</span>
                      <div className="incident-corridors-items">
                        {selectedIncident.affectedCorridors.map((c) => (
                          <div key={c.name} className="incident-corridor-cell">
                            <strong>{c.name}</strong>
                            <small>
                              -{formatMw(c.unavailableMw, unit)} capped · {formatMw(c.availableMw, unit)} avail
                            </small>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="incident-detail-actions">
                    <div className="incident-action-left">
                      <button
                        type="button"
                        className="incident-map-btn"
                        onClick={() => focusMapFromIncident(selectedIncident)}
                      >
                        <MapPin size={13} aria-hidden="true" />
                        <span>
                          {selectedIncident.corridorId
                            ? `Inspect ${selectedIncident.corridorId.replace("-", "–")} on map`
                            : `Focus ${selectedIncidentContext.geo.zoneCode} on map`}
                        </span>
                      </button>
                      <Link
                        href={`/dashboards/incidents/${encodeURIComponent(selectedIncident.id)}`}
                        className="inspector-grid-link"
                      >
                        Open full incident report
                      </Link>
                    </div>
                    <div className="incident-action-right">
                      {selectedIncident.externalUrl && (
                        <a
                          href={selectedIncident.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inspector-grid-link inline-link"
                        >
                          <span>Nord Pool UMM</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                      <Link href="/dashboards/incidents" className="inspector-grid-link">
                        Incident log
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}
