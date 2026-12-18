"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { useOptionalAuth } from "@/components/auth-provider";
import {
  computeMarketPeriodMetrics,
  computeRegionalOverviewAnalytics,
  getMarketZoneDescriptor,
  MARKET_REGION_FILTERS,
  MARKET_ZONE_CATALOG,
  type MarketRegionGroup,
  type RegionalOverviewAnalytics,
  type ZoneOverviewSummary,
} from "@/lib/market-analytics";
import { buildYAxisTicks, formatEurAxisTick } from "@/lib/chart-axis";
import { pickAxisTicks } from "@/lib/time-granularity";
import {
  validateMarketPricesEnvelope,
  type ValidatedPricePoint as PricePoint,
} from "@/lib/providers/envelope-validation";
import { formatIsoDate, formatIsoDateTime } from "@/lib/timestamp-format";
import { isSupportedMapZone } from "@/lib/zone-prices";

type PriceResolution = "15m" | "1h" | "1d";

type MarketWidgetId =
  | "current"
  | "average"
  | "volatility"
  | "peak"
  | "spread"
  | "arbitrage";

interface MarketOverviewApiResponse {
  status?: string;
  dataStatus?: string;
  updatedAt?: string;
  zones?: ZoneOverviewSummary[];
  analytics?: RegionalOverviewAnalytics;
}

const REGION_GROUPS_ORDER: Array<Exclude<MarketRegionGroup, "All">> = [
  "Sweden",
  "Norway",
  "Denmark",
  "Finland & Baltics",
  "Borders (DE · PL · GB)",
];

function formatSignedEur(val: number | null | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  return `${val >= 0 ? "+" : ""}${val.toFixed(2)} €/MWh`;
}

