"use client";

import { useEffect, useMemo, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import worldTopology from "@/lib/nordic-topology.json";
import { isGreatBritainPolygon, isMainlandDenmarkPolygon, isMainlandNorwayPolygon } from "@/lib/geography";
import {
  classifyCorrelationStrength,
  formatCorrelationR,
  type AlignedPriceLoadPoint,
  type CorrelationTimeSlice,
  type LagCorrelationItem,
  type LinearRegressionSummary,
} from "@/lib/correlation-analytics";
import { buildCountryZoneRegions, countryClipId } from "@/lib/correlation-map-geometry";
import { NORDIC_ZONE_GEO } from "@/lib/incidents-analytics";
import {
  BASE_MAP_HEIGHT,
  BASE_MAP_WIDTH,
  clampMapZoom,
  computeMapViewBox,
  projectToStagePercent,
} from "@/lib/overview-map";
import { isSupportedMapZone, SUPPORTED_MAP_ZONES } from "@/lib/zone-prices";
import {
  buildYAxisTicks,
  formatEurAxisTick,
  formatPowerAxisTick,
} from "@/lib/chart-axis";
import { formatIsoDateTime } from "@/lib/timestamp-format";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScatterChart,
  TrendingUp,
  X,
} from "lucide-react";

type HorizonRange = "24H" | "7D" | "30D";
type ChartMode = "timeline" | "scatter";
type CorrelationWidgetId = "pearson" | "slope" | "pred-price" | "pred-load";

interface ZoneCorrelationDetail {
  zone: string;
  label: string;
  country: string;
  priceProvider: string;
  loadProvider: string;
  historical: AlignedPriceLoadPoint[];
  predicted: AlignedPriceLoadPoint[];
  regression: LinearRegressionSummary;
  lagCorrelations: LagCorrelationItem[];
  tier: ReturnType<typeof classifyCorrelationStrength>;
}

interface CorrelationsApiPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  updatedAt: string;
  range: HorizonRange;
  resolution: "hourly" | "daily";
  selectedZone: string;
  zoneDetails: Record<string, ZoneCorrelationDetail>;
  timeScale: CorrelationTimeSlice[];
}

const CHART_WIDTH = 900;
const CHART_HEIGHT = 246;
const PAD_LEFT = 14;
const PAD_RIGHT = 14;
const PAD_TOP = 18;
const PAD_BOTTOM = 16;

