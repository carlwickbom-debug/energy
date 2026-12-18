"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Minus,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { buildYAxisTicks, computeCurveBounds } from "@/lib/chart-axis";
import type {
  BalanceCurvePoint,
  OutageTimelineBucket,
  PricePressure,
  RiskLevel,
  SystemRiskPayload,
} from "@/lib/risk-analytics";
import { AnalyticalFilterBar, useAnalyticalFilters } from "./analytical-filter-bar";

const RISK_REGIONS = [
  "Nordic & Baltic",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Estonia",
  "Latvia",
  "Lithuania",
] as const;

type RiskTab = "balance" | "momentum" | "outages" | "outlook";

function fmtMw(value: number, signed = false): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString("en-US");
  if (signed) return rounded > 0 ? `+${abs} MW` : rounded < 0 ? `−${abs} MW` : "0 MW";
  return rounded < 0 ? `−${abs} MW` : `${abs} MW`;
}

function fmtSignedPct(value: number): string {
  if (!Number.isFinite(value)) return "0.0%";
  if (value > 0) return `+${value.toFixed(1)}%`;
  if (value < 0) return `−${Math.abs(value).toFixed(1)}%`;
  return "0.0%";
}

function pressureTone(pressure: PricePressure): "up" | "down" | "neutral" {
  if (pressure === "Upward") return "up";
  if (pressure === "Downward") return "down";
  return "neutral";
}

function riskTone(level: RiskLevel): "low" | "moderate" | "elevated" | "high" {
  if (level === "High") return "high";
  if (level === "Elevated") return "elevated";
  if (level === "Moderate") return "moderate";
  return "low";
}

function PressureIcon({ pressure }: { pressure: PricePressure }) {
  if (pressure === "Upward") return <ArrowUpRight size={15} aria-hidden="true" />;
  if (pressure === "Downward") return <ArrowDownRight size={15} aria-hidden="true" />;
  return <Minus size={15} aria-hidden="true" />;
}