export function MarketPrices() {
  const auth = useOptionalAuth();
  const [localZone, setLocalZone] = useState<string | null>(null);
  const [resolution, setResolution] = useState<PriceResolution>("15m");
  const [regionFilter, setRegionFilter] = useState<MarketRegionGroup>("All");
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [overviewZones, setOverviewZones] = useState<ZoneOverviewSummary[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [activeWidget, setActiveWidget] = useState<MarketWidgetId | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "live" | "unavailable">("loading");
  const [overviewUpdatedAt, setOverviewUpdatedAt] = useState<string | null>(null);

  const preferredZone = auth?.preferences?.preferredZone;
  const zone =
    localZone ?? (preferredZone && isSupportedMapZone(preferredZone) ? preferredZone : "SE3");
  const zoneMeta = useMemo(() => getMarketZoneDescriptor(zone), [zone]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const url =
      resolution === "1d"
        ? `/api/markets/prices?zone=${encodeURIComponent(zone)}&range=7d`
        : `/api/markets/prices?zone=${encodeURIComponent(zone)}`;

    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!active || controller.signal.aborted) return;
        const validated = validateMarketPricesEnvelope(body);
        if (!response.ok || !validated) {
          setStatus("unavailable");
          setPoints([]);
          return;
        }
        setPoints(validated);
        setSelectedIndex(null);
        setStatus("live");
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setStatus("unavailable");
          setPoints([]);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [zone, resolution]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetch(`/api/markets/overview?zone=${encodeURIComponent(zone)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as MarketOverviewApiResponse | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.dataStatus === "live" && Array.isArray(body.zones) && body.zones.length > 0) {
          setOverviewZones(body.zones);
          if (body.updatedAt) setOverviewUpdatedAt(body.updatedAt);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      controller.abort();
    };
  }, [zone]);

  const displayedPoints = useMemo(() => {
    if (resolution === "1d") return points;
    const base = points.slice(0, 96);
    if (resolution === "15m" || base.length <= 24) return base;
    const byHour = new Map<string, PricePoint[]>();
    for (const item of base) {
      const hourKey = item.timestamp.slice(0, 13);
      const list = byHour.get(hourKey);
      if (list) list.push(item);
      else byHour.set(hourKey, [item]);
    }
    return Array.from(byHour.values()).map((bucket) => {
      const avg = bucket.reduce((sum, item) => sum + item.value, 0) / bucket.length;
      return { ...bucket[0], value: Math.round(avg * 100) / 100 };
    });
  }, [points, resolution]);

  const metrics = useMemo(
    () => computeMarketPeriodMetrics(displayedPoints, resolution),
    [displayedPoints, resolution],
  );

  const regional = useMemo(
    () => computeRegionalOverviewAnalytics(overviewZones, zone),
    [overviewZones, zone],
  );

  const visibleZoneCards = useMemo(() => {
    if (regionFilter === "All") return overviewZones;
    return overviewZones.filter((z) => z.group === regionFilter);
  }, [overviewZones, regionFilter]);

  const axisTicks = useMemo(() => {
    if (resolution === "1d") {
      return pickAxisTicks(
        displayedPoints.map((p) => formatIsoDate(p.timestamp)),
        5,
      );
    }
    if (displayedPoints.length >= 4) {
      return pickAxisTicks(
        displayedPoints.map((p) =>
          formatIsoDateTime(p.timestamp, {
            includeSeconds: false,
            preserveOffsetWallTime: true,
          }),
        ),
        4,
      );
    }
    return ["00:00", "06:00", "12:00", "18:00", "24:00"];
  }, [displayedPoints, resolution]);

  const inspectedPoint =
    selectedIndex !== null && displayedPoints[selectedIndex]
      ? displayedPoints[selectedIndex]
      : null;

  const selectedCorridor = useMemo(
    () =>
      selectedCorridorId
        ? regional.arbitragePairs.find((p) => p.corridorId === selectedCorridorId) ?? null
        : null,
    [regional.arbitragePairs, selectedCorridorId],
  );

  const selectZone = (nextZone: string) => {
    if (!isSupportedMapZone(nextZone) || nextZone === zone) return;
    setStatus("loading");
    setPoints([]);
    setSelectedIndex(null);
    setSelectedCorridorId(null);
    setLocalZone(nextZone);
    if (auth?.user && auth.preferences) {
      void auth.savePreferences({ ...auth.preferences, preferredZone: nextZone });
    }
  };

  const toggleKpiWidget = (id: MarketWidgetId) => {
    setSelectedCorridorId(null);
    setActiveWidget((curr) => (curr === id ? null : id));
  };

  const sourceName = points[0]?.source ?? zoneMeta.provider;
  const sourceUrl = points[0]?.sourceUrl ?? zoneMeta.sourceUrl;
  const averageLineBottomPct =
    metrics.average !== null &&
    metrics.minimum !== null &&
    metrics.maximum !== null &&
    metrics.maximum > metrics.minimum
      ? Math.min(90, Math.max(20, 20 + ((metrics.average - metrics.minimum) / (metrics.maximum - metrics.minimum)) * 70))
      : 45;

  const deltaVsRegional =
    metrics.current !== null && regional.regionalAverageEur !== null
      ? Number((metrics.current - regional.regionalAverageEur).toFixed(2))
      : null;

  const priceYTicks = useMemo(() => {
    if (metrics.minimum === null || metrics.maximum === null) {
      return ["—", "—", "—"];
    }
    const span = Math.max(0, metrics.maximum - metrics.minimum);
    if (span < 0.05) {
      return [
        formatEurAxisTick(metrics.maximum + 10, 20),
        formatEurAxisTick(metrics.maximum, 20),
        formatEurAxisTick(metrics.maximum - 10, 20),
      ];
    }
    return buildYAxisTicks(metrics.minimum, metrics.maximum, 3, (val) =>
      formatEurAxisTick(val, span),
    );
  }, [metrics.maximum, metrics.minimum]);

  return (
    <main className="market-shell">
      <header className="market-header">
        <div>
          <p>MARKET DATA · {zoneMeta.label.toUpperCase()}</p>
          <h1>Markets &amp; Prices</h1>
        </div>
        <div className="analytical-controls">
          <label>
            Zone
            <select
              value={zone}
              onChange={(event) => selectZone(event.target.value)}
              aria-label="Bidding zone"
            >
              {REGION_GROUPS_ORDER.map((group) => (
                <optgroup key={group} label={group}>
                  {MARKET_ZONE_CATALOG.filter((item) => item.group === group).map((item) => (
                    <option key={item.zone} value={item.zone}>
                      {item.zone} · {item.cityHint}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="range-control" role="group" aria-label="Price resolution">
            <button
              type="button"
              aria-pressed={resolution === "15m"}
              onClick={() => {
                setSelectedIndex(null);
                setResolution("15m");
              }}
            >
              15-min
            </button>
            <button
              type="button"
              aria-pressed={resolution === "1h"}
              onClick={() => {
                setSelectedIndex(null);
                setResolution("1h");
              }}
            >
              Hourly
            </button>
            <button
              type="button"
              aria-pressed={resolution === "1d"}
              onClick={() => {
                setSelectedIndex(null);
                setResolution("1d");
              }}
            >
              Daily
            </button>
          </div>
        </div>
      </header>

      <div className="telemetry-banner">
        <span>{status === "live" ? "Live spot auction" : status === "unavailable" ? "Feed unavailable" : "Syncing live auction…"}</span>
        <b>
          {zone} · {zoneMeta.country}
        </b>
        <small>
          {zoneMeta.market} · Source: {sourceName} · {regional.pricedCount > 0 ? `${regional.pricedCount}/18 European & Nordic zones active` : "Loading regional grid"}
        </small>
      </div>

      {status === "loading" && (
        <section className="market-state">
          Loading live spot prices for {zone} ({zoneMeta.country})…
        </section>
      )}
      {status === "unavailable" && (
        <section className="market-state">
          {sourceName} is unavailable for {zone}. No stale price is being substituted.
        </section>
      )}

      {status === "live" && (
        <>
          <section className="market-kpis" aria-label="Interactive market KPIs">
            <button
              type="button"
              className={`market-kpi-card${activeWidget === "current" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "current"}
              onClick={() => toggleKpiWidget("current")}
            >
              <span>{resolution === "1d" ? "Latest day avg" : "Current period"}</span>
              <strong>{metrics.current?.toFixed(2)} €/MWh</strong>
              <small>
                {metrics.consumerCentsKwh !== null ? `${metrics.consumerCentsKwh.toFixed(2)} c/kWh excl. VAT` : "Spot tier"}
                {metrics.percentileRankPct !== null ? ` · P${metrics.percentileRankPct}` : ""}
              </small>
            </button>

            <button
              type="button"
              className={`market-kpi-card${activeWidget === "average" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "average"}
              onClick={() => toggleKpiWidget("average")}
            >
              <span>{resolution === "1d" ? "7-day average" : "Daily average"}</span>
              <strong>{metrics.average?.toFixed(2)} €/MWh</strong>
              <small>
                {deltaVsRegional !== null
                  ? `${deltaVsRegional >= 0 ? "+" : ""}${deltaVsRegional.toFixed(1)} € vs 18-zone avg`
                  : `Across ${metrics.pointCount} intervals`}
              </small>
            </button>

            <button
              type="button"
              className={`market-kpi-card${activeWidget === "volatility" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "volatility"}
              onClick={() => toggleKpiWidget("volatility")}
            >
              <span>Intraday swing &amp; range</span>
              <strong>{metrics.spreadEur !== null ? `${metrics.spreadEur.toFixed(2)} €/MWh` : "—"}</strong>
              <small>
                {metrics.minimum?.toFixed(1)} → {metrics.maximum?.toFixed(1)} € · σ{" "}
                {metrics.stdDevEur?.toFixed(1) ?? "—"} €
              </small>
            </button>

            <button
              type="button"
              className={`market-kpi-card${activeWidget === "peak" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "peak"}
              onClick={() => toggleKpiWidget("peak")}
            >
              <span>Peak vs off-peak</span>
              <strong>
                {metrics.peakAvgEur !== null
                  ? `${metrics.peakAvgEur.toFixed(2)} €/MWh`
                  : `${metrics.maximum?.toFixed(2) ?? "—"} €/MWh`}
              </strong>
              <small>
                {metrics.offPeakAvgEur !== null
                  ? `Night ${metrics.offPeakAvgEur.toFixed(1)} € · ${metrics.peakOffPeakRatio ?? "—"}x ratio`
                  : `${metrics.lowHoursCount} low · ${metrics.highHoursCount} peak slots`}
              </small>
            </button>

            <button
              type="button"
              className={`market-kpi-card${activeWidget === "spread" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "spread"}
              onClick={() => toggleKpiWidget("spread")}
            >
              <span>18-zone regional spread</span>
              <strong>
                {regional.regionalSpreadEur !== null
                  ? `${regional.regionalSpreadEur.toFixed(2)} €/MWh`
                  : `${metrics.minimum?.toFixed(2)} / ${metrics.maximum?.toFixed(2)} €`}
              </strong>
              <small>
                {regional.lowestZone && regional.highestZone
                  ? `${regional.highestZone.zone} − ${regional.lowestZone.zone}${regional.activeZoneRank ? ` · Rank #${regional.activeZoneRank.position}/${regional.activeZoneRank.total}` : ""}`
                  : "Click to inspect extreme range"}
              </small>
            </button>

            <button
              type="button"
              className={`market-kpi-card${activeWidget === "arbitrage" ? " is-selected" : ""}`}
              aria-pressed={activeWidget === "arbitrage"}
              onClick={() => toggleKpiWidget("arbitrage")}
            >
              <span>Cross-border spread</span>
              <strong>
                {regional.topArbitrage
                  ? `+${regional.topArbitrage.absSpreadEur.toFixed(2)} €/MWh`
                  : "—"}
              </strong>
              <small>
                {regional.topArbitrage
                  ? `${regional.topArbitrage.cheaperZone} → ${regional.topArbitrage.dearerZone} (${regional.topArbitrage.corridorId})`
                  : "Click for interconnector spreads"}
              </small>
            </button>
          </section>

          {activeWidget && (
            <section
              className="market-insight-drawer"
              role="region"
              aria-label="Market insight detail"
            >
              <header className="market-drawer-head">
                <div>
                  <p>INTERACTIVE KPI DRILL-DOWN · {zone}</p>
                  <h3>
                    {activeWidget === "current" && `${zone} Current Spot & Consumer Tariff Context`}
                    {activeWidget === "average" && `${zone} Average vs 18 European & Nordic Bidding Zones`}
                    {activeWidget === "volatility" && `${zone} Volatility, Peak/Trough Timing & 3h Window`}
                    {activeWidget === "peak" && `${zone} Peak vs Off-Peak Block Profile`}
                    {activeWidget === "spread" && "18-Zone Price Merit Order & Regional Spread"}
                    {activeWidget === "arbitrage" && `${zone} Cross-Border Interconnector Spreads`}
                  </h3>
                </div>
                <button
                  type="button"
                  className="inspector-close"
                  aria-label="Close KPI insight"
                  onClick={() => setActiveWidget(null)}
                >
                  <X size={14} />
                </button>
              </header>

              {activeWidget === "current" && (
                <div className="market-drawer-grid tabular-nums">
                  <div>
                    <span>Spot price</span>
                    <strong>{metrics.current?.toFixed(2)} €/MWh</strong>
                    <small>Day-ahead wholesale market clearing price in {zone}.</small>
                  </div>
                  <div>
                    <span>Consumer energy equiv.</span>
                    <strong>
                      {metrics.consumerCentsKwh !== null ? `${metrics.consumerCentsKwh.toFixed(2)} EUR c/kWh` : "—"}
                    </strong>
                    <small>Pure wholesale spot energy component before grid fees, VAT, and retailer margin.</small>
                  </div>
                  <div>
                    <span>Period percentile</span>
                    <strong>{metrics.percentileRankPct !== null ? `P${metrics.percentileRankPct}` : "—"}</strong>
                    <small>
                      {zone} is {metrics.current !== null && metrics.average !== null && metrics.current > metrics.average ? "above" : "at or below"} its {resolution === "1d" ? "7-day" : "intraday"} mean ({metrics.average?.toFixed(2)} €/MWh).
                    </small>
                  </div>
                  <div>
                    <span>Range boundaries</span>
                    <strong>Min {metrics.minimum?.toFixed(2)} · Max {metrics.maximum?.toFixed(2)} €</strong>
                    <small>
                      Negative slots: {metrics.negativeHoursCount} · Low (&lt;30 €): {metrics.lowHoursCount} · Peak (&ge;100 €): {metrics.highHoursCount}
                    </small>
                  </div>
                </div>
              )}

              {activeWidget === "average" && (
                <div className="market-drawer-body">
                  <div className="market-drawer-summary tabular-nums">
                    <span>
                      {zone} mean: <strong>{metrics.average?.toFixed(2)} €/MWh</strong>
                    </span>
                    <span>
                      18-zone European/Nordic avg:{" "}
                      <strong>
                        {regional.regionalAverageEur !== null ? `${regional.regionalAverageEur.toFixed(2)} €/MWh` : "Syncing"}
                      </strong>
                    </span>
                    <span>
                      Minimum: <strong>{metrics.minimum?.toFixed(2)} €/MWh</strong> · Maximum:{" "}
                      <strong>{metrics.maximum?.toFixed(2)} €/MWh</strong>
                    </span>
                  </div>
                  {regional.rankedZones.length > 0 && (
                    <div className="market-spectrum-list tabular-nums">
                      {regional.rankedZones.map((item) => {
                        const maxVal = Math.max(10, ...(regional.rankedZones.map((r) => r.current ?? 0)));
                        const pct = Math.max(4, Math.min(100, ((item.current ?? 0) / maxVal) * 100));
                        return (
                          <button
                            key={item.zone}
                            type="button"
                            className={`market-spectrum-row${item.zone === zone ? " is-active" : ""}`}
                            onClick={() => selectZone(item.zone)}
                          >
                            <span className="spec-zone">{item.zone}</span>
                            <span className="spec-country">{item.country}</span>
                            <span className="spec-bar"><b style={{ width: `${pct}%` }} /></span>
                            <strong className="spec-val">{item.current?.toFixed(2)} €/MWh</strong>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeWidget === "volatility" && (
                <div className="market-drawer-grid tabular-nums">
                  <div>
                    <span>Trough &amp; lowest slot</span>
                    <strong>{metrics.minimum?.toFixed(2)} €/MWh</strong>
                    <small>
                      Occurred at{" "}
                      {metrics.troughPoint
                        ? resolution === "1d"
                          ? formatIsoDate(metrics.troughPoint.timestamp)
                          : formatIsoDateTime(metrics.troughPoint.timestamp, {
                              includeSeconds: true,
                              preserveOffsetWallTime: true,
                            })
                        : "—"}
                    </small>
                  </div>
                  <div>
                    <span>Peak &amp; highest slot</span>
                    <strong>{metrics.maximum?.toFixed(2)} €/MWh</strong>
                    <small>
                      Occurred at{" "}
                      {metrics.peakPoint
                        ? resolution === "1d"
                          ? formatIsoDate(metrics.peakPoint.timestamp)
                          : formatIsoDateTime(metrics.peakPoint.timestamp, {
                              includeSeconds: true,
                              preserveOffsetWallTime: true,
                            })
                        : "—"}
                    </small>
                  </div>
                  <div>
                    <span>Standard deviation (σ)</span>
                    <strong>{metrics.stdDevEur?.toFixed(2) ?? "—"} €/MWh</strong>
                    <small>
                      Coefficient of variation: {metrics.volatilityPct !== null ? `${metrics.volatilityPct}%` : "—"}
                    </small>
                  </div>
                  <div>
                    <span>Cheapest 3-hour window</span>
                    <strong>
                      {metrics.cheapestWindow3h
                        ? `${metrics.cheapestWindow3h.startTime}–${metrics.cheapestWindow3h.endTime} (${metrics.cheapestWindow3h.avgEur.toFixed(2)} €)`
                        : "Switch to 15-min or Hourly"}
                    </strong>
                    <small>Lowest continuous 3-hour cost block for EV or thermal load scheduling.</small>
                  </div>
                </div>
              )}

              {activeWidget === "peak" && (
                <div className="market-drawer-body">
                  {metrics.blocks.length > 0 ? (
                    <div className="market-block-grid tabular-nums">
                      {metrics.blocks.map((block) => (
                        <div key={block.id} className="market-block-card">
                          <span>{block.label}</span>
                          <small>{block.hoursLabel}</small>
                          <strong>{block.avgEur !== null ? `${block.avgEur.toFixed(2)} €/MWh` : "—"}</strong>
                          <small>
                            {block.minEur !== null && block.maxEur !== null
                              ? `${block.minEur.toFixed(1)} → ${block.maxEur.toFixed(1)} € (${block.count}h)`
                              : "No intervals"}
                          </small>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#9cb0c2]">
                      Time-of-day blocks are available in 15-min and Hourly resolution views. Current 7-day range spans {metrics.minimum?.toFixed(2)}–{metrics.maximum?.toFixed(2)} €/MWh.
                    </p>
                  )}
                </div>
              )}

              {activeWidget === "spread" && (
                <div className="market-drawer-body">
                  <div className="market-drawer-summary tabular-nums">
                    <span>
                      Highest:{" "}
                      <strong>
                        {regional.highestZone ? `${regional.highestZone.zone} (${regional.highestZone.current?.toFixed(2)} €)` : "—"}
                      </strong>
                    </span>
                    <span>
                      Lowest:{" "}
                      <strong>
                        {regional.lowestZone ? `${regional.lowestZone.zone} (${regional.lowestZone.current?.toFixed(2)} €)` : "—"}
                      </strong>
                    </span>
                    <span>
                      SE4 − SE1 corridor spread:{" "}
                      <strong>{formatSignedEur(regional.seNorthSouthSpreadEur)}</strong>
                    </span>
                  </div>
                  <div className="market-spectrum-list tabular-nums">
                    {regional.rankedZones.map((item, idx) => (
                      <button
                        key={item.zone}
                        type="button"
                        className={`market-spectrum-row${item.zone === zone ? " is-active" : ""}`}
                        onClick={() => selectZone(item.zone)}
                      >
                        <span className="spec-rank">#{idx + 1}</span>
                        <span className="spec-zone">{item.zone}</span>
                        <span className="spec-country">{item.label}</span>
                        <strong className="spec-val">{item.current?.toFixed(2)} €/MWh</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeWidget === "arbitrage" && (
                <div className="market-drawer-body">
                  <p className="mb-2 text-xs text-[#9cb0c2]">
                    Physical interconnector price spreads between live bidding zones (power normally flows from cheaper zone to dearer zone). Click any corridor pair to inspect or switch zone.
                  </p>
                  <div className="market-arbitrage-list tabular-nums">
                    {(regional.connectedArbitragePairs.length > 0
                      ? regional.connectedArbitragePairs
                      : regional.arbitragePairs.slice(0, 8)
                    ).map((pair) => (
                      <button
                        key={pair.corridorId}
                        type="button"
                        className={`market-arbitrage-row${pair.touchesActiveZone ? " is-local" : ""}`}
                        onClick={() => {
                          const targetPeer = pair.fromZone === zone ? pair.toZone : pair.fromZone;
                          selectZone(targetPeer);
                        }}
                      >
                        <div>
                          <strong>{pair.corridorId} · {pair.corridorName}</strong>
                          <small>
                            {pair.cheaperZone} ({Math.min(pair.fromPriceEur, pair.toPriceEur).toFixed(2)} €) →{" "}
                            {pair.dearerZone} ({Math.max(pair.fromPriceEur, pair.toPriceEur).toFixed(2)} €) ·{" "}
                            {pair.nominalCapacityMw} MW NTC
                          </small>
                        </div>
                        <span className="arb-spread">+{pair.absSpreadEur.toFixed(2)} €/MWh</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="price-panel">
            <header>
              <div>
                <p>
                  {resolution === "15m"
                    ? "DAY-AHEAD / 15-MINUTE"
                    : resolution === "1h"
                      ? "DAY-AHEAD / HOURLY AVERAGE"
                      : "DAY-AHEAD / 7-DAY DAILY AVERAGE"}
                </p>
                <h2>
                  {zone} spot price · {zoneMeta.cityHint}
                </h2>
              </div>
              <span className="live-price-badge">LIVE · {sourceName.toUpperCase()}</span>
            </header>
            <div className="price-bars-stage">
              <div className="price-y-axis tabular-nums" aria-label="Spot price Y-axis in EUR per MWh">
                <span className="chart-axis-title">Spot (€/MWh)</span>
                <div className="price-y-ticks">
                  {priceYTicks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{tick}</span>
                  ))}
                </div>
              </div>
              <div className="price-plot-col">
                <div className="price-bars-wrap">
                  {metrics.average !== null && (
                    <div
                      className="price-avg-line"
                      style={{ bottom: `calc(${averageLineBottomPct}% + 18px)` }}
                      aria-hidden="true"
                    >
                      <span>Avg {metrics.average.toFixed(1)} €</span>
                    </div>
                  )}
                  <div className="price-bars" role="img" aria-label={`${zone} spot price chart`}>
                    {displayedPoints.map((point, index) => {
                      const span =
                        metrics.maximum !== null && metrics.minimum !== null
                          ? metrics.maximum - metrics.minimum
                          : 0;
                      const height =
                        span > 0 ? 20 + ((point.value - metrics.minimum!) / span) * 70 : 45;
                      const labelTime =
                        resolution === "1d"
                          ? formatIsoDate(point.timestamp)
                          : formatIsoDateTime(point.timestamp, {
                              includeSeconds: true,
                              preserveOffsetWallTime: true,
                            });
                      const isHigh = point.value >= 100;
                      const isLow = point.value < 30;
                      return (
                        <i
                          key={`${point.timestamp}-${index}`}
                          role="button"
                          tabIndex={0}
                          className={isHigh ? "bar-high" : isLow ? "bar-low" : undefined}
                          aria-label={`${labelTime} ${point.value.toFixed(2)} EUR/MWh`}
                          style={{
                            height: `${height}%`,
                            opacity: selectedIndex === null || selectedIndex === index ? 1 : 0.48,
                          }}
                          title={`${labelTime} · ${point.value.toFixed(2)} €/MWh — Click to inspect interval`}
                          onClick={() => setSelectedIndex(index)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelectedIndex(index);
                            }
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="analytical-axis px-4 pb-2">
                  {axisTicks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{tick}</span>
                  ))}
                </div>
              </div>
            </div>
            {inspectedPoint && (
              <div
                className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-[#26394a] bg-[#0b151f] px-3 py-2 text-xs text-[#dceafa]"
                role="status"
              >
                <span>
                  Selected interval:{" "}
                  {resolution === "1d"
                    ? `${formatIsoDate(inspectedPoint.timestamp)} (daily avg)`
                    : formatIsoDateTime(inspectedPoint.timestamp, {
                        includeSeconds: true,
                        preserveOffsetWallTime: true,
                      })}
                  {metrics.average !== null &&
                    ` · ${inspectedPoint.value - metrics.average >= 0 ? "+" : ""}${(
                      inspectedPoint.value - metrics.average
                    ).toFixed(2)} € vs avg`}
                </span>
                <div className="flex items-center gap-3 tabular-nums">
                  <strong>{inspectedPoint.value.toFixed(2)} €/MWh</strong>
                  {selectedIndex !== null && selectedIndex > 0 && (
                    <button
                      type="button"
                      className="rounded border border-[#26394a] px-2 py-0.5 text-[11px] text-[#9ec2e6] hover:text-white"
                      onClick={() => setSelectedIndex((idx) => (idx !== null && idx > 0 ? idx - 1 : idx))}
                    >
                      Prev
                    </button>
                  )}
                  {selectedIndex !== null && selectedIndex < displayedPoints.length - 1 && (
                    <button
                      type="button"
                      className="rounded border border-[#26394a] px-2 py-0.5 text-[11px] text-[#9ec2e6] hover:text-white"
                      onClick={() =>
                        setSelectedIndex((idx) =>
                          idx !== null && idx < displayedPoints.length - 1 ? idx + 1 : idx,
                        )
                      }
                    >
                      Next
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {overviewZones.length > 0 && (
            <section
              className="mt-4 rounded-lg border border-[#1d2a36] bg-[#0e1721] p-4"
              aria-label="All 18 bidding zones comparison"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold tracking-widest text-[#71879a] uppercase">
                    EUROPEAN &amp; NORDIC SPOT SPECTRUM · ALL {overviewZones.length} ZONES
                  </p>
                  <h2 className="text-sm font-semibold text-[#edf3f7]">
                    All bidding zones live comparison
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  {regional.seNorthSouthSpreadEur !== null && (
                    <button
                      type="button"
                      onClick={() => toggleKpiWidget("spread")}
                      className="rounded border border-[#26394a] bg-[#0d161f] px-2.5 py-1 text-xs text-[#a6cdf2] hover:border-[#4ba8d1]"
                    >
                      SE4 − SE1 spread:{" "}
                      <strong>
                        {regional.seNorthSouthSpreadEur >= 0 ? "+" : ""}
                        {regional.seNorthSouthSpreadEur.toFixed(2)} €/MWh
                      </strong>
                    </button>
                  )}
                  {regional.regionalSpreadEur !== null && regional.lowestZone && regional.highestZone && (
                    <button
                      type="button"
                      onClick={() => toggleKpiWidget("spread")}
                      className="rounded border border-[#26394a] bg-[#0d161f] px-2.5 py-1 text-xs text-[#a6cdf2] hover:border-[#4ba8d1]"
                    >
                      {regional.highestZone.zone} − {regional.lowestZone.zone} spread:{" "}
                      <strong>+{regional.regionalSpreadEur.toFixed(2)} €/MWh</strong>
                    </button>
                  )}
                </div>
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter bidding zones by country">
                {MARKET_REGION_FILTERS.map((rf) => (
                  <button
                    key={rf.id}
                    type="button"
                    aria-pressed={regionFilter === rf.id}
                    onClick={() => setRegionFilter(rf.id)}
                    className={`rounded border px-2.5 py-1 text-xs transition ${
                      regionFilter === rf.id
                        ? "border-[#4ba8d1] bg-[#142636] text-[#edf3f7]"
                        : "border-[#1d2a36] bg-[#0b131c] text-[#8ea1b2] hover:border-[#2e485f]"
                    }`}
                  >
                    {rf.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                {visibleZoneCards.map((summary) => (
                  <button
                    key={summary.zone}
                    type="button"
                    aria-pressed={summary.zone === zone}
                    onClick={() => selectZone(summary.zone)}
                    className={`rounded border p-3 text-left transition tabular-nums ${
                      summary.zone === zone
                        ? "border-[#4ba8d1] bg-[#142636]"
                        : "border-[#1d2a36] bg-[#0b131c] hover:border-[#2e485f]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#8494a5]">
                      <span className="font-semibold text-[#cfe0ee]">{summary.zone}</span>
                      <span>{summary.country}</span>
                    </div>
                    <strong className="mt-1 block text-base text-[#edf3f7]">
                      {summary.current !== null ? `${summary.current.toFixed(2)} €/MWh` : "—"}
                    </strong>
                    <small className="mt-1 block text-[11px] text-[#8494a5]">
                      {summary.average !== null
                        ? `Avg ${summary.average.toFixed(1)} · ${summary.min?.toFixed(0)}–${summary.max?.toFixed(0)}€`
                        : summary.provider}
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {regional.arbitragePairs.length > 0 && (
            <section
              className="mt-4 rounded-lg border border-[#1d2a36] bg-[#0e1721] p-4"
              aria-label="Cross-border interconnector spreads"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold tracking-widest text-[#71879a] uppercase">
                    INTERCONNECTOR PRICE SPREADS
                  </p>
                  <h2 className="text-sm font-semibold text-[#edf3f7]">
                    {regional.connectedArbitragePairs.length > 0
                      ? `Connected borders for ${zone} & highest regional spreads`
                      : "Top cross-border arbitrage corridors"}
                  </h2>
                </div>
                <Link
                  href="/dashboards/grid"
                  className="inline-flex items-center gap-1 text-xs text-[#8ec8f5] hover:underline"
                >
                  Grid flows dashboard <ArrowRight size={13} />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
                {(regional.connectedArbitragePairs.length > 0
                  ? [
                      ...regional.connectedArbitragePairs,
                      ...regional.arbitragePairs
                        .filter((p) => !p.touchesActiveZone)
                        .slice(0, Math.max(0, 6 - regional.connectedArbitragePairs.length)),
                    ]
                  : regional.arbitragePairs.slice(0, 6)
                ).map((pair) => {
                  const isSelected = selectedCorridorId === pair.corridorId;
                  return (
                    <button
                      key={pair.corridorId}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedCorridorId((curr) =>
                          curr === pair.corridorId ? null : pair.corridorId,
                        )
                      }
                      className={`rounded border p-3 text-left transition ${
                        isSelected
                          ? "border-[#4ba8d1] bg-[#142636]"
                          : "border-[#1d2a36] bg-[#0b131c] hover:border-[#2e485f]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <strong className="text-[#edf3f7]">{pair.corridorId}</strong>
                        <span className="font-semibold text-[#78d6a3]">
                          +{pair.absSpreadEur.toFixed(2)} €/MWh
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#9cb0c2]">{pair.corridorName}</p>
                      <small className="mt-1 block text-[11px] text-[#7c92a6]">
                        {pair.fromZone} {pair.fromPriceEur.toFixed(1)}€ ↔ {pair.toZone}{" "}
                        {pair.toPriceEur.toFixed(1)}€ · Flow driver: {pair.cheaperZone} →{" "}
                        {pair.dearerZone}
                      </small>
                    </button>
                  );
                })}
              </div>

              {selectedCorridor && (
                <div
                  className="mt-3 rounded border border-[#2e678c] bg-[#0b151f] p-3 text-xs text-[#dceafa]"
                  role="region"
                  aria-label="Selected corridor price spread"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>
                      {selectedCorridor.corridorId} · {selectedCorridor.corridorName} (+
                      {selectedCorridor.absSpreadEur.toFixed(2)} €/MWh)
                    </strong>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectZone(selectedCorridor.cheaperZone)}
                        className="rounded border border-[#26394a] bg-[#11202e] px-2 py-1 text-[11px] text-[#a6cdf2] hover:border-[#4ba8d1]"
                      >
                        Switch to {selectedCorridor.cheaperZone}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectZone(selectedCorridor.dearerZone)}
                        className="rounded border border-[#26394a] bg-[#11202e] px-2 py-1 text-[11px] text-[#a6cdf2] hover:border-[#4ba8d1]"
                      >
                        Switch to {selectedCorridor.dearerZone}
                      </button>
                      <Link
                        href={`/?corridor=${encodeURIComponent(selectedCorridor.corridorId)}`}
                        className="rounded border border-[#2e678c] bg-[#163046] px-2 py-1 text-[11px] text-[#edf3f7] hover:bg-[#1c3e5a]"
                      >
                        Inspect corridor on map
                      </Link>
                    </div>
                  </div>
                  <p className="mt-1.5 text-[#9cb0c2]">
                    Cheaper exporter: {selectedCorridor.cheaperZone} → Higher importer:{" "}
                    {selectedCorridor.dearerZone} · Nominal link capacity:{" "}
                    {selectedCorridor.nominalCapacityMw.toLocaleString("en-US")} MW.
                  </p>
                </div>
              )}
            </section>
          )}

          <footer className="source-footer">
            <span>
              Source:{" "}
              <a href={sourceUrl} target="_blank" rel="noreferrer">
                {sourceName}
              </a>
            </span>
            <span>Day-ahead spot prices normalized to EUR/MWh; excludes VAT, grid tariffs and taxes.</span>
            {(points[0]?.retrievedAt || overviewUpdatedAt) && (
              <span>
                Updated:{" "}
                {formatIsoDateTime(points[0]?.retrievedAt ?? overviewUpdatedAt, {
                  includeSeconds: true,
                  utcSuffix: true,
                })}
              </span>
            )}
          </footer>
        </>
      )}
    </main>
  );
}
