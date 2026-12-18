"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, ExternalLink, X } from "lucide-react";
import {
  buildYAxisTicks,
  computeCurveBounds,
  formatPowerAxisTick,
} from "@/lib/chart-axis";
import type { GenerationSourceDeepDive } from "@/lib/generation-analytics";
import { buildSvgCurvePath, pickAxisTicks } from "@/lib/time-granularity";

export type DetailTabId = "sources" | "sectors" | "economics" | "trends";
type TrendChartMode = "output" | "share" | "price";

interface GenerationSourceDetailProps {
  detail: GenerationSourceDeepDive;
  unit: "MW" | "GW";
  rangeLabel: string;
  onSelectCountry: (country: string) => void;
  onClose: () => void;
}

function formatPowerValue(mw: number, unit: "MW" | "GW"): string {
  if (unit === "GW") {
    return `${(mw / 1000).toFixed(mw >= 10_000 ? 1 : 2)} GW`;
  }
  return `${Math.round(mw).toLocaleString("en-US")} MW`;
}

function formatEurCompact(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) return `€${(amount / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `€${Math.round(amount / 1_000).toLocaleString("en-US")}k`;
  return `€${Math.round(amount).toLocaleString("en-US")}`;
}

export function GenerationSourceDetail({
  detail,
  unit,
  rangeLabel,
  onSelectCountry,
  onClose,
}: GenerationSourceDetailProps) {
  const [activeTab, setActiveTab] = useState<DetailTabId>("sources");
  const [selectedSubSourceRaw, setSelectedSubSourceRaw] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<TrendChartMode>("output");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const activeSubSource = useMemo(() => {
    if (!selectedSubSourceRaw) return detail.subSources[0] ?? null;
    return (
      detail.subSources.find((s) => s.rawName === selectedSubSourceRaw) ??
      detail.subSources[0] ??
      null
    );
  }, [detail.subSources, selectedSubSourceRaw]);

  const hasPriceCurve = useMemo(
    () => detail.trends.points.some((p) => typeof p.spotEurMwh === "number"),
    [detail.trends.points],
  );

  const effectiveTrendMode: TrendChartMode =
    trendMode === "price" && !hasPriceCurve ? "output" : trendMode;

  const trendChart = useMemo(() => {
    const pts = detail.trends.points;
    if (pts.length === 0) {
      return {
        primaryPath: "",
        rollingPath: "",
        axisTitle: effectiveTrendMode === "share" ? "Share (%)" : effectiveTrendMode === "price" ? "Price (€/MWh)" : `Power (${unit})`,
        yTicks: ["—", "—", "—", "—"],
        xTicks: ["No series"],
        coords: [] as Array<{ x: number; y: number }>,
        minVal: 0,
        maxVal: 100,
      };
    }

    const values = pts.map((p) => {
      if (effectiveTrendMode === "share") return p.sharePct;
      if (effectiveTrendMode === "price") return p.spotEurMwh ?? 0;
      return p.outputMw;
    });
    const rollingVals =
      effectiveTrendMode === "output" ? pts.map((p) => p.rollingAvgMw) : [];

    const bounds = computeCurveBounds([...values, ...rollingVals], {
      floorZero: effectiveTrendMode !== "price",
    });

    const width = 760;
    const height = 180;
    const padY = 20;
    const innerH = height - padY * 2;
    const span = Math.max(0.0001, bounds.max - bounds.min);

    const coords = values.map((val, idx) => ({
      x: pts.length === 1 ? width / 2 : (idx / (pts.length - 1)) * width,
      y: height - padY - ((val - bounds.min) / span) * innerH,
    }));

    const yTicks = buildYAxisTicks(bounds.min, bounds.max, 4, (val) => {
      if (effectiveTrendMode === "share") return `${val.toFixed(val < 10 ? 1 : 0)}%`;
      if (effectiveTrendMode === "price") return `${val.toFixed(0)} €`;
      return formatPowerAxisTick(val, unit, span);
    });

    return {
      primaryPath: buildSvgCurvePath(values, {
        width,
        height,
        padY,
        min: bounds.min,
        max: bounds.max,
      }),
      rollingPath:
        rollingVals.length > 0
          ? buildSvgCurvePath(rollingVals, {
              width,
              height,
              padY,
              min: bounds.min,
              max: bounds.max,
            })
          : "",
      axisTitle:
        effectiveTrendMode === "share"
          ? "Share (%)"
          : effectiveTrendMode === "price"
            ? "Spot (€/MWh)"
            : `Power (${unit})`,
      yTicks,
      xTicks: pickAxisTicks(
        pts.map((p) => p.label),
        5,
      ),
      coords,
      minVal: bounds.min,
      maxVal: bounds.max,
    };
  }, [detail.trends.points, effectiveTrendMode, unit]);

  const subSourceSparkline = useMemo(() => {
    const s = activeSubSource?.series ?? [];
    if (s.length < 2) return null;
    const vals = s.map((pt) => pt.value);
    const bounds = computeCurveBounds(vals, { floorZero: true });
    return buildSvgCurvePath(vals, {
      width: 260,
      height: 52,
      padY: 6,
      min: bounds.min,
      max: bounds.max,
    });
  }, [activeSubSource]);

  const costBandScale = useMemo(() => {
    const b = detail.economics.benchmark;
    const live = detail.economics.capturedPriceEurMwh ?? detail.economics.liveSpotEurMwh ?? 0;
    const min = Math.min(0, b.srmcRangeEurMwh[0], b.lcoeRangeEurMwh[0]);
    const max = Math.max(120, b.lcoeRangeEurMwh[1] * 1.15, b.srmcRangeEurMwh[1] * 1.15, live * 1.15);
    const toPct = (v: number) => Math.max(0, Math.min(100, ((v - min) / Math.max(1, max - min)) * 100));
    return {
      min,
      max,
      srmcLeft: toPct(b.srmcRangeEurMwh[0]),
      srmcWidth: Math.max(2, toPct(b.srmcRangeEurMwh[1]) - toPct(b.srmcRangeEurMwh[0])),
      lcoeLeft: toPct(b.lcoeRangeEurMwh[0]),
      lcoeWidth: Math.max(2, toPct(b.lcoeRangeEurMwh[1]) - toPct(b.lcoeRangeEurMwh[0])),
      liveLeft: toPct(live),
      hasLive: detail.economics.capturedPriceEurMwh !== null || detail.economics.liveSpotEurMwh !== null,
    };
  }, [detail.economics]);

  const hoveredPoint =
    hoverIdx !== null && detail.trends.points[hoverIdx]
      ? detail.trends.points[hoverIdx]
      : null;

  const MomentumIcon =
    detail.trends.momentum === "Rising"
      ? ArrowUpRight
      : detail.trends.momentum === "Falling"
        ? ArrowDownRight
        : ArrowRight;

  return (
    <section
      className="gen-detail-shell tabular-nums"
      role="region"
      aria-label="Generation widget details"
    >
      <div className="gen-detail-header">
        <div className="gen-detail-title-group">
          <span
            className="gen-detail-swatch"
            style={{ background: detail.color }}
            aria-hidden="true"
          />
          <div>
            <p className="gen-detail-kicker">
              ENERGY SOURCE DEEP-DIVE · {detail.country.toUpperCase()} · {rangeLabel}
            </p>
            <h3>{detail.fuelLabel} Generation Contribution</h3>
            <p className="gen-detail-meta">
              {detail.primaryRole} · {detail.stats.shareOfMixPct}% of active generation mix ·{" "}
              {detail.stats.activeOutageCount} active UMM {detail.stats.activeOutageCount === 1 ? "notice" : "notices"}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="inspector-close"
          aria-label="Close widget details"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <p className="gen-detail-desc">{detail.description}</p>

      <div className="gen-detail-summary-strip">
        <div className="gen-summary-cell">
          <span className="gen-cell-label">Active output</span>
          <strong>{formatPowerValue(detail.stats.currentMw, unit)}</strong>
          <small>Period avg {formatPowerValue(detail.stats.periodAvgMw, unit)}</small>
        </div>
        <div className="gen-summary-cell">
          <span className="gen-cell-label">Installed capacity</span>
          <strong>
            {detail.stats.installedMw !== null
              ? formatPowerValue(detail.stats.installedMw, unit)
              : "—"}
          </strong>
          <small>
            {detail.stats.capacityFactorPct !== null
              ? `${detail.stats.capacityFactorPct}% capacity factor`
              : `${detail.stats.spareHeadroomMw !== null ? formatPowerValue(detail.stats.spareHeadroomMw, unit) : "Fleet capacity unavailable"}`}
          </small>
        </div>
        <div className="gen-summary-cell">
          <span className="gen-cell-label">Captured price ({detail.economics.priceZone})</span>
          <strong>
            {detail.economics.capturedPriceEurMwh !== null
              ? `${detail.economics.capturedPriceEurMwh.toFixed(2)} €/MWh`
              : "— €/MWh"}
          </strong>
          <small>
            {detail.economics.estimatedRevenueEurPerHour !== null
              ? `~${formatEurCompact(detail.economics.estimatedRevenueEurPerHour)}/h revenue`
              : "Live price feed pending"}
          </small>
        </div>
        <div className="gen-summary-cell">
          <span className="gen-cell-label">Period trend</span>
          <strong className={`gen-momentum gen-momentum-${detail.trends.momentum.toLowerCase()}`}>
            <MomentumIcon size={15} aria-hidden="true" />
            {detail.trends.momentum} ({detail.trends.deltaPct >= 0 ? "+" : ""}
            {detail.trends.deltaPct}%)
          </strong>
          <small>Volatility ±{detail.stats.volatilityPct}% · {detail.stats.intervalCount} intervals</small>
        </div>
      </div>

      <div className="gen-detail-tabs" role="tablist" aria-label={`${detail.fuelLabel} detail views`}>
        {([
          { id: "sources", label: `Sources & Assets (${detail.subSources.length})` },
          { id: "sectors", label: `Sectors & Regions (${detail.sectors.length})` },
          { id: "economics", label: "Price & Economics" },
          { id: "trends", label: "Trends & Stats" },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`gen-detail-tab${activeTab === tab.id ? " is-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "sources" && (
        <div className="gen-tab-content" role="tabpanel" aria-label="Actual producing sources and assets">
          <div className="gen-two-col">
            <div className="gen-col-block">
              <div className="gen-block-head">
                <h4>Live producing sub-sources</h4>
                <span>Click a sub-source to inspect</span>
              </div>
              <div className="gen-subsource-list">
                {detail.subSources.map((sub) => {
                  const isActive = activeSubSource?.rawName === sub.rawName;
                  return (
                    <button
                      key={sub.rawName}
                      type="button"
                      className={`gen-subsource-row${isActive ? " is-selected" : ""}`}
                      aria-pressed={isActive}
                      onClick={() => setSelectedSubSourceRaw(sub.rawName)}
                    >
                      <div className="gen-subsource-top">
                        <span className="gen-subsource-name">{sub.label}</span>
                        <span className="gen-subsource-val">
                          {formatPowerValue(sub.latestMw, unit)} · {sub.shareOfFuelPct}%
                        </span>
                      </div>
                      <div className="gen-subsource-bar">
                        <b
                          style={{
                            width: `${Math.max(2, Math.min(100, sub.shareOfFuelPct))}%`,
                            background: detail.color,
                          }}
                        />
                      </div>
                      <div className="gen-subsource-meta">
                        <span>{sub.sector}</span>
                        <span>
                          Avg {formatPowerValue(sub.avgMw, unit)} · Peak {formatPowerValue(sub.maxMw, unit)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeSubSource && (
              <div className="gen-col-block gen-subsource-spotlight">
                <div className="gen-block-head">
                  <h4>{activeSubSource.label}</h4>
                  <span>{activeSubSource.sector}</span>
                </div>
                <p className="gen-spotlight-desc">{activeSubSource.description}</p>
                <div className="gen-mini-stats">
                  <div>
                    <span>Role</span>
                    <strong>{activeSubSource.dispatchRole}</strong>
                  </div>
                  <div>
                    <span>Min / Max</span>
                    <strong>
                      {formatPowerValue(activeSubSource.minMw, unit)} – {formatPowerValue(activeSubSource.maxMw, unit)}
                    </strong>
                  </div>
                  <div>
                    <span>Installed cap</span>
                    <strong>
                      {activeSubSource.installedMw !== null
                        ? formatPowerValue(activeSubSource.installedMw, unit)
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Utilization</span>
                    <strong>
                      {activeSubSource.capacityFactorPct !== null
                        ? `${activeSubSource.capacityFactorPct}%`
                        : "—"}
                    </strong>
                  </div>
                </div>
                {subSourceSparkline && (
                  <div className="gen-sparkline-box">
                    <span className="gen-cell-label">Output trajectory ({activeSubSource.series.length} pts)</span>
                    <svg viewBox="0 0 260 52" preserveAspectRatio="none" role="img" aria-label={`${activeSubSource.label} trend`}>
                      <path d={subSourceSparkline} fill="none" stroke={detail.color} strokeWidth="2.5" />
                    </svg>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="gen-table-section">
            <div className="gen-block-head">
              <h4>Major producing stations & live availability</h4>
              <span>
                {detail.stations.length} reference stations ·{" "}
                {detail.stats.unavailableMw > 0
                  ? `${formatPowerValue(detail.stats.unavailableMw, unit)} reported unavailable`
                  : "0 MW reported unavailable"}
              </span>
            </div>
            {detail.stations.length > 0 ? (
              <div className="gen-table-wrap">
                <table className="gen-table">
                  <thead>
                    <tr>
                      <th>Station</th>
                      <th>Operator</th>
                      <th>Zone</th>
                      <th>Sector</th>
                      <th>Sub-source</th>
                      <th className="num">Capacity</th>
                      <th className="num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.stations.map((st) => (
                      <tr key={st.id}>
                        <td className="gen-station-name">
                          {st.activeIncidentId ? (
                            <Link href={`/dashboards/incidents/${encodeURIComponent(st.activeIncidentId)}`} className="gen-table-link">
                              {st.name} <ExternalLink size={11} aria-hidden="true" />
                            </Link>
                          ) : (
                            st.name
                          )}
                        </td>
                        <td>{st.operator}</td>
                        <td>{st.zone}</td>
                        <td>{st.sector}</td>
                        <td>{st.subSourceLabel}</td>
                        <td className="num">{formatPowerValue(st.capacityMw, unit)}</td>
                        <td className={`num gen-status-${st.status === "Active" ? "ok" : "warn"}`}>
                          {st.status === "Active"
                            ? "Active"
                            : `${st.status} (−${Math.round(st.unavailableMw)} MW)`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="gen-empty-note">No major {detail.fuelLabel.toLowerCase()} stations cataloged for {detail.country}.</p>
            )}
          </div>

          {detail.outages.length > 0 && (
            <div className="gen-table-section">
              <div className="gen-block-head">
                <h4>Active REMIT UMM notices affecting {detail.fuelLabel}</h4>
                <span>Sorted by capacity impact</span>
              </div>
              <div className="gen-outage-list">
                {detail.outages.slice(0, 6).map((inc) => (
                  <Link
                    key={inc.id}
                    href={`/dashboards/incidents/${encodeURIComponent(inc.id)}`}
                    className="gen-outage-row"
                  >
                    <div>
                      <strong>{inc.title}</strong>
                      <span>
                        {inc.country} · {inc.area} · {inc.unavailabilityType ?? "Active"} · Est. return {inc.expectedResolution}
                      </span>
                    </div>
                    <b className="gen-outage-mw">
                      −{Math.round(inc.impactMw).toLocaleString("en-US")} MW
                    </b>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "sectors" && (
        <div className="gen-tab-content" role="tabpanel" aria-label="Sectors and country footprint">
          <div className="gen-two-col">
            <div className="gen-col-block">
              <div className="gen-block-head">
                <h4>Production & grid sectors</h4>
                <span>How {detail.fuelLabel.toLowerCase()} serves the system</span>
              </div>
              <div className="gen-sector-list">
                {detail.sectors.map((sec) => (
                  <div key={sec.sector} className="gen-sector-row">
                    <div className="gen-subsource-top">
                      <span className="gen-subsource-name">{sec.sector}</span>
                      <span className="gen-subsource-val">
                        {formatPowerValue(sec.mw, unit)} · {sec.sharePct}%
                      </span>
                    </div>
                    <div className="gen-subsource-bar">
                      <b
                        style={{
                          width: `${Math.max(2, Math.min(100, sec.sharePct))}%`,
                          background: detail.color,
                        }}
                      />
                    </div>
                    <p className="gen-sector-note">
                      {sec.roleSummary} · Sources: {sec.subSourceLabels.join(", ")}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="gen-col-block">
              <div className="gen-block-head">
                <h4>Live regional footprint</h4>
                <span>Click a country to drill in</span>
              </div>
              {detail.countryFootprint.length > 0 ? (
                <div className="gen-country-list">
                  {detail.countryFootprint.map((c) => (
                    <button
                      key={c.country}
                      type="button"
                      className={`gen-country-row${detail.country === c.country ? " is-selected" : ""}`}
                      onClick={() => onSelectCountry(c.country)}
                    >
                      <div className="gen-subsource-top">
                        <span className="gen-subsource-name">
                          {c.country} <small className="gen-code-muted">{c.code}</small>
                        </span>
                        <span className="gen-subsource-val">
                          {formatPowerValue(c.mw, unit)} · {c.sharePct}%
                        </span>
                      </div>
                      <div className="gen-subsource-bar">
                        <b
                          style={{
                            width: `${Math.max(2, Math.min(100, c.sharePct))}%`,
                            background: detail.country === c.country ? "#edf3f7" : detail.color,
                          }}
                        />
                      </div>
                      <div className="gen-subsource-meta">
                        <span>{c.fuelShareInCountryPct}% of {c.country}&apos;s generation</span>
                        <span>Country total {formatPowerValue(c.countryTotalMw, unit)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="gen-empty-note">Per-country live breakdown unavailable for this snapshot.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === "economics" && (
        <div className="gen-tab-content" role="tabpanel" aria-label="Production price and economics">
          <div className="gen-econ-kpis">
            <div>
              <span className="gen-cell-label">Live spot ({detail.economics.priceZone})</span>
              <strong>
                {detail.economics.liveSpotEurMwh !== null
                  ? `${detail.economics.liveSpotEurMwh.toFixed(2)} €/MWh`
                  : "—"}
              </strong>
              <small>Source: {detail.economics.priceSource}</small>
            </div>
            <div>
              <span className="gen-cell-label">Generation-weighted capture price</span>
              <strong>
                {detail.economics.capturedPriceEurMwh !== null
                  ? `${detail.economics.capturedPriceEurMwh.toFixed(2)} €/MWh`
                  : "—"}
              </strong>
              <small>
                {detail.economics.captureFactorPct !== null
                  ? `${detail.economics.captureFactorPct}% of avg spot (${detail.economics.simpleAvgPriceEurMwh?.toFixed(2)} €)`
                  : "Simple spot average"}
              </small>
            </div>
            <div>
              <span className="gen-cell-label">Est. live revenue rate</span>
              <strong>
                {detail.economics.estimatedRevenueEurPerHour !== null
                  ? `${formatEurCompact(detail.economics.estimatedRevenueEurPerHour)} / h`
                  : "—"}
              </strong>
              <small>
                {detail.economics.estimatedPeriodRevenueEur !== null
                  ? `${formatEurCompact(detail.economics.estimatedPeriodRevenueEur)} across window`
                  : "Requires live price feed"}
              </small>
            </div>
            <div>
              <span className="gen-cell-label">Margin vs SRMC benchmark</span>
              <strong>
                {detail.economics.spreadVsSrmcMidEurMwh !== null
                  ? `${detail.economics.spreadVsSrmcMidEurMwh >= 0 ? "+" : ""}${detail.economics.spreadVsSrmcMidEurMwh} €/MWh`
                  : "—"}
              </strong>
              <small>
                Ref SRMC {detail.economics.benchmark.srmcRangeEurMwh[0]}–{detail.economics.benchmark.srmcRangeEurMwh[1]} €/MWh
              </small>
            </div>
          </div>

          <div className="gen-cost-band">
            <div className="gen-block-head">
              <h4>Live captured price vs published Nordic cost benchmarks (€/MWh)</h4>
              <span>Reference benchmark bands (IRENA / ENTSO-E / NVE) · not live plant bids</span>
            </div>
            <div className="gen-band-track" aria-label="Cost range comparison bar">
              <div
                className="gen-band-lcoe"
                style={{ left: `${costBandScale.lcoeLeft}%`, width: `${costBandScale.lcoeWidth}%` }}
                title={`Full LCOE reference: ${detail.economics.benchmark.lcoeRangeEurMwh[0]}–${detail.economics.benchmark.lcoeRangeEurMwh[1]} €/MWh`}
              />
              <div
                className="gen-band-srmc"
                style={{ left: `${costBandScale.srmcLeft}%`, width: `${costBandScale.srmcWidth}%` }}
                title={`SRMC reference: ${detail.economics.benchmark.srmcRangeEurMwh[0]}–${detail.economics.benchmark.srmcRangeEurMwh[1]} €/MWh`}
              />
              {costBandScale.hasLive && (
                <div
                  className="gen-band-marker"
                  style={{ left: `${costBandScale.liveLeft}%`, background: detail.color }}
                  title={`Live captured price: ${detail.economics.capturedPriceEurMwh?.toFixed(2) ?? detail.economics.liveSpotEurMwh?.toFixed(2)} €/MWh`}
                />
              )}
            </div>
            <div
              className="gen-band-ticks flex w-full justify-between -mt-1 mb-2.5 text-[10px] text-[#7f95a9] tabular-nums"
              aria-hidden="true"
            >
              <span>{Math.round(costBandScale.min)} €</span>
              <span>{Math.round((costBandScale.min + costBandScale.max) * 0.25)} €</span>
              <span>{Math.round((costBandScale.min + costBandScale.max) * 0.5)} €</span>
              <span>{Math.round((costBandScale.min + costBandScale.max) * 0.75)} €</span>
              <span>{Math.round(costBandScale.max)} €</span>
            </div>
            <div className="gen-band-legend">
              <span><i className="gen-sw-srmc" /> SRMC ({detail.economics.benchmark.srmcRangeEurMwh[0]}–{detail.economics.benchmark.srmcRangeEurMwh[1]} €/MWh)</span>
              <span><i className="gen-sw-lcoe" /> LCOE ({detail.economics.benchmark.lcoeRangeEurMwh[0]}–{detail.economics.benchmark.lcoeRangeEurMwh[1]} €/MWh)</span>
              {costBandScale.hasLive && (
                <span>
                  <i style={{ background: detail.color }} /> Live captured (
                  {(detail.economics.capturedPriceEurMwh ?? detail.economics.liveSpotEurMwh ?? 0).toFixed(1)} €/MWh)
                </span>
              )}
              <span>CO₂ lifecycle ref: ~{detail.economics.benchmark.co2IntensityGPerKwh} g/kWh</span>
            </div>
            <p className="gen-cost-note">
              <strong>Pricing role:</strong> {detail.economics.benchmark.pricingMechanism}.{" "}
              {detail.economics.benchmark.costDrivers}
            </p>
          </div>

          {detail.economics.zonePrices.length > 0 && (
            <div className="gen-table-section">
              <div className="gen-block-head">
                <h4>Live clearing prices by bidding zone</h4>
                <span>
                  Window range:{" "}
                  {detail.economics.priceMinEurMwh !== null && detail.economics.priceMaxEurMwh !== null
                    ? `${detail.economics.priceMinEurMwh.toFixed(1)}–${detail.economics.priceMaxEurMwh.toFixed(1)} €/MWh`
                    : "Current spot snapshot"}
                </span>
              </div>
              <div className="gen-zone-strip">
                {detail.economics.zonePrices.map((zp) => (
                  <Link
                    key={zp.zone}
                    href={`/dashboards/markets?zone=${encodeURIComponent(zp.zone)}`}
                    className="gen-zone-cell"
                  >
                    <span>{zp.zone}</span>
                    <strong>{zp.priceEur.toFixed(1)} €</strong>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "trends" && (
        <div className="gen-tab-content" role="tabpanel" aria-label="Production trends and statistics">
          <div className="gen-trend-toolbar">
            <div>
              <h4>{detail.fuelLabel} trajectory &amp; momentum</h4>
              <p className="gen-detail-meta">
                {hoveredPoint
                  ? `${hoveredPoint.label} · ${formatPowerValue(hoveredPoint.outputMw, unit)} · ${hoveredPoint.sharePct}% share${hoveredPoint.spotEurMwh !== null ? ` · ${hoveredPoint.spotEurMwh.toFixed(2)} €/MWh` : ""}`
                  : `Delta ${detail.trends.deltaMw >= 0 ? "+" : ""}${formatPowerValue(detail.trends.deltaMw, unit)} (${detail.trends.deltaPct >= 0 ? "+" : ""}${detail.trends.deltaPct}%) · Hover chart for exact interval`}
              </p>
            </div>
            <div className="gen-mode-switch" role="group" aria-label="Trend chart metric">
              <button
                type="button"
                aria-pressed={effectiveTrendMode === "output"}
                className={effectiveTrendMode === "output" ? "is-active" : ""}
                onClick={() => setTrendMode("output")}
              >
                Output ({unit})
              </button>
              <button
                type="button"
                aria-pressed={effectiveTrendMode === "share"}
                className={effectiveTrendMode === "share" ? "is-active" : ""}
                onClick={() => setTrendMode("share")}
              >
                Grid share (%)
              </button>
              <button
                type="button"
                disabled={!hasPriceCurve}
                aria-pressed={effectiveTrendMode === "price"}
                className={effectiveTrendMode === "price" ? "is-active" : ""}
                onClick={() => setTrendMode("price")}
              >
                Spot (€/MWh)
              </button>
            </div>
          </div>

          <div className="analytical-chart-frame">
            <div className="chart-y-axis tabular-nums" aria-label={`${detail.fuelLabel} trend axis`}>
              <span className="chart-axis-title">{trendChart.axisTitle}</span>
              <div className="chart-axis-ticks">
                {trendChart.yTicks.map((t, idx) => (
                  <span key={`${t}-${idx}`}>{t}</span>
                ))}
              </div>
            </div>
            <div className="analytical-chart gen-trend-chart-wrap">
              <svg
                viewBox="0 0 760 180"
                preserveAspectRatio="none"
                role="img"
                aria-label={`${detail.fuelLabel} ${effectiveTrendMode} trend chart`}
                onMouseLeave={() => setHoverIdx(null)}
                onMouseMove={(e) => {
                  const pts = detail.trends.points;
                  if (pts.length === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  const idx = Math.round(relX * (pts.length - 1));
                  setHoverIdx(idx);
                }}
              >
                {trendChart.rollingPath && (
                  <path
                    d={trendChart.rollingPath}
                    fill="none"
                    stroke="#6b869e"
                    strokeWidth="2"
                    strokeDasharray="6 5"
                  />
                )}
                {trendChart.primaryPath && (
                  <path
                    d={trendChart.primaryPath}
                    fill="none"
                    stroke={effectiveTrendMode === "price" ? "#e2a84b" : detail.color}
                    strokeWidth="3"
                  />
                )}
                {hoverIdx !== null && trendChart.coords[hoverIdx] && (
                  <>
                    <line
                      x1={trendChart.coords[hoverIdx].x}
                      y1={12}
                      x2={trendChart.coords[hoverIdx].x}
                      y2={168}
                      stroke="#55728d"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={trendChart.coords[hoverIdx].x}
                      cy={trendChart.coords[hoverIdx].y}
                      r="5"
                      fill={effectiveTrendMode === "price" ? "#e2a84b" : detail.color}
                      stroke="#0c1620"
                      strokeWidth="2"
                    />
                  </>
                )}
              </svg>
              <div className="analytical-axis">
                {trendChart.xTicks.map((t, idx) => (
                  <span key={`${t}-${idx}`}>{t}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="gen-stats-grid">
            <div>
              <span>Window peak</span>
              <strong>{formatPowerValue(detail.stats.maxMw, unit)}</strong>
              <small>{detail.stats.peakLabel}</small>
            </div>
            <div>
              <span>Window low</span>
              <strong>{formatPowerValue(detail.stats.minMw, unit)}</strong>
              <small>{detail.stats.minLabel}</small>
            </div>
            <div>
              <span>Median output</span>
              <strong>{formatPowerValue(detail.stats.medianMw, unit)}</strong>
              <small>Mean {formatPowerValue(detail.stats.periodAvgMw, unit)}</small>
            </div>
            <div>
              <span>Std deviation / volatility</span>
              <strong>±{formatPowerValue(detail.stats.stdDevMw, unit)}</strong>
              <small>{detail.stats.volatilityPct}% coeff. of variation</small>
            </div>
            <div>
              <span>Avg step ramp rate</span>
              <strong>{formatPowerValue(detail.trends.rampRateMwPerStep, unit)}</strong>
              <small>Per {detail.trends.hoursPerInterval.toFixed(1)}h interval</small>
            </div>
            <div>
              <span>Peak-to-trough swing</span>
              <strong>{formatPowerValue(detail.trends.peakToTroughMw, unit)}</strong>
              <small>{detail.trends.peakToTroughPct}% of mean output</small>
            </div>
            <div>
              <span>Unavailable capacity</span>
              <strong>{formatPowerValue(detail.stats.unavailableMw, unit)}</strong>
              <small>{detail.stats.activeOutageCount} active UMM outages</small>
            </div>
            <div>
              <span>Spare fleet headroom</span>
              <strong>
                {detail.stats.spareHeadroomMw !== null
                  ? formatPowerValue(detail.stats.spareHeadroomMw, unit)
                  : "—"}
              </strong>
              <small>
                {detail.stats.capacityFactorPct !== null
                  ? `${detail.stats.capacityFactorPct}% currently utilized`
                  : "Nameplate feed pending"}
              </small>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