const ZONE_GROUPS: Array<{ group: string; zones: readonly string[] }> = [
  { group: "Sweden", zones: ["SE1", "SE2", "SE3", "SE4"] },
  { group: "Norway", zones: ["NO1", "NO2", "NO3", "NO4", "NO5"] },
  { group: "Denmark", zones: ["DK1", "DK2"] },
  { group: "Finland & Baltics", zones: ["FI", "EE", "LV", "LT"] },
  { group: "Connected Borders", zones: ["DE", "PL", "GB"] },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatEur(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "— €/MWh";
  return `${val.toFixed(1)} €/MWh`;
}

function formatLoad(mw: number | null | undefined, unit: "GW" | "MW"): string {
  if (typeof mw !== "number" || !Number.isFinite(mw)) return `— ${unit}`;
  return unit === "GW" ? `${(mw / 1000).toFixed(2)} GW` : `${Math.round(mw).toLocaleString("en-US")} MW`;
}

function formatSlope(slope: number | null | undefined): string {
  if (typeof slope !== "number" || !Number.isFinite(slope)) return "— €/GW";
  return `${slope >= 0 ? "+" : ""}${slope.toFixed(1)} €/GW`;
}

function phaseLabel(phase: CorrelationTimeSlice["phase"]): string {
  if (phase === "historical") return "Historical Window";
  if (phase === "predicted") return "Predicted Horizon";
  return "Current (Now)";
}

export function PriceConsumptionCorrelations() {
  const [selectedZone, setSelectedZone] = useState<string>("SE3");
  const [range, setRange] = useState<HorizonRange>("24H");
  const [unit, setUnit] = useState<"GW" | "MW">("GW");
  const [chartMode, setChartMode] = useState<ChartMode>("timeline");
  const [activeWidget, setActiveWidget] = useState<CorrelationWidgetId | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [sliceIndex, setSliceIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const [mapZoom, setMapZoom] = useState(1);
  const [mapFocus, setMapFocus] = useState<[number, number] | null>(null);
  const [payload, setPayload] = useState<CorrelationsApiPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetch(`/api/energy/correlations?zone=SE3&range=${encodeURIComponent(range)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as CorrelationsApiPayload | null;
        if (!active || controller.signal.aborted) return;
        if (!res.ok || body?.dataStatus !== "live" || !body.zoneDetails) {
          setPayload(null);
          setFeedState("unavailable");
          return;
        }
        setPayload(body);
        setFeedState("live");
        setFocusedIndex(null);
        setSliceIndex(null);
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setPayload(null);
          setFeedState("unavailable");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [range]);

  const timeScale = useMemo(() => payload?.timeScale ?? [], [payload]);
  const defaultCurrentIdx = useMemo(() => {
    const idx = timeScale.findIndex((s) => s.phase === "current");
    return idx >= 0 ? idx : Math.max(0, timeScale.length - 1);
  }, [timeScale]);

  const activeSliceIdx =
    sliceIndex !== null && sliceIndex >= 0 && sliceIndex < timeScale.length
      ? sliceIndex
      : defaultCurrentIdx;
  const activeSlice = timeScale[activeSliceIdx] ?? null;
  const currentBaselineSlice = timeScale[defaultCurrentIdx] ?? null;

  useEffect(() => {
    if (!isPlaying || timeScale.length <= 1) return;
    const timer = window.setInterval(() => {
      setSliceIndex((prev) => {
        const current = prev === null ? defaultCurrentIdx : prev;
        if (current + 1 >= timeScale.length) {
          setIsPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 1100);
    return () => window.clearInterval(timer);
  }, [isPlaying, defaultCurrentIdx, timeScale.length]);

  const zoneDetail = payload?.zoneDetails[selectedZone] ?? null;

  const combinedSeries = useMemo<AlignedPriceLoadPoint[]>(() => {
    if (!zoneDetail) return [];
    return [...zoneDetail.historical, ...zoneDetail.predicted];
  }, [zoneDetail]);

  const predictedSummary = useMemo(() => {
    const preds = zoneDetail?.predicted ?? [];
    if (preds.length === 0) {
      return {
        avgPriceEur: null as number | null,
        avgLoadMw: null as number | null,
        peakPriceEur: null as number | null,
        dayAheadCount: 0,
      };
    }
    const avgPriceEur = preds.reduce((s, p) => s + p.priceEur, 0) / preds.length;
    const avgLoadMw = preds.reduce((s, p) => s + p.consumptionMw, 0) / preds.length;
    const peakPriceEur = Math.max(...preds.map((p) => p.priceEur));
    const dayAheadCount = preds.filter((p) => p.priceMethod === "day-ahead").length;
    return { avgPriceEur, avgLoadMw, peakPriceEur, dayAheadCount };
  }, [zoneDetail]);

  const timelineGeometry = useMemo(() => {
    if (combinedSeries.length === 0 || !zoneDetail) return null;

    const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
    const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const priceValues: number[] = [];
    const loadValues: number[] = [];
    for (const pt of combinedSeries) {
      priceValues.push(pt.priceEur);
      if (typeof pt.priceLowEur === "number") priceValues.push(pt.priceLowEur);
      if (typeof pt.priceHighEur === "number") priceValues.push(pt.priceHighEur);
      loadValues.push(pt.consumptionMw);
    }

    const rawPMin = Math.min(...priceValues);
    const rawPMax = Math.max(...priceValues);
    const pPad = Math.max(4, (rawPMax - rawPMin) * 0.14);
    const pMin = rawPMin - pPad;
    const pMax = rawPMax + pPad;
    const pSpan = Math.max(1, pMax - pMin);

    const rawLMin = Math.min(...loadValues);
    const rawLMax = Math.max(...loadValues);
    const lPad = Math.max(250, (rawLMax - rawLMin) * 0.16);
    const lMin = Math.max(0, rawLMin - lPad);
    const lMax = rawLMax + lPad;
    const lSpan = Math.max(1, lMax - lMin);

    const n = combinedSeries.length;
    const histCount = zoneDetail.historical.length;

    const points = combinedSeries.map((pt, idx) => {
      const x = n <= 1 ? PAD_LEFT + plotW / 2 : PAD_LEFT + (idx / (n - 1)) * plotW;
      const yPrice = PAD_TOP + (1 - (pt.priceEur - pMin) / pSpan) * plotH;
      const yLoad = PAD_TOP + (1 - (pt.consumptionMw - lMin) / lSpan) * plotH;
      const lowVal = typeof pt.priceLowEur === "number" ? pt.priceLowEur : pt.priceEur;
      const highVal = typeof pt.priceHighEur === "number" ? pt.priceHighEur : pt.priceEur;
      const yLow = PAD_TOP + (1 - (lowVal - pMin) / pSpan) * plotH;
      const yHigh = PAD_TOP + (1 - (highVal - pMin) / pSpan) * plotH;
      return {
        idx,
        x: round2(x),
        yPrice: round2(yPrice),
        yLoad: round2(yLoad),
        yLow: round2(yLow),
        yHigh: round2(yHigh),
        point: pt,
      };
    });

    const histPts = points.slice(0, histCount);
    const predAnchorStart = Math.max(0, histCount - 1);
    const predPts = histCount < points.length ? points.slice(predAnchorStart) : [];

    const toPath = (pts: typeof points, key: "yPrice" | "yLoad") =>
      pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p[key]}`).join(" ");

    const predBandPts = points.slice(Math.max(0, histCount - 1));
    const confidencePolygon =
      predBandPts.length >= 2
        ? [
            ...predBandPts.map((p) => `${p.x},${p.yHigh}`),
            ...[...predBandPts].reverse().map((p) => `${p.x},${p.yLow}`),
          ].join(" ")
        : "";

    const boundaryX = histCount > 0 && histCount < points.length ? points[histCount - 1].x : null;

    const tickStep = Math.max(1, Math.floor((n - 1) / 4));
    const xTicks: Array<{ idx: number; label: string; pct: number }> = [];
    for (let i = 0; i < n; i += tickStep) {
      xTicks.push({
        idx: i,
        label: points[i].point.label,
        pct: Math.min(93, Math.max(7, (points[i].x / CHART_WIDTH) * 100)),
      });
    }
    const lastAddedIdx = xTicks[xTicks.length - 1]?.idx ?? -1;
    if (n > 1 && n - 1 - lastAddedIdx >= Math.max(2, Math.floor(tickStep / 2))) {
      xTicks.push({
        idx: n - 1,
        label: points[n - 1].point.label,
        pct: Math.min(93, Math.max(7, (points[n - 1].x / CHART_WIDTH) * 100)),
      });
    }

    const priceTicks = buildYAxisTicks(pMin, pMax, 4, (v) =>
      formatEurAxisTick(v, pSpan),
    );
    const loadTicks = buildYAxisTicks(lMin, lMax, 4, (v) =>
      formatPowerAxisTick(v, unit, lSpan),
    );

    let sliceHighlight: { x1: number; x2: number; phase: CorrelationTimeSlice["phase"] } | null = null;
    if (
      activeSlice &&
      activeSlice.phase !== "current" &&
      activeSlice.startTimestamp &&
      activeSlice.endTimestamp &&
      points.length >= 2
    ) {
      const sMs = Date.parse(activeSlice.startTimestamp);
      const eMs = Date.parse(activeSlice.endTimestamp);
      if (!Number.isNaN(sMs) && !Number.isNaN(eMs)) {
        let firstIdx = points.findIndex((p) => Date.parse(p.point.timestamp) >= sMs - 1_800_000);
        if (firstIdx < 0) firstIdx = 0;
        let lastIdx = -1;
        for (let k = points.length - 1; k >= 0; k -= 1) {
          if (Date.parse(points[k].point.timestamp) <= eMs + 1_800_000) {
            lastIdx = k;
            break;
          }
        }
        if (lastIdx < firstIdx) lastIdx = Math.min(points.length - 1, firstIdx + 1);
        sliceHighlight = {
          x1: points[firstIdx].x,
          x2: Math.max(points[firstIdx].x + 6, points[lastIdx].x),
          phase: activeSlice.phase,
        };
      }
    }

    return {
      points,
      histPricePath: toPath(histPts, "yPrice"),
      histLoadPath: toPath(histPts, "yLoad"),
      predPricePath: toPath(predPts, "yPrice"),
      predLoadPath: toPath(predPts, "yLoad"),
      confidencePolygon,
      boundaryX,
      boundaryPct: boundaryX !== null ? (boundaryX / CHART_WIDTH) * 100 : null,
      sliceHighlight,
      xTicks,
      priceTicks,
      loadTicks,
    };
  }, [activeSlice, combinedSeries, unit, zoneDetail]);

  const scatterGeometry = useMemo(() => {
    if (combinedSeries.length === 0 || !zoneDetail) return null;

    const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
    const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const loads = combinedSeries.map((p) => p.consumptionMw);
    const prices = combinedSeries.map((p) => p.priceEur);

    const minL = Math.min(...loads);
    const maxL = Math.max(...loads);
    const spanL = Math.max(100, maxL - minL);
    const padLMin = Math.max(0, minL - spanL * 0.08);
    const padLMax = maxL + spanL * 0.08;
    const finalLSpan = Math.max(1, padLMax - padLMin);

    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const spanP = Math.max(4, maxP - minP);
    const padPMin = minP - spanP * 0.12;
    const padPMax = maxP + spanP * 0.12;
    const finalPSpan = Math.max(1, padPMax - padPMin);

    const points = combinedSeries.map((pt, idx) => {
      const x = PAD_LEFT + ((pt.consumptionMw - padLMin) / finalLSpan) * plotW;
      const y = PAD_TOP + (1 - (pt.priceEur - padPMin) / finalPSpan) * plotH;
      return {
        idx,
        x: round2(x),
        y: round2(y),
        point: pt,
      };
    });

    const reg = zoneDetail.regression;
    let fitLine: { x1: number; y1: number; x2: number; y2: number } | null = null;
    if (typeof reg.slopeEurPerGw === "number" && typeof reg.interceptEur === "number") {
      const p1 = reg.interceptEur + reg.slopeEurPerGw * (padLMin / 1000);
      const p2 = reg.interceptEur + reg.slopeEurPerGw * (padLMax / 1000);
      fitLine = {
        x1: round2(PAD_LEFT),
        y1: round2(PAD_TOP + (1 - (p1 - padPMin) / finalPSpan) * plotH),
        x2: round2(PAD_LEFT + plotW),
        y2: round2(PAD_TOP + (1 - (p2 - padPMin) / finalPSpan) * plotH),
      };
    }

    const priceTicks = buildYAxisTicks(padPMin, padPMax, 4, (v) =>
      formatEurAxisTick(v, finalPSpan),
    );
    const loadAxisLabels = [padLMin, (padLMin + padLMax) / 2, padLMax].map((v) =>
      unit === "GW" ? `${(v / 1000).toFixed(2)} GW` : `${Math.round(v).toLocaleString("en-US")} MW`,
    );

    return {
      points,
      fitLine,
      priceTicks,
      loadAxisLabels,
    };
  }, [combinedSeries, unit, zoneDetail]);

  const activePointIdx =
    focusedIndex !== null && combinedSeries[focusedIndex]
      ? focusedIndex
      : Math.max(0, (zoneDetail?.historical.length ?? 1) - 1);
  const activePoint = combinedSeries[activePointIdx] ?? null;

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
    ) as unknown as {
      features: Array<{ properties: { name: string }; type: "Feature"; geometry: never }>;
    };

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
              coordinates: geometry.coordinates.filter((polygon) =>
                isMainlandDenmarkPolygon(polygon as never),
              ),
            },
          };
        }
        if (country.properties.name === "Norway") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) =>
                isMainlandNorwayPolygon(polygon as never),
              ),
            },
          };
        }
        if (country.properties.name === "United Kingdom") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) =>
                isGreatBritainPolygon(polygon as never),
              ),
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
        [66, 16],
        [BASE_MAP_WIDTH - 46, BASE_MAP_HEIGHT - 64],
      ],
      fitBoundsFeature as never,
    );
    const path = geoPath(projection).digits(2);

    const zones = SUPPORTED_MAP_ZONES.map((zone) => {
      const geo = NORDIC_ZONE_GEO[zone];
      const pt = projection([geo.lon, geo.lat]) as [number, number];
      return {
        name: zone,
        label: geo.label,
        country: geo.country,
        point: [round2(pt[0]), round2(pt[1])] as [number, number],
      };
    });

    const regions = buildCountryZoneRegions(zones, BASE_MAP_WIDTH, BASE_MAP_HEIGHT);
    const regionsByCountry = new Map<string, typeof regions>();
    for (const r of regions) {
      const list = regionsByCountry.get(r.country);
      if (list) list.push(r);
      else regionsByCountry.set(r.country, [r]);
    }

    return {
      countries: selectedCountries.map((country) => ({
        name: country.properties.name,
        path: path(country as never) ?? "",
        clipId: countryClipId(country.properties.name),
        regions: regionsByCountry.get(country.properties.name) ?? [],
      })),
      zones,
    };
  }, []);

  const mapViewBox = useMemo(
    () => computeMapViewBox(mapZoom, mapFocus, BASE_MAP_WIDTH, BASE_MAP_HEIGHT),
    [mapFocus, mapZoom],
  );

  const hoveredSliceMetric = useMemo(() => {
    if (!hoveredZone || !activeSlice) return null;
    const zoneGeo = geographicMap.zones.find((z) => z.name === hoveredZone);
    const metric = activeSlice.zones[hoveredZone];
    if (!zoneGeo || !metric) return null;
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
    return { zone: hoveredZone, metric, style };
  }, [activeSlice, geographicMap.zones, hoveredZone, mapViewBox]);

  const rankedZonesInSlice = useMemo(() => {
    if (!activeSlice) return [];
    return Object.values(activeSlice.zones).sort((a, b) => {
      const ra = typeof a.pearsonR === "number" ? a.pearsonR : -2;
      const rb = typeof b.pearsonR === "number" ? b.pearsonR : -2;
      return rb - ra;
    });
  }, [activeSlice]);

  const sliceSummaryStats = useMemo(() => {
    if (!activeSlice) return null;
    const all = Object.values(activeSlice.zones);
    const valid = all.filter((z) => typeof z.pearsonR === "number") as Array<
      typeof all[number] & { pearsonR: number }
    >;
    const meanR =
      valid.length > 0 ? valid.reduce((s, z) => s + z.pearsonR, 0) / valid.length : null;
    const strongCount = valid.filter((z) => z.tier.tier === "strong-positive").length;
    const modCount = valid.filter((z) => z.tier.tier === "moderate-positive").length;
    const inverseCount = valid.filter((z) => z.tier.tier === "inverse").length;
    return { meanR, strongCount, modCount, inverseCount, activeCount: valid.length };
  }, [activeSlice]);

  const selectedZoneSliceMetric = activeSlice?.zones[selectedZone] ?? null;

  const activeSliceWindowMs = useMemo(() => {
    if (
      !activeSlice ||
      activeSlice.phase === "current" ||
      !activeSlice.startTimestamp ||
      !activeSlice.endTimestamp
    ) {
      return null;
    }
    const startMs = Date.parse(activeSlice.startTimestamp);
    const endMs = Date.parse(activeSlice.endTimestamp);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
    return { startMs: startMs - 1_800_000, endMs: endMs + 1_800_000 };
  }, [activeSlice]);

  const selectZoneFromMap = (zoneCode: string) => {
    if (!isSupportedMapZone(zoneCode)) return;
    setSelectedZone(zoneCode);
    setFocusedIndex(null);
    const zoneGeo = geographicMap.zones.find((z) => z.name === zoneCode);
    if (zoneGeo) {
      setMapFocus(zoneGeo.point);
    }
  };

  const handleChartPointerMove = (clientX: number, rect: DOMRect) => {
    if (combinedSeries.length === 0 || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (combinedSeries.length - 1));
    setFocusedIndex(idx);
  };

  return (
    <div className="corr-shell">
      <header className="corr-topbar">
        <div>
          <p className="eyebrow">SITUATIONAL AWARENESS · MARKET &amp; DEMAND</p>
          <h1>Price &amp; Load Correlations</h1>
        </div>
        <div className="corr-header-controls">
          <label className="corr-select-wrap">
            <span>Bidding Zone</span>
            <select
              aria-label="Correlation bidding zone"
              value={selectedZone}
              onChange={(e) => selectZoneFromMap(e.target.value)}
            >
              {ZONE_GROUPS.map((grp) => (
                <optgroup key={grp.group} label={grp.group}>
                  {grp.zones.map((z) => (
                    <option key={z} value={z}>
                      {NORDIC_ZONE_GEO[z]?.label ?? z}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="time-tabs" role="group" aria-label="Correlation horizon">
            {(["24H", "7D", "30D"] as const).map((h) => (
              <button
                key={h}
                type="button"
                className={range === h ? "time-chip active" : "time-chip"}
                aria-pressed={range === h}
                onClick={() => {
                  if (h === range) return;
                  setIsPlaying(false);
                  setFeedState("loading");
                  setRange(h);
                }}
              >
                {h}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="corr-unit-btn"
            aria-label={`Switch consumption unit (currently ${unit})`}
            onClick={() => setUnit((u) => (u === "GW" ? "MW" : "GW"))}
          >
            {unit}
          </button>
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

      <section className="corr-kpi-grid tabular-nums" aria-label="Price and consumption correlation metrics">
        <button
          type="button"
          className={`market-kpi-card${activeWidget === "pearson" ? " is-selected" : ""}`}
          aria-pressed={activeWidget === "pearson"}
          onClick={() => setActiveWidget((c) => (c === "pearson" ? null : "pearson"))}
        >
          <span>Pearson Correlation (r)</span>
          <strong>{formatCorrelationR(zoneDetail?.regression.pearsonR)}</strong>
          <small>
            {zoneDetail
              ? `${zoneDetail.tier.shortLabel} · R² ${((zoneDetail.regression.rSquared ?? 0) * 100).toFixed(0)}%`
              : "Computing zonal coupling"}
          </small>
        </button>

        <button
          type="button"
          className={`market-kpi-card${activeWidget === "slope" ? " is-selected" : ""}`}
          aria-pressed={activeWidget === "slope"}
          onClick={() => setActiveWidget((c) => (c === "slope" ? null : "slope"))}
        >
          <span>Demand Sensitivity</span>
          <strong>{formatSlope(zoneDetail?.regression.slopeEurPerGw)}</strong>
          <small>Marginal €/MWh per +1 GW load</small>
        </button>

        <button
          type="button"
          className={`market-kpi-card${activeWidget === "pred-price" ? " is-selected" : ""}`}
          aria-pressed={activeWidget === "pred-price"}
          onClick={() => setActiveWidget((c) => (c === "pred-price" ? null : "pred-price"))}
        >
          <span>Predicted Avg Price</span>
          <strong>{formatEur(predictedSummary.avgPriceEur)}</strong>
          <small>
            {predictedSummary.dayAheadCount > 0
              ? `${predictedSummary.dayAheadCount} day-ahead + elasticity intervals`
              : `${zoneDetail?.predicted.length ?? 0} forecast steps ahead`}
          </small>
        </button>

        <button
          type="button"
          className={`market-kpi-card${activeWidget === "pred-load" ? " is-selected" : ""}`}
          aria-pressed={activeWidget === "pred-load"}
          onClick={() => setActiveWidget((c) => (c === "pred-load" ? null : "pred-load"))}
        >
          <span>Predicted Consumption</span>
          <strong>{formatLoad(predictedSummary.avgLoadMw, unit)}</strong>
          <small>Diurnal harmonic + AR trajectory</small>
        </button>
      </section>

      {activeWidget && zoneDetail && (
        <section className="corr-insight-drawer" aria-label="Correlation metric insight">
          <div className="inspector-header">
            <div>
              <p className="eyebrow">CORRELATION &amp; FORECAST INSIGHT</p>
              <h3>
                {activeWidget === "pearson" && `${zoneDetail.label} — ${zoneDetail.tier.label}`}
                {activeWidget === "slope" && `Price-Demand Elasticity in ${zoneDetail.zone}`}
                {activeWidget === "pred-price" && `Predicted Spot Price Basis for ${zoneDetail.zone}`}
                {activeWidget === "pred-load" && `Forward Consumption Trajectory for ${zoneDetail.zone}`}
              </h3>
            </div>
            <button
              type="button"
              className="inspector-close"
              aria-label="Close correlation metric insight"
              onClick={() => setActiveWidget(null)}
            >
              <X size={14} />
            </button>
          </div>
          <p className="corr-drawer-copy">
            {activeWidget === "pearson" &&
              `${zoneDetail.tier.description}. Measured over ${zoneDetail.regression.sampleCount} historical aligned intervals from ${zoneDetail.priceProvider} and ${zoneDetail.loadProvider}. R² indicates ${((zoneDetail.regression.rSquared ?? 0) * 100).toFixed(1)}% of spot price variance tracks zonal electricity consumption directly.`}
            {activeWidget === "slope" &&
              `Ordinary Least Squares regression yields Price ≈ ${(zoneDetail.regression.interceptEur ?? 0).toFixed(1)} + ${(zoneDetail.regression.slopeEurPerGw ?? 0).toFixed(1)} × Load(GW) with residual RMSE ±${(zoneDetail.regression.rmseEur ?? 0).toFixed(1)} €/MWh.`}
            {activeWidget === "pred-price" &&
              `Published Nord Pool / ENTSO-E day-ahead auction prices are plotted verbatim where released (${predictedSummary.dayAheadCount} intervals); beyond auction cutoff, prices follow the zone's live consumption elasticity model with expanding ±1σ uncertainty bounds.`}
            {activeWidget === "pred-load" &&
              `Consumption is projected via periodic diurnal harmonics anchored by decaying autoregressive persistence from the latest observed regional load (${formatLoad(zoneDetail.historical[zoneDetail.historical.length - 1]?.consumptionMw, unit)}).`}
          </p>
        </section>
      )}

      {feedState === "unavailable" && (
        <div className="market-state" role="alert">
          Live correlation telemetry is temporarily unavailable from upstream TSO and market feeds.
        </div>
      )}

      {feedState === "loading" && payload && (
        <div className="corr-sync-banner" role="status" aria-live="polite">
          <i /> Syncing {range} historical &amp; predicted telemetry across all 18 bidding zones…
        </div>
      )}

      {zoneDetail && (
        <>
          <section className="corr-chart-panel tabular-nums" aria-label="Historical and predicted price vs consumption graph">
            <header className="corr-chart-header">
              <div>
                <p className="eyebrow">
                  HISTORICAL &amp; PREDICTED TRAJECTORY · {zoneDetail.zone} · {range} ·{" "}
                  {(range === "30D" ? "DAILY" : "HOURLY")}
                </p>
                <h2>{zoneDetail.label} — Spot Price vs. Consumption</h2>
                <p className="corr-chart-sub">
                  Solid curves trace {zoneDetail.historical.length} historical observations; vertical NOW marker transitions to {zoneDetail.predicted.length} predicted future steps (day-ahead auction + OLS load regression).
                </p>
              </div>
              <div className="corr-chart-mode-tabs" role="group" aria-label="Graph visualization mode">
                <button
                  type="button"
                  className={chartMode === "timeline" ? "corr-mode-btn active" : "corr-mode-btn"}
                  aria-pressed={chartMode === "timeline"}
                  onClick={() => setChartMode("timeline")}
                >
                  <TrendingUp size={13} aria-hidden="true" />
                  Timeline (Historical + Predicted)
                </button>
                <button
                  type="button"
                  className={chartMode === "scatter" ? "corr-mode-btn active" : "corr-mode-btn"}
                  aria-pressed={chartMode === "scatter"}
                  onClick={() => setChartMode("scatter")}
                >
                  <ScatterChart size={13} aria-hidden="true" />
                  Elasticity Scatter
                </button>
              </div>
            </header>

            <div className="corr-chart-legend">
              {chartMode === "timeline" ? (
                <>
                  <span><i className="leg-solid-blue" />Spot Price (Actual)</span>
                  <span><i className="leg-dashed-blue" />Spot Price (Predicted)</span>
                  <span><i className="leg-solid-green" />Consumption (Actual)</span>
                  <span><i className="leg-dashed-green" />Consumption (Predicted)</span>
                  <span><i className="leg-band" />Forecast Uncertainty (±1σ)</span>
                  {timelineGeometry?.sliceHighlight && activeSlice && (
                    <span className="corr-legend-slice">
                      <i className={`leg-slice phase-${activeSlice.phase}`} />
                      Map Time Slice: {activeSlice.windowLabel}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span><i className="leg-dot-blue" />Historical Intervals ({zoneDetail.historical.length})</span>
                  <span><i className="leg-dot-amber" />Predicted Intervals ({zoneDetail.predicted.length})</span>
                  <span><i className="leg-fit-line" />OLS Fit ({formatSlope(zoneDetail.regression.slopeEurPerGw)} · R² {((zoneDetail.regression.rSquared ?? 0) * 100).toFixed(0)}%)</span>
                  {activeSliceWindowMs && activeSlice && (
                    <span className="corr-legend-slice">
                      <i className={`leg-slice phase-${activeSlice.phase}`} />
                      Highlighted: {activeSlice.windowLabel}
                    </span>
                  )}
                </>
              )}
            </div>

            {combinedSeries.length < 2 && (
              <div className="corr-empty-chart" role="status">
                Insufficient overlapping spot price and load intervals returned for {zoneDetail.zone} on the {range} horizon.
              </div>
            )}

            {chartMode === "timeline" && timelineGeometry && combinedSeries.length >= 2 && (
              <div className={`weather-chart-stage has-right-axis${feedState === "loading" ? " is-updating" : ""}`}>
                <div className="weather-yaxis tabular-nums" aria-label="Spot price Y-axis (€/MWh)">
                  <span className="weather-yaxis-title">Spot (€/MWh)</span>
                  <div className="chart-axis-ticks">
                    {timelineGeometry.priceTicks.map((t, i) => <span key={i}>{t}</span>)}
                  </div>
                </div>
                <div className="weather-plot-column">
                  <div
                    className="corr-plot"
                    role="application"
                    tabIndex={0}
                    aria-label="Interactive historical and predicted spot price vs consumption chart"
                    onMouseMove={(e) => handleChartPointerMove(e.clientX, e.currentTarget.getBoundingClientRect())}
                    onClick={(e) => handleChartPointerMove(e.clientX, e.currentTarget.getBoundingClientRect())}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowLeft") {
                        e.preventDefault();
                        setFocusedIndex(Math.max(0, activePointIdx - 1));
                      } else if (e.key === "ArrowRight") {
                        e.preventDefault();
                        setFocusedIndex(Math.min(combinedSeries.length - 1, activePointIdx + 1));
                      }
                    }}
                  >
                    <div className="corr-plot-surface">
                      <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none">
                        {timelineGeometry.sliceHighlight && (
                          <>
                            <rect
                              x={timelineGeometry.sliceHighlight.x1}
                              y={PAD_TOP}
                              width={Math.max(4, timelineGeometry.sliceHighlight.x2 - timelineGeometry.sliceHighlight.x1)}
                              height={CHART_HEIGHT - PAD_TOP - PAD_BOTTOM}
                              fill={
                                timelineGeometry.sliceHighlight.phase === "predicted"
                                  ? "rgba(244, 184, 96, 0.14)"
                                  : "rgba(99, 170, 244, 0.16)"
                              }
                            />
                            <line
                              x1={timelineGeometry.sliceHighlight.x1}
                              y1={PAD_TOP}
                              x2={timelineGeometry.sliceHighlight.x1}
                              y2={CHART_HEIGHT - PAD_BOTTOM}
                              stroke={
                                timelineGeometry.sliceHighlight.phase === "predicted"
                                  ? "rgba(244, 184, 96, 0.55)"
                                  : "rgba(99, 170, 244, 0.55)"
                              }
                              strokeWidth="1"
                              strokeDasharray="3 3"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1={timelineGeometry.sliceHighlight.x2}
                              y1={PAD_TOP}
                              x2={timelineGeometry.sliceHighlight.x2}
                              y2={CHART_HEIGHT - PAD_BOTTOM}
                              stroke={
                                timelineGeometry.sliceHighlight.phase === "predicted"
                                  ? "rgba(244, 184, 96, 0.55)"
                                  : "rgba(99, 170, 244, 0.55)"
                              }
                              strokeWidth="1"
                              strokeDasharray="3 3"
                              vectorEffect="non-scaling-stroke"
                            />
                          </>
                        )}
                        {timelineGeometry.boundaryX !== null && (
                          <rect
                            x={timelineGeometry.boundaryX}
                            y={PAD_TOP}
                            width={Math.max(0, CHART_WIDTH - PAD_RIGHT - timelineGeometry.boundaryX)}
                            height={CHART_HEIGHT - PAD_TOP - PAD_BOTTOM}
                            fill="rgba(99, 170, 244, 0.06)"
                          />
                        )}
                        {timelineGeometry.confidencePolygon && (
                          <polygon
                            points={timelineGeometry.confidencePolygon}
                            fill="rgba(119, 189, 244, 0.14)"
                          />
                        )}
                        <path d={timelineGeometry.histLoadPath} fill="none" stroke="#78d6a3" strokeWidth="2.1" vectorEffect="non-scaling-stroke" />
                        <path d={timelineGeometry.predLoadPath} fill="none" stroke="#78d6a3" strokeWidth="2.1" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
                        <path d={timelineGeometry.histPricePath} fill="none" stroke="#63aaf4" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
                        <path d={timelineGeometry.predPricePath} fill="none" stroke="#63aaf4" strokeWidth="2.4" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                        {timelineGeometry.boundaryX !== null && (
                          <line
                            x1={timelineGeometry.boundaryX}
                            y1={PAD_TOP}
                            x2={timelineGeometry.boundaryX}
                            y2={CHART_HEIGHT - PAD_BOTTOM}
                            stroke="rgba(220, 234, 250, 0.45)"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                        {timelineGeometry.points[activePointIdx] && (
                          <line
                            x1={timelineGeometry.points[activePointIdx].x}
                            y1={PAD_TOP}
                            x2={timelineGeometry.points[activePointIdx].x}
                            y2={CHART_HEIGHT - PAD_BOTTOM}
                            stroke="rgba(136, 196, 244, 0.55)"
                            strokeWidth="1"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                      {timelineGeometry.points[activePointIdx] && (
                        <>
                          <span
                            className="corr-focus-dot is-price"
                            style={{
                              left: `${((timelineGeometry.points[activePointIdx].x / CHART_WIDTH) * 100).toFixed(2)}%`,
                              top: `${((timelineGeometry.points[activePointIdx].yPrice / CHART_HEIGHT) * 100).toFixed(2)}%`,
                            }}
                          />
                          <span
                            className="corr-focus-dot is-load"
                            style={{
                              left: `${((timelineGeometry.points[activePointIdx].x / CHART_WIDTH) * 100).toFixed(2)}%`,
                              top: `${((timelineGeometry.points[activePointIdx].yLoad / CHART_HEIGHT) * 100).toFixed(2)}%`,
                            }}
                          />
                        </>
                      )}
                      {timelineGeometry.boundaryPct !== null && (
                        <span
                          className="weather-now-marker"
                          style={{ left: `${timelineGeometry.boundaryPct.toFixed(1)}%` }}
                        >
                          NOW
                        </span>
                      )}
                    </div>
                    <div className="corr-x-axis" aria-hidden="true">
                      {timelineGeometry.xTicks.map((t) => (
                        <span key={t.idx} style={{ left: `${t.pct.toFixed(1)}%` }}>
                          {t.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="weather-yaxis is-right tabular-nums" aria-label={`Consumption Y-axis (${unit})`}>
                  <span className="weather-yaxis-title">Load ({unit})</span>
                  <div className="chart-axis-ticks">
                    {timelineGeometry.loadTicks.map((t, i) => <span key={i}>{t}</span>)}
                  </div>
                </div>
              </div>
            )}

            {chartMode === "scatter" && scatterGeometry && combinedSeries.length >= 2 && (
              <div className={`corr-scatter-stage${feedState === "loading" ? " is-updating" : ""}`}>
                <div className="weather-yaxis tabular-nums" aria-label="Spot price Y-axis (€/MWh)">
                  <span className="weather-yaxis-title">Spot (€/MWh)</span>
                  <div className="chart-axis-ticks">
                    {scatterGeometry.priceTicks.map((t, i) => <span key={i}>{t}</span>)}
                  </div>
                </div>
                <div className="corr-scatter-plot-col">
                  <div className="corr-plot">
                    <div className="corr-plot-surface">
                      <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none">
                        <defs>
                          <clipPath id="corrScatterClip">
                            <rect
                              x={PAD_LEFT}
                              y={PAD_TOP}
                              width={CHART_WIDTH - PAD_LEFT - PAD_RIGHT}
                              height={CHART_HEIGHT - PAD_TOP - PAD_BOTTOM}
                            />
                          </clipPath>
                        </defs>
                        {scatterGeometry.fitLine && (
                          <line
                            x1={scatterGeometry.fitLine.x1}
                            y1={scatterGeometry.fitLine.y1}
                            x2={scatterGeometry.fitLine.x2}
                            y2={scatterGeometry.fitLine.y2}
                            clipPath="url(#corrScatterClip)"
                            stroke="#9dd1f8"
                            strokeWidth="1.8"
                            strokeDasharray="6 4"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                      {scatterGeometry.points.map((pt) => {
                        const isActive = pt.idx === activePointIdx;
                        const isPred = pt.point.phase === "predicted";
                        const ptMs = Date.parse(pt.point.timestamp);
                        const inSlice =
                          !activeSliceWindowMs ||
                          (!Number.isNaN(ptMs) &&
                            ptMs >= activeSliceWindowMs.startMs &&
                            ptMs <= activeSliceWindowMs.endMs);
                        return (
                          <button
                            key={pt.idx}
                            type="button"
                            aria-label={`${formatIsoDateTime(pt.point.timestamp, { includeSeconds: true, utcSuffix: true })}: ${formatEur(pt.point.priceEur)} at ${formatLoad(pt.point.consumptionMw, unit)}`}
                            className={[
                              "corr-scatter-dot",
                              isPred ? "is-pred" : "is-hist",
                              isActive ? "is-active" : "",
                              inSlice ? "is-in-slice" : "is-out-slice",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            style={{
                              left: `${((pt.x / CHART_WIDTH) * 100).toFixed(2)}%`,
                              top: `${((pt.y / CHART_HEIGHT) * 100).toFixed(2)}%`,
                            }}
                            onMouseEnter={() => setFocusedIndex(pt.idx)}
                            onClick={() => setFocusedIndex(pt.idx)}
                          />
                        );
                      })}
                    </div>
                  </div>
                  <div className="corr-scatter-xaxis" aria-hidden="true">
                    {scatterGeometry.loadAxisLabels.map((lbl, idx) => (
                      <span key={idx}>{lbl}</span>
                    ))}
                  </div>
                  <div className="corr-scatter-xtitle">Consumption ({unit})</div>
                </div>
              </div>
            )}

            {activePoint && (
              <div className="weather-readout-bar" role="status" aria-live="polite">
                <div className="weather-readout-head">
                  <strong>
                    {formatIsoDateTime(activePoint.timestamp, {
                      includeSeconds: true,
                      utcSuffix: true,
                    })}
                  </strong>
                  <span className={activePoint.phase === "predicted" ? "corr-phase-pill is-pred" : "corr-phase-pill is-hist"}>
                    {activePoint.phase === "predicted"
                      ? activePoint.priceMethod === "day-ahead"
                        ? "Predicted · Day-Ahead Auction"
                        : "Predicted · Elasticity Model"
                      : "Historical · Actual"}
                  </span>
                  <span>·</span>
                  <b>{formatEur(activePoint.priceEur)}</b>
                  <span>vs</span>
                  <b>{formatLoad(activePoint.consumptionMw, unit)}</b>
                  {typeof activePoint.priceLowEur === "number" && typeof activePoint.priceHighEur === "number" && (
                    <span className="corr-band-note">
                      (90% band {activePoint.priceLowEur.toFixed(1)}–{activePoint.priceHighEur.toFixed(1)} €/MWh)
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="corr-lag-strip" aria-label="Cross-correlation across lead and lag steps">
              <span className="corr-lag-title">Lead / Lag Coupling</span>
              <div className="corr-lag-cells">
                {zoneDetail.lagCorrelations.map((lag) => {
                  const pct = lag.pearsonR !== null ? Math.min(100, Math.round(Math.abs(lag.pearsonR) * 100)) : 0;
                  const isZero = lag.lagSteps === 0;
                  return (
                    <div key={lag.lagSteps} className={`corr-lag-card${isZero ? " is-sync" : ""}`}>
                      <span>{lag.label}</span>
                      <strong>{formatCorrelationR(lag.pearsonR)}</strong>
                      <div className="corr-lag-bar">
                        <i
                          style={{ width: `${pct}%` }}
                          className={(lag.pearsonR ?? 0) >= 0 ? "pos" : "neg"}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="corr-map-workspace tabular-nums" aria-label="Spatial bidding zone correlation map and time scale">
            <div className="panel">
              <header className="corr-map-header">
                <div>
                  <p className="eyebrow">SPATIAL BIDDING ZONES · TIME-SCALED CORRELATION MAP</p>
                  <h2>18-Zone Price vs. Load Coupling Across Time</h2>
                </div>
              </header>

              {activeSlice && (
                <div className="corr-timescale-bar">
                  <div className="corr-timescale-top">
                    <div className="corr-timescale-meta">
                      <span
                        data-testid="corr-slice-phase"
                        className={`corr-phase-badge phase-${activeSlice.phase}`}
                      >
                        {phaseLabel(activeSlice.phase)}
                      </span>
                      <strong>{activeSlice.label}</strong>
                      <small>{activeSlice.windowLabel}</small>
                    </div>
                    <div className="corr-playback-controls">
                      <button
                        type="button"
                        aria-label="Step time scale backward"
                        disabled={activeSliceIdx <= 0}
                        onClick={() => {
                          setIsPlaying(false);
                          setSliceIndex(Math.max(0, activeSliceIdx - 1));
                        }}
                      >
                        <ChevronLeft size={14} aria-hidden="true" />
                        Back
                      </button>
                      <button
                        type="button"
                        className={isPlaying ? "is-playing" : undefined}
                        aria-label={isPlaying ? "Pause time scale playback" : "Play time scale playback"}
                        onClick={() => {
                          if (!isPlaying && activeSliceIdx >= timeScale.length - 1) {
                            setSliceIndex(0);
                          }
                          setIsPlaying((p) => !p);
                        }}
                      >
                        {isPlaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                        {isPlaying ? "Pause" : "Play"}
                      </button>
                      <button
                        type="button"
                        aria-label="Step time scale forward"
                        disabled={activeSliceIdx >= timeScale.length - 1}
                        onClick={() => {
                          setIsPlaying(false);
                          setSliceIndex(Math.min(timeScale.length - 1, activeSliceIdx + 1));
                        }}
                      >
                        Forward
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="corr-slider-wrap">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, timeScale.length - 1)}
                      step={1}
                      value={activeSliceIdx}
                      aria-label="Correlation map time scale"
                      onChange={(e) => {
                        setIsPlaying(false);
                        setSliceIndex(Number(e.target.value));
                      }}
                    />
                  </div>

                  <div className="corr-checkpoint-row" role="tablist" aria-label="Time scale checkpoints">
                    {timeScale.map((slice) => (
                      <button
                        key={slice.id}
                        type="button"
                        role="tab"
                        aria-selected={slice.index === activeSliceIdx}
                        className={[
                          "corr-checkpoint-btn",
                          `phase-${slice.phase}`,
                          slice.index === activeSliceIdx ? "active" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        onClick={() => {
                          setIsPlaying(false);
                          setSliceIndex(slice.index);
                        }}
                      >
                        {slice.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="reference-map corr-geo-map">
                <div className="reference-map-caption corr-map-caption-card">
                  <span>
                    {activeSlice ? `${phaseLabel(activeSlice.phase)} · ${activeSlice.label}` : "Bidding Zones"}
                  </span>
                  <strong className={`tier-${selectedZoneSliceMetric?.tier.tier ?? "unknown"}`}>
                    {selectedZoneSliceMetric
                      ? `${selectedZone} (${formatCorrelationR(selectedZoneSliceMetric.pearsonR)}) · ${selectedZoneSliceMetric.tier.shortLabel}`
                      : selectedZone}
                  </strong>
                  {sliceSummaryStats && (
                    <small>
                      Mean r {formatCorrelationR(sliceSummaryStats.meanR)} · {sliceSummaryStats.strongCount} Strong+ · {sliceSummaryStats.modCount} Mod+ · {sliceSummaryStats.inverseCount} Inv
                    </small>
                  )}
                </div>

                <div className="map-zoom-controls" role="group" aria-label="Correlation map zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom in correlation map"
                    disabled={mapZoom >= 2.2}
                    onClick={() => {
                      const zGeo = geographicMap.zones.find((z) => z.name === selectedZone);
                      if (!mapFocus && zGeo) setMapFocus(zGeo.point);
                      setMapZoom((z) => clampMapZoom(z + 0.35));
                    }}
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom out correlation map"
                    disabled={mapZoom <= 1}
                    onClick={() => {
                      const next = clampMapZoom(mapZoom - 0.35);
                      setMapZoom(next);
                      if (next <= 1) setMapFocus(null);
                    }}
                  >
                    <Minus size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset correlation map zoom"
                    disabled={mapZoom <= 1}
                    onClick={() => {
                      setMapZoom(1);
                      setMapFocus(null);
                    }}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>

                {hoveredSliceMetric && (
                  <div className="map-zone-hover-card" style={hoveredSliceMetric.style} role="tooltip">
                    <div className="map-zone-hover-head">
                      <strong>{hoveredSliceMetric.zone}</strong>
                      <span>{hoveredSliceMetric.metric.tier.shortLabel}</span>
                    </div>
                    <div className="map-zone-hover-price">
                      r = {formatCorrelationR(hoveredSliceMetric.metric.pearsonR)}
                      {(() => {
                        const baseR = currentBaselineSlice?.zones[hoveredSliceMetric.zone]?.pearsonR;
                        const curR = hoveredSliceMetric.metric.pearsonR;
                        if (
                          activeSlice &&
                          activeSlice.phase !== "current" &&
                          typeof baseR === "number" &&
                          typeof curR === "number"
                        ) {
                          const delta = curR - baseR;
                          return (
                            <em className="corr-hover-delta">
                              {" "}({delta >= 0 ? "+" : ""}{delta.toFixed(2)} vs Now)
                            </em>
                          );
                        }
                        return null;
                      })()}
                    </div>
                    <small>
                      {formatSlope(hoveredSliceMetric.metric.slopeEurPerGw)} · {formatEur(hoveredSliceMetric.metric.avgPriceEur)} · {formatLoad(hoveredSliceMetric.metric.avgConsumptionMw, unit)}
                    </small>
                  </div>
                )}

                <svg
                  viewBox={`${mapViewBox.x} ${mapViewBox.y} ${mapViewBox.width} ${mapViewBox.height}`}
                  aria-label="Regional bidding zone price-consumption correlation map"
                >
                  <defs>
                    <pattern id="corrSeaGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                      <path d="M32 0H0V32" fill="none" stroke="#d8e7e9" strokeWidth=".6" />
                    </pattern>
                    {geographicMap.countries.map((country) => (
                      <clipPath key={country.clipId} id={country.clipId}>
                        <path d={country.path} />
                      </clipPath>
                    ))}
                  </defs>
                  <rect
                    x="-240"
                    y="-120"
                    width={BASE_MAP_WIDTH + 480}
                    height={BASE_MAP_HEIGHT + 240}
                    fill="url(#corrSeaGrid)"
                    pointerEvents="none"
                  />
                  <g className="corr-base-countries" pointerEvents="none">
                    {geographicMap.countries.map((country) => (
                      <path key={country.name} d={country.path} />
                    ))}
                  </g>

                  <g className="corr-zone-regions">
                    {geographicMap.countries.map((country) => (
                      <g key={country.clipId} clipPath={`url(#${country.clipId})`}>
                        {country.regions.map((region) => {
                          const metric = activeSlice?.zones[region.name];
                          const tierClass = metric?.tier.tier ?? "unknown";
                          const isSelected = region.name === selectedZone;
                          const isHovered = region.name === hoveredZone;
                          return (
                            <path
                              key={region.name}
                              d={region.path}
                              data-corr-region={region.name}
                              className={[
                                "corr-zone-region",
                                `tier-${tierClass}`,
                                isSelected ? "is-selected" : "",
                                isHovered ? "is-hovered" : "",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              onMouseEnter={() => setHoveredZone(region.name)}
                              onMouseLeave={() => setHoveredZone((cur) => (cur === region.name ? null : cur))}
                              onClick={() => selectZoneFromMap(region.name)}
                            />
                          );
                        })}
                        {country.regions
                          .filter((region) => region.name === selectedZone)
                          .map((region) => (
                            <path
                              key={`${region.name}-sel`}
                              d={region.path}
                              className="corr-zone-region-selected-outline"
                              pointerEvents="none"
                            />
                          ))}
                      </g>
                    ))}
                  </g>

                  <g className="corr-country-outlines" pointerEvents="none">
                    {geographicMap.countries.map((country) => (
                      <path
                        key={country.name}
                        d={country.path}
                        className={country.name === zoneDetail.country ? "selected" : undefined}
                      />
                    ))}
                  </g>

                  <g className="reference-zones">
                    {geographicMap.zones.map((z) => {
                      const metric = activeSlice?.zones[z.name];
                      const rText = formatCorrelationR(metric?.pearsonR);
                      const baseR = currentBaselineSlice?.zones[z.name]?.pearsonR;
                      const deltaArrow =
                        activeSlice &&
                        activeSlice.phase !== "current" &&
                        typeof metric?.pearsonR === "number" &&
                        typeof baseR === "number"
                          ? metric.pearsonR - baseR >= 0.1
                            ? "↑"
                            : metric.pearsonR - baseR <= -0.1
                              ? "↓"
                              : ""
                          : "";
                      const tierClass = metric?.tier.tier ?? "unknown";
                      const isSelected = z.name === selectedZone;
                      const isHovered = z.name === hoveredZone;
                      const badgeText = deltaArrow ? `${rText}${deltaArrow}` : rText;
                      const pillW = badgeText.length >= 6 ? 41 : badgeText.length >= 5 ? 36 : 33;
                      const zx = z.point[0];
                      const zy = z.point[1];

                      return (
                        <g
                          key={z.name}
                          role="button"
                          tabIndex={0}
                          data-corr-zone={z.name}
                          aria-pressed={isSelected}
                          aria-label={`${z.name} price-load correlation ${rText}`}
                          className={`reference-zone-node${isSelected ? " selected" : ""}${isHovered ? " hovered" : ""}`}
                          onMouseEnter={() => setHoveredZone(z.name)}
                          onMouseLeave={() => setHoveredZone((cur) => (cur === z.name ? null : cur))}
                          onFocus={() => setHoveredZone(z.name)}
                          onBlur={() => setHoveredZone((cur) => (cur === z.name ? null : cur))}
                          onClick={() => selectZoneFromMap(z.name)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectZoneFromMap(z.name);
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
                          <text x={zx} y={round2(zy - 1.5)} className="reference-zone-code corr-map-code">
                            {z.name}
                          </text>
                          <rect
                            x={round2(zx - pillW / 2)}
                            y={round2(zy + 5.5)}
                            width={pillW}
                            height="12.5"
                            rx="3"
                            className={`corr-zone-pill tier-${tierClass}`}
                          />
                          <text x={zx} y={round2(zy + 11.9)} className="reference-zone-price">
                            {badgeText}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                </svg>

                <div className="map-legend">
                  <span><i className="corr-dot strong-positive" />Strong + (≥0.60)</span>
                  <span><i className="corr-dot moderate-positive" />Mod + (0.25–0.59)</span>
                  <span><i className="corr-dot neutral" />Weak (-0.25–0.24)</span>
                  <span><i className="corr-dot inverse" />Inverse (&lt;-0.25)</span>
                </div>
              </div>
            </div>

            <aside className="panel corr-side-panel">
              <header className="corr-map-header">
                <div>
                  <p className="eyebrow">ACTIVE SLICE BREAKDOWN · {activeSlice?.label ?? "Now"}</p>
                  <h2>{selectedZoneSliceMetric?.label ?? zoneDetail.label}</h2>
                </div>
              </header>

              {selectedZoneSliceMetric && (
                <div className="corr-slice-summary">
                  <div className="corr-slice-grid">
                    <div>
                      <span>Slice Pearson r</span>
                      <strong>{formatCorrelationR(selectedZoneSliceMetric.pearsonR)}</strong>
                      <small>{selectedZoneSliceMetric.tier.shortLabel}</small>
                    </div>
                    <div>
                      <span>Slice Elasticity</span>
                      <strong>{formatSlope(selectedZoneSliceMetric.slopeEurPerGw)}</strong>
                      <small>{selectedZoneSliceMetric.sampleCount} aligned pts</small>
                    </div>
                    <div>
                      <span>Slice Avg Price</span>
                      <strong>{formatEur(selectedZoneSliceMetric.avgPriceEur)}</strong>
                      <small>{zoneDetail.priceProvider}</small>
                    </div>
                    <div>
                      <span>Slice Avg Load</span>
                      <strong>{formatLoad(selectedZoneSliceMetric.avgConsumptionMw, unit)}</strong>
                      <small>{zoneDetail.loadProvider}</small>
                    </div>
                  </div>
                </div>
              )}

              <div className="corr-ranking-wrap">
                <p className="eyebrow">ALL 18 ZONES IN THIS TIME SLICE</p>
                <div className="corr-ranking-list" role="list" aria-label="18 bidding zone correlations in active time slice">
                  {rankedZonesInSlice.map((item) => {
                    const isSelected = item.zone === selectedZone;
                    const barWidth =
                      typeof item.pearsonR === "number"
                        ? Math.max(8, Math.round(Math.abs(item.pearsonR) * 100))
                        : 0;
                    return (
                      <button
                        key={item.zone}
                        type="button"
                        className={`corr-rank-row${isSelected ? " is-selected" : ""}`}
                        onClick={() => selectZoneFromMap(item.zone)}
                      >
                        <span className="corr-rank-code">{item.zone}</span>
                        <span className="corr-rank-country">{item.country}</span>
                        <span className="corr-rank-track" aria-hidden="true">
                          <i className={`tier-${item.tier.tier}`} style={{ width: `${barWidth}%` }} />
                        </span>
                        <strong className="corr-rank-val">{formatCorrelationR(item.pearsonR)}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </section>
        </>
      )}
    </div>
  );
}