function BalanceAreaChart({
  series,
}: {
  series: BalanceCurvePoint[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const width = 760;
    const height = 220;
    const padL = 8;
    const padR = 12;
    const padT = 18;
    const padB = 28;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const vals = series.map((p) => p.balanceMw);
    const bounds = computeCurveBounds([...vals, 0]);
    const absMax = Math.max(Math.abs(bounds.min), Math.abs(bounds.max), 200);
    const min = -absMax * 1.1;
    const max = absMax * 1.1;
    const span = max - min;

    const xOf = (idx: number) =>
      series.length <= 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
    const yOf = (val: number) => padT + ((max - val) / span) * innerH;
    const zeroY = yOf(0);

    const linePath = series
      .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.balanceMw).toFixed(1)}`)
      .join(" ");

    const areaPath =
      series.length > 0
        ? `${linePath} L${xOf(series.length - 1).toFixed(1)},${zeroY.toFixed(1)} L${xOf(0).toFixed(1)},${zeroY.toFixed(1)} Z`
        : "";

    const yTicks = buildYAxisTicks(min, max, 5, (v) => {
      const r = Math.round(v);
      return r > 0 ? `+${r.toLocaleString("en-US")}` : r < 0 ? `−${Math.abs(r).toLocaleString("en-US")}` : "0";
    });

    const xIndices: number[] = [];
    if (series.length > 0) {
      const step = Math.max(1, Math.floor((series.length - 1) / 4));
      for (let i = 0; i < series.length; i += step) {
        if (i < series.length - 1 && (series.length - 1 - i) / Math.max(1, series.length - 1) < 0.14) {
          continue;
        }
        xIndices.push(i);
      }
      if (xIndices[xIndices.length - 1] !== series.length - 1) xIndices.push(series.length - 1);
    }

    return { width, height, padL, padT, innerW, innerH, zeroY, xOf, yOf, linePath, areaPath, yTicks, xIndices };
  }, [series]);

  if (series.length === 0) {
    return (
      <div className="risk-empty-state">
        Historical balance series unavailable for the selected window. Live net balance snapshot is shown alongside.
      </div>
    );
  }

  const activePoint = hoverIdx !== null ? series[hoverIdx] ?? null : series[series.length - 1];

  return (
    <div className="risk-chart-wrap">
      <div className="risk-chart-readout">
        <span className="risk-readout-time tabular-nums">{activePoint?.label ?? ""}</span>
        <span>
          Gen: <strong className="tabular-nums">{fmtMw(activePoint?.generationMw ?? 0)}</strong>
        </span>
        <span>
          Load: <strong className="tabular-nums">{fmtMw(activePoint?.loadMw ?? 0)}</strong>
        </span>
        <span>
          Balance:{" "}
          <strong
            className={`tabular-nums ${(activePoint?.balanceMw ?? 0) >= 0 ? "risk-text-good" : "risk-text-alert"}`}
          >
            {fmtMw(activePoint?.balanceMw ?? 0, true)}
          </strong>
        </span>
      </div>

      <div className="risk-chart-frame">
        <div className="risk-y-axis" aria-label="Y-axis Balance in MW">
          <span className="risk-y-unit">Balance (MW)</span>
          <div className="risk-y-ticks tabular-nums">
            {chart.yTicks.map((tick, idx) => (
              <span key={`${tick}-${idx}`}>{tick}</span>
            ))}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="risk-svg"
          role="img"
          aria-label="System surplus and deficit balance curve in megawatts"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <clipPath id="risk-clip-surplus">
              <rect x={0} y={0} width={chart.width} height={chart.zeroY} />
            </clipPath>
            <clipPath id="risk-clip-deficit">
              <rect x={0} y={chart.zeroY} width={chart.width} height={chart.height - chart.zeroY} />
            </clipPath>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((r) => {
            const y = chart.padT + r * chart.innerH;
            return (
              <line
                key={r}
                x1={chart.padL}
                y1={y}
                x2={chart.width - 12}
                y2={y}
                stroke="#1c2f42"
                strokeWidth="1"
              />
            );
          })}

          <line
            x1={chart.padL}
            y1={chart.zeroY}
            x2={chart.width - 12}
            y2={chart.zeroY}
            stroke="#5a7691"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />

          <path d={chart.areaPath} fill="#34d399" fillOpacity="0.18" clipPath="url(#risk-clip-surplus)" />
          <path d={chart.areaPath} fill="#f87171" fillOpacity="0.2" clipPath="url(#risk-clip-deficit)" />
          <path d={chart.linePath} fill="none" stroke="#34d399" strokeWidth="2.1" clipPath="url(#risk-clip-surplus)" />
          <path d={chart.linePath} fill="none" stroke="#f87171" strokeWidth="2.1" clipPath="url(#risk-clip-deficit)" />

          {hoverIdx !== null && series[hoverIdx] && (
            <g>
              <line
                x1={chart.xOf(hoverIdx)}
                y1={chart.padT}
                x2={chart.xOf(hoverIdx)}
                y2={chart.height - 28}
                stroke="#7f95a9"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={chart.xOf(hoverIdx)}
                cy={chart.yOf(series[hoverIdx].balanceMw)}
                r="4.5"
                fill={series[hoverIdx].balanceMw >= 0 ? "#34d399" : "#f87171"}
                stroke="#0a121b"
                strokeWidth="2"
              />
            </g>
          )}

          {series.map((_, idx) => {
            const sliceW = chart.innerW / Math.max(1, series.length);
            return (
              <rect
                key={idx}
                x={Math.max(0, chart.xOf(idx) - sliceW / 2)}
                y={0}
                width={sliceW}
                height={chart.height}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}

          {chart.xIndices.map((idx) => {
            const label = series[idx]?.label ?? "";
            const short = label.length > 10 ? label.slice(5, 16) : label;
            return (
              <text
                key={idx}
                x={chart.xOf(idx)}
                y={chart.height - 8}
                textAnchor={idx === 0 ? "start" : idx === series.length - 1 ? "end" : "middle"}
                fill="#7f95a9"
                fontSize="10"
              >
                {short}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function OutageTimelineChart({
  timeline,
  peakDate,
}: {
  timeline: OutageTimelineBucket[];
  peakDate: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const width = 760;
    const height = 210;
    const padL = 8;
    const padR = 12;
    const padT = 16;
    const padB = 30;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const maxVal = Math.max(500, ...timeline.map((b) => b.totalMw)) * 1.15;
    const yTicks = buildYAxisTicks(0, maxVal, 5, (v) => Math.round(v).toLocaleString("en-US"));
    const slotW = innerW / Math.max(1, timeline.length);
    const barW = Math.min(34, Math.max(10, slotW * 0.62));
    return { width, height, padL, padT, innerW, innerH, maxVal, yTicks, slotW, barW };
  }, [timeline]);

  if (timeline.length === 0) {
    return <div className="risk-empty-state">No outage overlap data available.</div>;
  }

  const active = hoverIdx !== null ? timeline[hoverIdx] : timeline.find((b) => b.date === peakDate) ?? timeline[0];

  return (
    <div className="risk-chart-wrap">
      <div className="risk-chart-readout">
        <span className="risk-readout-time tabular-nums">
          {active.date === peakDate ? `${active.date} (peak overlap)` : active.date}
        </span>
        <span>
          Forced: <strong className="risk-text-alert tabular-nums">{fmtMw(active.forcedMw)}</strong> ({active.incidentCount})
        </span>
        <span>
          Planned: <strong className="risk-text-warn tabular-nums">{fmtMw(active.plannedMw)}</strong> ({active.plannedCount})
        </span>
        <span>
          Combined: <strong className="tabular-nums">{fmtMw(active.totalMw)}</strong>
        </span>
      </div>

      <div className="risk-chart-frame">
        <div className="risk-y-axis" aria-label="Y-axis Unavailable capacity in MW">
          <span className="risk-y-unit">Unavailable (MW)</span>
          <div className="risk-y-ticks tabular-nums">
            {chart.yTicks.map((tick, idx) => (
              <span key={`${tick}-${idx}`}>{tick}</span>
            ))}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="risk-svg"
          role="img"
          aria-label="14-day forced and planned outage overlap bar chart"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((r) => (
            <line
              key={r}
              x1={chart.padL}
              y1={chart.padT + r * chart.innerH}
              x2={chart.width - 12}
              y2={chart.padT + r * chart.innerH}
              stroke="#1c2f42"
              strokeWidth="1"
            />
          ))}

          {timeline.map((bucket, idx) => {
            const cx = chart.padL + idx * chart.slotW + chart.slotW / 2;
            const x = cx - chart.barW / 2;
            const forcedH = (bucket.forcedMw / chart.maxVal) * chart.innerH;
            const plannedH = (bucket.plannedMw / chart.maxVal) * chart.innerH;
            const baseY = chart.padT + chart.innerH;
            const isPeak = bucket.date === peakDate;
            const isHovered = hoverIdx === idx;
            return (
              <g
                key={bucket.date}
                onMouseEnter={() => setHoverIdx(idx)}
                style={{ cursor: "pointer" }}
              >
                {isHovered && (
                  <rect
                    x={chart.padL + idx * chart.slotW + 2}
                    y={chart.padT}
                    width={chart.slotW - 4}
                    height={chart.innerH}
                    fill="#1f3449"
                    fillOpacity="0.4"
                    rx="3"
                  />
                )}
                {bucket.forcedMw > 0 && (
                  <rect
                    x={x}
                    y={baseY - forcedH}
                    width={chart.barW}
                    height={Math.max(1, forcedH)}
                    fill="#f87171"
                    fillOpacity={isHovered || isPeak ? 0.95 : 0.78}
                    rx="2"
                  />
                )}
                {bucket.plannedMw > 0 && (
                  <rect
                    x={x}
                    y={baseY - forcedH - plannedH}
                    width={chart.barW}
                    height={Math.max(1, plannedH)}
                    fill="#f59e0b"
                    fillOpacity={isHovered || isPeak ? 0.95 : 0.76}
                    rx="2"
                  />
                )}
                {(idx % 2 === 0 || idx === timeline.length - 1) && (
                  <text
                    x={cx}
                    y={chart.height - 8}
                    textAnchor="middle"
                    fill={isPeak ? "#edf3f7" : "#7f95a9"}
                    fontSize="10"
                  >
                    {bucket.date.slice(5)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function SystemRiskDashboard() {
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

  const [payload, setPayload] = useState<SystemRiskPayload | null>(null);
  const [feedState, setFeedState] = useState<"loading" | "live" | "unavailable">("loading");
  const [liveReason, setLiveReason] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<RiskTab>("balance");
  const [selectedKpiId, setSelectedKpiId] = useState<string | null>(null);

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

    fetch(`/api/energy/risk?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as
          | (SystemRiskPayload & { reason?: string })
          | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.status === "ok" && body?.dataStatus === "live") {
          setPayload(body);
          setFeedState("live");
          setLiveReason(null);
        } else {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason(typeof body?.reason === "string" ? body.reason : "Live risk telemetry unavailable");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setPayload(null);
          setFeedState("unavailable");
          setLiveReason("Live risk telemetry unavailable");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [country, range, granularity, startDate, endDate]);

  const selectedKpi = useMemo(
    () => payload?.kpis.find((k) => k.id === selectedKpiId) ?? null,
    [payload, selectedKpiId],
  );

  const maxCountryAbsBalance = useMemo(() => {
    const vals = payload?.balance.countries.map((c) => Math.abs(c.netBalanceMw)) ?? [];
    return Math.max(500, ...vals);
  }, [payload]);

  const maxOutageCountryMw = useMemo(() => {
    const vals = payload?.outages.byCountry.map((c) => c.forcedMw + c.plannedMw) ?? [];
    return Math.max(200, ...vals);
  }, [payload]);

  return (
    <div className="risk-page">
      <div className="risk-header">
        <div>
          <p className="risk-eyebrow">SYSTEM RISK &amp; ADEQUACY</p>
          <h1 className="risk-title">System Analysis &amp; Risk</h1>
          <p className="risk-subtitle">
            Energy production KPIs, sector health, net deficits &amp; surpluses, forced vs planned outages, and seasonal price/disruption outlook.
          </p>
        </div>
        {payload && (
          <div className="risk-meta tabular-nums">
            <span>{payload.regionLabel}</span>
            <span>Updated {payload.measuredAt}</span>
          </div>
        )}
      </div>

      <AnalyticalFilterBar
        areaLabel="Region"
        areas={RISK_REGIONS}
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

      {feedState === "unavailable" && (
        <section className="risk-unavailable-card" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>System risk telemetry temporarily unavailable</strong>
            <p>{liveReason ?? "Upstream feeds did not respond in time. Please try again shortly."}</p>
          </div>
        </section>
      )}

      {feedState === "loading" && !payload && (
        <section className="risk-loading-panel" aria-live="polite">
          Loading live system adequacy, sector metrics, REMIT UMM outages, and seasonal hydro data…
        </section>
      )}

      {payload && (
        <>
          {/* Outlook Banner */}
          <section className="risk-outlook-banner" aria-label="System risk and price outlook summary">
            <div className="risk-banner-main">
              <div className="risk-banner-headline">
                <span className={`risk-status-dot is-${payload.summary.adequacyStatus.toLowerCase()}`} />
                <h2>{payload.summary.headline}</h2>
              </div>
              <p className="risk-banner-verdict">{payload.summary.verdict}</p>
            </div>
            <div className="risk-banner-gauges">
              <div className="risk-gauge">
                <span className="risk-gauge-label">Price pressure</span>
                <div className={`risk-gauge-value is-price-${pressureTone(payload.summary.pricePressure)}`}>
                  <PressureIcon pressure={payload.summary.pricePressure} />
                  <strong>{payload.summary.pricePressure}</strong>
                  <span className="tabular-nums">
                    ({payload.summary.priceScore > 0 ? `+${payload.summary.priceScore}` : payload.summary.priceScore})
                  </span>
                </div>
                <div className="risk-meter-track">
                  <div
                    className={`risk-meter-fill is-price-${pressureTone(payload.summary.pricePressure)}`}
                    style={{ width: `${Math.min(100, Math.max(12, Math.abs(payload.summary.priceScore)))}%` }}
                  />
                </div>
              </div>
              <div className="risk-gauge">
                <span className="risk-gauge-label">Disruption risk</span>
                <div className={`risk-gauge-value is-risk-${riskTone(payload.summary.disruptionRisk)}`}>
                  {payload.summary.disruptionRisk === "Low" ? (
                    <CheckCircle2 size={15} aria-hidden="true" />
                  ) : (
                    <ShieldAlert size={15} aria-hidden="true" />
                  )}
                  <strong>{payload.summary.disruptionRisk}</strong>
                  <span className="tabular-nums">({payload.summary.disruptionScore}/100)</span>
                </div>
                <div className="risk-meter-track">
                  <div
                    className={`risk-meter-fill is-risk-${riskTone(payload.summary.disruptionRisk)}`}
                    style={{ width: `${Math.min(100, Math.max(8, payload.summary.disruptionScore))}%` }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 8 Standard Evaluation KPIs */}
          <section className="risk-kpi-grid" aria-label="Energy production evaluation KPIs">
            {payload.kpis.map((kpi) => {
              const isSelected = selectedKpiId === kpi.id;
              return (
                <button
                  key={kpi.id}
                  type="button"
                  className={`risk-kpi-card is-${kpi.status} ${isSelected ? "is-selected" : ""}`}
                  onClick={() => setSelectedKpiId((prev) => (prev === kpi.id ? null : kpi.id))}
                >
                  <div className="risk-kpi-top">
                    <span className="risk-kpi-label">{kpi.label}</span>
                    <span className={`risk-kpi-dot is-${kpi.status}`} aria-hidden="true" />
                  </div>
                  <div className="risk-kpi-value tabular-nums">{kpi.value}</div>
                  <div className="risk-kpi-bench">{kpi.benchmark}</div>
                </button>
              );
            })}
          </section>

          {selectedKpi && (
            <div className="risk-kpi-insight" role="status">
              <strong>{selectedKpi.label}:</strong> {selectedKpi.detail}
            </div>
          )}

          {/* Section Navigation Tabs */}
          <div className="risk-tabs" role="tablist" aria-label="System risk analysis views">
            {[
              { id: "balance" as const, label: "Balance & Sectors" },
              { id: "momentum" as const, label: "Trending & Failing" },
              { id: "outages" as const, label: `Incidents & Planned (${payload.outages.forcedCount + payload.outages.plannedCount})` },
              { id: "outlook" as const, label: "Seasonal & Outlook" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`risk-tab ${activeTab === tab.id ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: BALANCE & SECTORS */}
          {activeTab === "balance" && (
            <div className="risk-tab-panel">
              <div className="risk-two-col">
                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Energy surplus &amp; deficit curve</h3>
                      <p>Generation minus load ({payload.balance.status.toLowerCase()} · {fmtMw(payload.balance.netBalanceMw, true)})</p>
                    </div>
                    <div className="risk-inline-stats tabular-nums">
                      <span className="risk-text-good">Surplus: +{Math.round(payload.balance.totalSurplusMw).toLocaleString("en-US")} MW</span>
                      <span className="risk-text-alert">Deficit: −{Math.round(payload.balance.totalDeficitMw).toLocaleString("en-US")} MW</span>
                    </div>
                  </div>
                  <BalanceAreaChart series={payload.balance.series} />
                </section>

                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Balance by country</h3>
                      <p>
                        {payload.balance.surplusCountries} surplus · {payload.balance.deficitCountries} deficit · click to filter
                      </p>
                    </div>
                  </div>
                  <div className="risk-balance-list">
                    {payload.balance.countries.map((c) => {
                      const pctWidth = Math.min(50, Math.round((Math.abs(c.netBalanceMw) / maxCountryAbsBalance) * 50));
                      const isSurplus = c.netBalanceMw >= 0;
                      return (
                        <button
                          key={c.country}
                          type="button"
                          className="risk-balance-row"
                          onClick={() => setCountry(c.country)}
                        >
                          <div className="risk-balance-name">
                            <strong>{c.country}</strong>
                            <span>Top: {c.topFuel}</span>
                          </div>
                          <div className="risk-diverging-track" aria-hidden="true">
                            <span className="risk-diverging-zero" />
                            <div
                              className={`risk-diverging-bar ${isSurplus ? "is-surplus" : "is-deficit"}`}
                              style={
                                isSurplus
                                  ? { left: "50%", width: `${pctWidth}%` }
                                  : { right: "50%", width: `${pctWidth}%` }
                              }
                            />
                          </div>
                          <div className="risk-balance-figures tabular-nums">
                            <strong className={isSurplus ? "risk-text-good" : "risk-text-alert"}>
                              {fmtMw(c.netBalanceMw, true)}
                            </strong>
                            <span>{fmtSignedPct(c.balancePctOfLoad)} of load</span>
                          </div>
                        </button>
                      );
                    })}
                    {payload.balance.countries.length === 0 && (
                      <div className="risk-empty-state">No country snapshot breakdown available.</div>
                    )}
                  </div>
                </section>
              </div>

              <section className="risk-card">
                <div className="risk-card-head">
                  <div>
                    <h3>Energy sector performance metrics</h3>
                    <p>Active output, capacity utilization, outage impact, and trend across power sectors. Click any sector to inspect sources.</p>
                  </div>
                </div>
                <div className="risk-table-scroll">
                  <table className="risk-table">
                    <thead>
                      <tr>
                        <th>Sector</th>
                        <th className="num">Active MW</th>
                        <th className="num">Share</th>
                        <th className="num">Installed</th>
                        <th className="num">CF %</th>
                        <th className="num">Forced</th>
                        <th className="num">Planned</th>
                        <th className="num">Trend</th>
                        <th>Health</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payload.sectors.map((s) => (
                        <tr key={s.fuel}>
                          <td>
                            <Link
                              href={`/dashboards/generation?source=${encodeURIComponent(s.fuel)}`}
                              className="risk-sector-link"
                            >
                              <span className="risk-color-dot" style={{ background: s.color }} />
                              <strong>{s.fuel}</strong>
                              <ArrowRight size={13} aria-hidden="true" className="risk-link-arrow" />
                            </Link>
                          </td>
                          <td className="num tabular-nums">{s.activeMw.toLocaleString("en-US")}</td>
                          <td className="num tabular-nums">{s.sharePct.toFixed(1)}%</td>
                          <td className="num tabular-nums">
                            {s.installedMw !== null ? s.installedMw.toLocaleString("en-US") : "—"}
                          </td>
                          <td className="num tabular-nums">
                            {s.capacityFactorPct !== null ? `${s.capacityFactorPct.toFixed(1)}%` : "—"}
                          </td>
                          <td className={`num tabular-nums ${s.forcedOutageMw > 0 ? "risk-text-alert" : ""}`}>
                            {s.forcedOutageMw > 0 ? s.forcedOutageMw.toLocaleString("en-US") : "0"}
                          </td>
                          <td className={`num tabular-nums ${s.plannedOutageMw > 0 ? "risk-text-warn" : ""}`}>
                            {s.plannedOutageMw > 0 ? s.plannedOutageMw.toLocaleString("en-US") : "0"}
                          </td>
                          <td
                            className={`num tabular-nums ${
                              s.trendPct > 1 ? "risk-text-good" : s.trendPct < -1 ? "risk-text-alert" : ""
                            }`}
                          >
                            {fmtSignedPct(s.trendPct)}
                          </td>
                          <td>
                            <span className={`risk-health-label is-${s.status.toLowerCase().replace(" ", "-")}`}>
                              {s.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: TRENDING & FAILING */}
          {activeTab === "momentum" && (
            <div className="risk-two-col risk-tab-panel">
              <section className="risk-card">
                <div className="risk-card-head">
                  <div>
                    <h3 className="risk-heading-icon">
                      <TrendingUp size={16} className="risk-text-good" aria-hidden="true" />
                      Trending power sources
                    </h3>
                    <p>Energy sorts gaining output momentum with healthy operational availability</p>
                  </div>
                </div>
                <div className="risk-momentum-list">
                  {payload.momentum.trending.map((item) => (
                    <div key={item.fuel} className="risk-momentum-row">
                      <div className="risk-momentum-top">
                        <Link
                          href={`/dashboards/generation?source=${encodeURIComponent(item.fuel)}`}
                          className="risk-sector-link"
                        >
                          <span className="risk-color-dot" style={{ background: item.color }} />
                          <strong>{item.fuel}</strong>
                        </Link>
                        <span className="risk-text-good tabular-nums">
                          {fmtSignedPct(item.trendPct)}
                        </span>
                      </div>
                      <div className="risk-momentum-stats tabular-nums">
                        <span>{fmtMw(item.activeMw)}</span>
                        <span>{item.sharePct.toFixed(1)}% of mix</span>
                        {item.availabilityPct !== null && (
                          <span>{item.availabilityPct.toFixed(1)}% avail.</span>
                        )}
                      </div>
                      <p className="risk-momentum-desc">{item.summary}</p>
                    </div>
                  ))}
                  {payload.momentum.trending.length === 0 && (
                    <div className="risk-empty-state">No strongly rising energy sources in the selected window.</div>
                  )}
                </div>
              </section>

              <section className="risk-card">
                <div className="risk-card-head">
                  <div>
                    <h3 className="risk-heading-icon">
                      <TrendingDown size={16} className="risk-text-alert" aria-hidden="true" />
                      Failing &amp; strained energy sorts
                    </h3>
                    <p>Sectors affected by forced outages, declining momentum, or seasonal low output</p>
                  </div>
                </div>
                <div className="risk-momentum-list">
                  {payload.momentum.failing.map((item) => (
                    <div key={item.fuel} className="risk-momentum-row">
                      <div className="risk-momentum-top">
                        <Link
                          href={`/dashboards/generation?source=${encodeURIComponent(item.fuel)}`}
                          className="risk-sector-link"
                        >
                          <span className="risk-color-dot" style={{ background: item.color }} />
                          <strong>{item.fuel}</strong>
                        </Link>
                        <span
                          className={`tabular-nums ${
                            item.forcedOutageMw > 0 || item.trendPct < -1 ? "risk-text-alert" : "risk-text-warn"
                          }`}
                        >
                          {item.forcedOutageMw > 0 ? `−${item.forcedOutageMw.toLocaleString("en-US")} MW forced` : fmtSignedPct(item.trendPct)}
                        </span>
                      </div>
                      <div className="risk-momentum-stats tabular-nums">
                        <span>{fmtMw(item.activeMw)}</span>
                        <span>{item.sharePct.toFixed(1)}% of mix</span>
                        {item.plannedOutageMw > 0 && (
                          <span className="risk-text-warn">−{item.plannedOutageMw.toLocaleString("en-US")} MW planned</span>
                        )}
                      </div>
                      <p className="risk-momentum-desc">{item.summary}</p>
                      {item.topIncidentId && item.topIncidentTitle && (
                        <Link href={`/dashboards/incidents/${encodeURIComponent(item.topIncidentId)}`} className="risk-inline-link">
                          Top notice: {item.topIncidentTitle}
                        </Link>
                      )}
                    </div>
                  ))}
                  {payload.momentum.failing.length === 0 && (
                    <div className="risk-empty-state">All monitored sectors are operating within healthy thresholds.</div>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: INCIDENTS & PLANNED WORK */}
          {activeTab === "outages" && (
            <div className="risk-tab-panel">
              <div className="risk-two-col">
                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3 className="risk-heading-icon">
                        <CalendarClock size={16} aria-hidden="true" />
                        14-day forced vs planned outage overlap
                      </h3>
                      <p>
                        Peak combined offline: <strong className="tabular-nums">{fmtMw(payload.outages.peakOverlapMw)}</strong> on{" "}
                        <span className="tabular-nums">{payload.outages.peakOverlapDate}</span>
                      </p>
                    </div>
                    <div className="risk-inline-stats">
                      <span className="risk-legend-item"><i className="risk-sw-forced" /> Forced ({payload.outages.forcedCount})</span>
                      <span className="risk-legend-item"><i className="risk-sw-planned" /> Planned ({payload.outages.plannedCount})</span>
                    </div>
                  </div>
                  <OutageTimelineChart
                    timeline={payload.outages.timeline}
                    peakDate={payload.outages.peakOverlapDate}
                  />
                </section>

                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Unavailable capacity by country</h3>
                      <p>
                        {fmtMw(payload.outages.forcedTotalMw)} forced · {fmtMw(payload.outages.plannedTotalMw)} planned · {payload.outages.transmissionNoticeCount} transmission notices
                      </p>
                    </div>
                  </div>
                  <div className="risk-outage-bars">
                    {payload.outages.byCountry.map((row) => {
                      const fPct = Math.round((row.forcedMw / maxOutageCountryMw) * 100);
                      const pPct = Math.round((row.plannedMw / maxOutageCountryMw) * 100);
                      return (
                        <div key={row.country} className="risk-outage-country-row">
                          <div className="risk-outage-country-head">
                            <strong>{row.country}</strong>
                            <span className="tabular-nums">
                              {fmtMw(row.forcedMw + row.plannedMw)} ({row.count} {row.count === 1 ? "notice" : "notices"})
                            </span>
                          </div>
                          <div className="risk-stack-track">
                            <div className="risk-stack-forced" style={{ width: `${fPct}%` }} />
                            <div className="risk-stack-planned" style={{ width: `${pPct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                    {payload.outages.byCountry.length === 0 && (
                      <div className="risk-empty-state">No active outages reported for this filter.</div>
                    )}
                  </div>
                </section>
              </div>

              <div className="risk-two-col">
                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Current forced incidents</h3>
                      <p>Unplanned outages &amp; faults sorted by MW impact</p>
                    </div>
                    <Link href="/dashboards/incidents" className="risk-inline-link">All incidents →</Link>
                  </div>
                  <div className="risk-notice-list">
                    {payload.outages.currentIncidents.map((item) => (
                      <Link
                        key={item.id}
                        href={`/dashboards/incidents/${encodeURIComponent(item.id)}`}
                        className="risk-notice-row"
                      >
                        <div className="risk-notice-main">
                          <strong>{item.title}</strong>
                          <span>
                            {item.area} · {item.fuel} · {item.startIso}
                          </span>
                        </div>
                        <div className="risk-notice-impact tabular-nums">
                          <strong className={item.impactMw > 0 ? "risk-text-alert" : ""}>
                            {item.impactMw > 0 ? `−${item.impactMw.toLocaleString("en-US")} MW` : "0 MW"}
                          </strong>
                          <span>{item.severity}</span>
                        </div>
                      </Link>
                    ))}
                    {payload.outages.currentIncidents.length === 0 && (
                      <div className="risk-empty-state">No active forced incidents matching this region.</div>
                    )}
                  </div>
                </section>

                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Planned maintenance work</h3>
                      <p>Scheduled REMIT UMM works overlapping the near-term horizon</p>
                    </div>
                  </div>
                  <div className="risk-notice-list">
                    {payload.outages.plannedWorks.map((item) => (
                      <Link
                        key={item.id}
                        href={`/dashboards/incidents/${encodeURIComponent(item.id)}`}
                        className="risk-notice-row"
                      >
                        <div className="risk-notice-main">
                          <strong>{item.title}</strong>
                          <span>
                            {item.area} · {item.fuel} · {item.startIso}
                          </span>
                        </div>
                        <div className="risk-notice-impact tabular-nums">
                          <strong className={item.impactMw > 0 ? "risk-text-warn" : ""}>
                            {item.impactMw > 0 ? `−${item.impactMw.toLocaleString("en-US")} MW` : "0 MW"}
                          </strong>
                          <span>Planned</span>
                        </div>
                      </Link>
                    ))}
                    {payload.outages.plannedWorks.length === 0 && (
                      <div className="risk-empty-state">No scheduled maintenance notices matching this region.</div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* TAB 4: SEASONAL & OUTLOOK */}
          {activeTab === "outlook" && (
            <div className="risk-tab-panel">
              <section className="risk-card">
                <div className="risk-card-head">
                  <div>
                    <h3>Time-of-year seasonal factors ({payload.seasonal.monthLabel})</h3>
                    <p>{payload.seasonal.summary}</p>
                  </div>
                </div>
                <div className="risk-seasonal-grid">
                  {payload.seasonal.factors.map((f) => (
                    <div key={f.id} className="risk-seasonal-cell">
                      <div className="risk-seasonal-top">
                        <span className="risk-seasonal-label">{f.label}</span>
                        <span className={`risk-level-text is-risk-${riskTone(f.level)}`}>{f.level}</span>
                      </div>
                      <strong className="risk-seasonal-val tabular-nums">{f.valueLabel}</strong>
                      <span className="risk-seasonal-ref">
                        {f.referenceLabel} · {f.isLiveMetric ? "Live telemetry" : "Seasonal reference"}
                      </span>
                      <p className="risk-seasonal-desc">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </section>

              <div className="risk-two-col">
                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Price change drivers</h3>
                      <p>Composite score: <strong className="tabular-nums">{payload.summary.priceScore > 0 ? `+${payload.summary.priceScore}` : payload.summary.priceScore}</strong> ({payload.summary.pricePressure} pressure)</p>
                    </div>
                  </div>
                  <div className="risk-driver-list">
                    {payload.outlook.priceDrivers.map((d) => (
                      <div key={d.label} className="risk-driver-row">
                        <div className="risk-driver-head">
                          <strong>{d.label}</strong>
                          <span className={`is-price-${pressureTone(d.direction)}`}>{d.direction}</span>
                        </div>
                        <p>{d.impact}</p>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="risk-card">
                  <div className="risk-card-head">
                    <div>
                      <h3>Production &amp; delivery disruption drivers</h3>
                      <p>Composite score: <strong className="tabular-nums">{payload.summary.disruptionScore}/100</strong> ({payload.summary.disruptionRisk} risk)</p>
                    </div>
                  </div>
                  <div className="risk-driver-list">
                    {payload.outlook.disruptionDrivers.map((d) => (
                      <div key={d.label} className="risk-driver-row">
                        <div className="risk-driver-head">
                          <strong>{d.label}</strong>
                          <span className={`is-risk-${riskTone(d.risk)}`}>{d.risk}</span>
                        </div>
                        <p>{d.impact}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              <section className="risk-card">
                <div className="risk-card-head">
                  <div>
                    <h3>Outlook by horizon</h3>
                    <p>Synthesizing current incidents, planned maintenance overlap, and seasonal hydro/weather pressures</p>
                  </div>
                </div>
                <div className="risk-horizon-grid">
                  {payload.outlook.horizons.map((h) => (
                    <div key={h.horizon} className="risk-horizon-cell">
                      <div className="risk-horizon-top">
                        <strong>{h.horizon}</strong>
                        <span className={`is-risk-${riskTone(h.disruptionRisk)}`}>{h.disruptionRisk} risk</span>
                      </div>
                      <div className="risk-horizon-price">
                        Price signal: <strong className={`is-price-${pressureTone(h.priceSignal)}`}>{h.priceSignal}</strong>
                      </div>
                      <p className="risk-horizon-headline">{h.headline}</p>
                      <ul className="risk-horizon-drivers">
                        {h.drivers.map((drv, idx) => (
                          <li key={idx}>{drv}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          <p className="risk-footnote">
            Sources: {payload.source}. Seasonal climate baselines, CO₂ intensity factors, and NVE median fill curves are reference benchmarks clearly distinguished from live telemetry.
          </p>
        </>
      )}
    </div>
  );
}
