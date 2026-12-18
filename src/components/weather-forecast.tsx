"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useOptionalAuth } from "@/components/auth-provider";
import { pickAxisTicks } from "@/lib/time-granularity";
import {
  validateWeatherForecastEnvelope,
  type ValidatedWeatherPoint as WeatherPoint,
} from "@/lib/providers/envelope-validation";
import {
  buildChartScale,
  buildMetricSummary,
  buildSvgAreaAndLine,
  buildWeatherTimeline,
  formatMetricValue,
  getMetricValue,
  getStockholmIsoHour,
  type WeatherHorizon,
  type WeatherMetricKey,
} from "@/lib/weather-analytics";
import { formatIsoDateTime } from "@/lib/timestamp-format";

type PhaseFilter = "all" | "historical" | "forecast";

const WEATHER_WIDGET_KEYS: WeatherMetricKey[] = [
  "temperature",
  "wind-speed",
  "solar-radiation",
  "precipitation",
  "cloud-cover",
];

const ENERGY_WIDGET_KEYS: WeatherMetricKey[] = [
  "wind-power",
  "solar-power",
  "hydro-inflow",
  "heating-demand",
];

function formatDelta(delta: number | null, unit: string): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const sign = delta > 0 ? "+" : "";
  const formatted = unit === "W/m²" || unit === "%" ? delta.toFixed(0) : delta.toFixed(1);
  return `${sign}${formatted} ${unit}`;
}

export function WeatherForecast() {
  const auth = useOptionalAuth();
  const [localLocation, setLocalLocation] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<WeatherHorizon>("72H");
  const [selectedMetric, setSelectedMetric] = useState<WeatherMetricKey>("temperature");
  const [showOverlay, setShowOverlay] = useState(true);
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("all");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const [points, setPoints] = useState<WeatherPoint[]>([]);
  const [referenceTime, setReferenceTime] = useState<string>("");
  const [status, setStatus] = useState<"loading" | "live" | "unavailable">("loading");
  const location = localLocation ?? auth?.preferences?.preferredLocation ?? "Stockholm";

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const url =
      horizon === "24H"
        ? `/api/weather/forecast?location=${location}&days=2&pastDays=2`
        : horizon === "72H"
          ? `/api/weather/forecast?location=${location}&days=4&pastDays=3`
          : horizon === "7D"
            ? `/api/weather/forecast?location=${location}&days=8&pastDays=7`
            : `/api/weather/forecast?location=${location}&days=8&pastDays=30`;

    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!active || controller.signal.aborted) return;
        const validated = validateWeatherForecastEnvelope(body);
        if (!response.ok || !validated) {
          setStatus("unavailable");
          setPoints([]);
          return;
        }
        const refTs =
          typeof body?.referenceTime === "string" && body.referenceTime.length >= 16
            ? body.referenceTime
            : getStockholmIsoHour();
        setReferenceTime(refTs);
        setPoints(validated);
        setActivePointIndex(null);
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
  }, [location, horizon]);

  const timeline = useMemo(
    () => buildWeatherTimeline(points, horizon, referenceTime || "2026-01-01T00:00"),
    [points, horizon, referenceTime],
  );

  const metricSummaries = useMemo(() => {
    const map = {} as Record<WeatherMetricKey, ReturnType<typeof buildMetricSummary>>;
    for (const key of [...WEATHER_WIDGET_KEYS, ...ENERGY_WIDGET_KEYS]) {
      map[key] = buildMetricSummary(timeline, key);
    }
    return map;
  }, [timeline]);

  const activeSummary = metricSummaries[selectedMetric];
  const descriptor = activeSummary.descriptor;
  const isPeriodAggregate = horizon === "7D" || horizon === "30D";

  const primaryValues = useMemo(
    () => timeline.map((pt) => getMetricValue(pt, selectedMetric)),
    [timeline, selectedMetric],
  );
  const overlayValues = useMemo(
    () => timeline.map((pt) => getMetricValue(pt, descriptor.overlayKey)),
    [timeline, descriptor.overlayKey],
  );

  const primaryScale = useMemo(
    () => buildChartScale(primaryValues, descriptor.unit, 4),
    [primaryValues, descriptor.unit],
  );
  const overlayScale = useMemo(
    () => buildChartScale(overlayValues, descriptor.overlayUnit, 4),
    [overlayValues, descriptor.overlayUnit],
  );

  const primaryGeo = useMemo(
    () => buildSvgAreaAndLine(primaryValues, primaryScale.min, primaryScale.max, 800, 240, 20, 18),
    [primaryValues, primaryScale.min, primaryScale.max],
  );
  const overlayGeo = useMemo(
    () => buildSvgAreaAndLine(overlayValues, overlayScale.min, overlayScale.max, 800, 240, 20, 18),
    [overlayValues, overlayScale.min, overlayScale.max],
  );

  const resolvedActiveIndex = useMemo(() => {
    if (timeline.length === 0) return -1;
    if (activePointIndex !== null && activePointIndex >= 0 && activePointIndex < timeline.length) {
      return activePointIndex;
    }
    return activeSummary.pivotIndex >= 0 ? activeSummary.pivotIndex : timeline.length - 1;
  }, [activePointIndex, activeSummary.pivotIndex, timeline.length]);

  const activePoint = resolvedActiveIndex >= 0 ? timeline[resolvedActiveIndex] : null;
  const activeCoord = resolvedActiveIndex >= 0 ? primaryGeo.coords[resolvedActiveIndex] ?? null : null;
  const activeOverlayCoord =
    showOverlay && resolvedActiveIndex >= 0 ? overlayGeo.coords[resolvedActiveIndex] ?? null : null;

  const pivotXPct = useMemo(() => {
    if (timeline.length <= 1 || activeSummary.pivotIndex < 0) return null;
    if (activeSummary.pivotIndex >= timeline.length - 1) return null;
    return (activeSummary.pivotIndex / (timeline.length - 1)) * 100;
  }, [activeSummary.pivotIndex, timeline.length]);

  const axisTicks = useMemo(
    () => pickAxisTicks(timeline.map((s) => s.label), horizon === "24H" ? 6 : horizon === "72H" ? 6 : 7),
    [horizon, timeline],
  );

  const historicalTableRows = useMemo(
    () => timeline.filter((row) => row.phase === "historical").slice().reverse(),
    [timeline],
  );
  const forecastTableRows = useMemo(
    () => timeline.filter((row) => row.phase === "forecast"),
    [timeline],
  );

  const hydroAggregates = useMemo(() => {
    const hist = timeline.filter((r) => r.phase === "historical");
    const fore = timeline.filter((r) => r.phase === "forecast");
    const sum = (arr: typeof timeline, fn: (p: (typeof timeline)[number]) => number) =>
      Number(arr.reduce((acc, p) => acc + fn(p), 0).toFixed(1));
    return {
      histRain: sum(hist, (p) => p.precipitation),
      histLiquid: sum(hist, (p) => p.hydroRunoffMm),
      histSnow: sum(hist, (p) => p.snowpackMm),
      foreRain: sum(fore, (p) => p.precipitation),
      foreLiquid: sum(fore, (p) => p.hydroRunoffMm),
      foreSnow: sum(fore, (p) => p.snowpackMm),
    };
  }, [timeline]);

  const handlePlotMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (timeline.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (timeline.length - 1));
    setActivePointIndex(idx);
  };

  const handlePlotKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (timeline.length === 0) return;
    const current = resolvedActiveIndex >= 0 ? resolvedActiveIndex : 0;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActivePointIndex(Math.min(timeline.length - 1, current + 1));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActivePointIndex(Math.max(0, current - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActivePointIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActivePointIndex(timeline.length - 1);
    }
  };

  const subtitle =
    horizon === "24H"
      ? "HOURLY TIMELINE · PAST 24H TO +24H FORECAST"
      : horizon === "72H"
        ? "HOURLY TIMELINE · PAST 72H TO +72H FORECAST"
        : horizon === "7D"
          ? "DAILY TIMELINE · PAST 7D TO +7D FORECAST"
          : "DAILY TIMELINE · 30D HISTORY TO +7D FORECAST";

  const bucketUnit = horizon === "24H" || horizon === "72H" ? "h" : "d";

  return (
    <main className="market-shell">
      <header className="market-header">
        <div>
          <p>RENEWABLE WEATHER & PRODUCTION IMPACT</p>
          <h1>Weather & Renewable Forecasts</h1>
        </div>
        <div className="analytical-controls">
          <label>
            Location
            <select
              value={location}
              onChange={(event) => {
                const nextLocation = event.target.value;
                setStatus("loading");
                setPoints([]);
                setLocalLocation(nextLocation);
                if (auth?.user && auth.preferences) {
                  void auth.savePreferences({ ...auth.preferences, preferredLocation: nextLocation });
                }
              }}
              aria-label="Forecast location"
            >
              <option>Stockholm</option>
              <option>Oslo</option>
              <option>Copenhagen</option>
              <option>Helsinki</option>
              <option>Reykjavik</option>
              <option>Tallinn</option>
              <option>Riga</option>
              <option>Vilnius</option>
            </select>
          </label>
          <div className="range-control" role="group" aria-label="Forecast granularity">
            {(["24H", "72H", "7D", "30D"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={horizon === item}
                onClick={() => setHorizon(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </header>

      {status === "loading" && <section className="market-state">Loading Open-Meteo historical and forecast telemetry…</section>}
      {status === "unavailable" && <section className="market-state">Open-Meteo is unavailable. No stale weather forecast is being substituted.</section>}

      {status === "live" && (
        <>
          <section className="weather-kpi-grid" aria-label="Weather metrics">
            {WEATHER_WIDGET_KEYS.map((key) => {
              const summary = metricSummaries[key];
              const meta = summary.descriptor;
              const isSelected = selectedMetric === key;
              const headlineVal =
                key === "precipitation"
                  ? isPeriodAggregate
                    ? summary.forecast.total ?? summary.historical.total ?? summary.currentValue
                    : summary.currentValue
                  : isPeriodAggregate
                    ? summary.forecast.avg ?? summary.currentValue
                    : summary.currentValue;
              const pastDisplay =
                key === "precipitation" ? summary.historical.total : summary.historical.avg;
              const futureDisplay =
                key === "precipitation" ? summary.forecast.total : summary.forecast.avg;

              return (
                <button
                  key={key}
                  type="button"
                  className={`weather-widget-btn ${isSelected ? "is-selected" : ""}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedMetric(key);
                    setActivePointIndex(null);
                  }}
                >
                  <span className="weather-widget-kicker">{meta.shortLabel}</span>
                  <strong className="weather-widget-value">
                    {formatMetricValue(headlineVal, meta.unit)}
                  </strong>
                  <span className="weather-widget-meta">
                    Past {formatMetricValue(pastDisplay, meta.unit)} · Next {formatMetricValue(futureDisplay, meta.unit)}
                  </span>
                </button>
              );
            })}
          </section>

          <section className="weather-chart-panel" aria-label="Interactive weather and energy forecast chart">
            <header className="weather-chart-header">
              <div className="weather-chart-title-group">
                <p>{subtitle}</p>
                <h2>{location} · {descriptor.title}</h2>
                <p className="weather-chart-explainer">{descriptor.chartExplanation}</p>
              </div>
              <div className="weather-chart-actions">
                <button
                  type="button"
                  className="weather-overlay-toggle"
                  aria-pressed={showOverlay}
                  onClick={() => setShowOverlay((prev) => !prev)}
                >
                  {showOverlay ? `Overlay: ${descriptor.overlayLabel}` : "Show energy overlay"}
                </button>
                <span className="live-price-badge">LIVE · OPEN-METEO</span>
              </div>
            </header>

            <div className="weather-stat-strip">
              <div>
                <span>Historical ({activeSummary.historical.count}{bucketUnit})</span>
                <strong>
                  {formatMetricValue(
                    descriptor.aggregationMode === "sum"
                      ? activeSummary.historical.total
                      : activeSummary.historical.avg,
                    descriptor.unit,
                  )}
                </strong>
              </div>
              <div>
                <span>Latest / Now</span>
                <strong>{formatMetricValue(activeSummary.currentValue, descriptor.unit)}</strong>
              </div>
              <div>
                <span>Forecast ({activeSummary.forecast.count}{bucketUnit})</span>
                <strong>
                  {formatMetricValue(
                    descriptor.aggregationMode === "sum"
                      ? activeSummary.forecast.total
                      : activeSummary.forecast.avg,
                    descriptor.unit,
                  )}
                  <small className="weather-stat-delta">
                    {formatDelta(
                      descriptor.aggregationMode === "sum"
                        ? activeSummary.deltaTotal
                        : activeSummary.deltaAvg,
                      descriptor.unit,
                    )}
                  </small>
                </strong>
              </div>
              <div>
                <span>Peak High</span>
                <strong>
                  {formatMetricValue(
                    activeSummary.forecast.max !== null && activeSummary.historical.max !== null
                      ? Math.max(activeSummary.forecast.max, activeSummary.historical.max)
                      : activeSummary.forecast.max ?? activeSummary.historical.max,
                    descriptor.unit,
                  )}
                </strong>
              </div>
              <div>
                <span>Period Low</span>
                <strong>
                  {formatMetricValue(
                    activeSummary.forecast.min !== null && activeSummary.historical.min !== null
                      ? Math.min(activeSummary.forecast.min, activeSummary.historical.min)
                      : activeSummary.forecast.min ?? activeSummary.historical.min,
                    descriptor.unit,
                  )}
                </strong>
              </div>
            </div>

            <div className="weather-chart-legend">
              <span>
                <i style={{ backgroundColor: descriptor.accentColor }} />
                {descriptor.shortLabel} ({descriptor.unit})
              </span>
              {showOverlay && (
                <span>
                  <i className="is-dashed" style={{ borderTopColor: descriptor.overlayColor }} />
                  {descriptor.overlayLabel} ({descriptor.overlayUnit})
                </span>
              )}
              <span>
                <i className="is-now" />
                Now boundary (Historical ← | → Forecast)
              </span>
              <span className="weather-legend-hint">Hover chart or use ←/→ keys to read every timestamp</span>
            </div>

            <div className={`weather-chart-stage ${showOverlay ? "has-right-axis" : ""}`}>
              <div className="weather-yaxis tabular-nums" aria-label={`${descriptor.shortLabel} axis (${descriptor.unit})`}>
                <span className="weather-yaxis-title">{descriptor.shortLabel} ({descriptor.unit})</span>
                <div className="chart-axis-ticks">
                  {primaryScale.ticks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{formatMetricValue(tick, descriptor.unit)}</span>
                  ))}
                </div>
              </div>

              <div className="weather-plot-column">
                <div
                  className="analytical-chart weather-plot"
                  tabIndex={0}
                  aria-label={`Interactive chart for ${descriptor.title}. Use left and right arrow keys or hover to inspect historical and forecast readings.`}
                  onMouseMove={handlePlotMouseMove}
                  onMouseLeave={() => setActivePointIndex(null)}
                  onKeyDown={handlePlotKeyDown}
                >
                  <svg
                    viewBox="0 0 800 240"
                    preserveAspectRatio="none"
                    role="img"
                    aria-label={`${location} ${selectedMetric === "temperature" ? "temperature and wind" : descriptor.shortLabel.toLowerCase()} forecast`}
                  >
                    <defs>
                      <linearGradient id="weatherAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={descriptor.accentColor} stopOpacity="0.32" />
                        <stop offset="100%" stopColor={descriptor.accentColor} stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {pivotXPct !== null && (
                      <>
                        <rect x="0" y="0" width={(pivotXPct / 100) * 800} height="240" fill="rgba(12, 23, 36, 0.42)" />
                        <rect x={(pivotXPct / 100) * 800} y="0" width={800 - (pivotXPct / 100) * 800} height="240" fill="rgba(26, 51, 74, 0.14)" />
                      </>
                    )}

                    {[20, 70, 121, 171, 222].map((yPos) => (
                      <line key={yPos} x1="0" x2="800" y1={yPos} y2={yPos} stroke="rgba(45, 67, 88, 0.55)" strokeWidth="1" />
                    ))}

                    {descriptor.chartType === "bar" && timeline.length > 0 ? (
                      <>
                        {primaryGeo.coords.map((coord, idx) => {
                          const stepW = Math.max(4, 780 / Math.max(1, timeline.length));
                          const barW = Math.max(3, Math.min(34, stepW * 0.72));
                          const barH = Math.max(2, 222 - coord.y);
                          const x = Math.max(0, Math.min(800 - barW, coord.x - barW / 2));
                          const pt = timeline[idx];
                          const isActive = idx === resolvedActiveIndex;
                          return (
                            <rect
                              key={pt.key}
                              x={x}
                              y={coord.y}
                              width={barW}
                              height={barH}
                              rx="2"
                              fill={descriptor.accentColor}
                              opacity={isActive ? 1 : pt.phase === "historical" ? 0.62 : 0.88}
                            />
                          );
                        })}
                        <path d={primaryGeo.linePath} fill="none" stroke={descriptor.accentColor} strokeWidth="1.5" opacity="0.45" />
                      </>
                    ) : (
                      <>
                        {primaryGeo.areaPath && <path d={primaryGeo.areaPath} fill="url(#weatherAreaGrad)" />}
                        {primaryGeo.linePath && (
                          <path d={primaryGeo.linePath} fill="none" stroke={descriptor.accentColor} strokeWidth="2.8" />
                        )}
                      </>
                    )}

                    {showOverlay && overlayGeo.linePath && (
                      <path
                        d={overlayGeo.linePath}
                        fill="none"
                        stroke={descriptor.overlayColor}
                        strokeWidth="2.1"
                        strokeDasharray="6 5"
                      />
                    )}

                    {pivotXPct !== null && (
                      <line
                        x1={(pivotXPct / 100) * 800}
                        x2={(pivotXPct / 100) * 800}
                        y1="0"
                        y2="240"
                        stroke="rgba(220, 234, 250, 0.52)"
                        strokeWidth="1.5"
                        strokeDasharray="4 4"
                      />
                    )}

                    {activeCoord && (
                      <line
                        x1={activeCoord.x}
                        x2={activeCoord.x}
                        y1="0"
                        y2="240"
                        stroke="rgba(147, 197, 253, 0.6)"
                        strokeWidth="1.2"
                      />
                    )}
                  </svg>

                  {pivotXPct !== null && (
                    <span className="weather-now-marker" style={{ left: `${pivotXPct}%` }}>
                      Now
                    </span>
                  )}

                  {activeCoord && (
                    <span
                      className="weather-focus-dot"
                      style={{
                        left: `${activeCoord.xPct}%`,
                        top: `${activeCoord.yPct}%`,
                        borderColor: descriptor.accentColor,
                      }}
                    />
                  )}
                  {activeOverlayCoord && (
                    <span
                      className="weather-focus-dot is-overlay"
                      style={{
                        left: `${activeOverlayCoord.xPct}%`,
                        top: `${activeOverlayCoord.yPct}%`,
                        borderColor: descriptor.overlayColor,
                      }}
                    />
                  )}
                </div>

                <div className="analytical-axis">
                  {axisTicks.map((tick, index) => (
                    <span key={`${tick}-${index}`}>{tick}</span>
                  ))}
                </div>
              </div>

              {showOverlay && (
                <div className="weather-yaxis is-right tabular-nums" aria-label={`${descriptor.overlayLabel} axis (${descriptor.overlayUnit})`}>
                  <span className="weather-yaxis-title">{descriptor.overlayLabel} ({descriptor.overlayUnit})</span>
                  <div className="chart-axis-ticks">
                    {overlayScale.ticks.map((tick, idx) => (
                      <span key={`ov-${tick}-${idx}`}>{formatMetricValue(tick, descriptor.overlayUnit)}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {activePoint && (
              <div className="weather-readout-bar" aria-live="polite">
                <div className="weather-readout-head">
                  <strong>{activePoint.fullLabel}</strong>
                  <span>{activePoint.phase === "historical" ? "Observed history" : "Forecast"}</span>
                  <span>·</span>
                  <span>
                    {descriptor.shortLabel}:{" "}
                    <b>{formatMetricValue(getMetricValue(activePoint, selectedMetric), descriptor.unit)}</b>
                  </span>
                </div>
                <div className="weather-readout-grid">
                  <div><span>Temperature</span><strong>{activePoint.temperature.toFixed(1)} °C</strong></div>
                  <div><span>Wind / Hub</span><strong>{activePoint.windSpeed.toFixed(1)} km/h ({activePoint.windHubMs.toFixed(1)} m/s)</strong></div>
                  <div><span>Solar GHI</span><strong>{activePoint.solarRadiation.toFixed(0)} W/m²</strong></div>
                  <div><span>Rain / Snow</span><strong>{activePoint.precipitation.toFixed(1)} mm</strong></div>
                  <div><span>Cloud Cover</span><strong>{activePoint.cloudCover.toFixed(0)} %</strong></div>
                  <div><span>Wind Power CF</span><strong>{activePoint.windPowerPct.toFixed(0)} %</strong></div>
                  <div><span>Solar PV CF</span><strong>{activePoint.solarPowerPct.toFixed(0)} %</strong></div>
                  <div><span>Hydro Runoff</span><strong>{activePoint.hydroRunoffMm.toFixed(1)} mm</strong></div>
                </div>
              </div>
            )}
          </section>

          <section className="weather-energy-section" aria-label="Weather impact on energy production">
            <header className="weather-section-head">
              <div>
                <p>WEATHER-TO-ENERGY IMPACT</p>
                <h2>How current & forecast weather affects Nordic energy generation</h2>
              </div>
              <span className="weather-section-note">Select any impact card to plot its historical & forecast curve above</span>
            </header>

            <div className="weather-energy-grid">
              {ENERGY_WIDGET_KEYS.map((key) => {
                const summary = metricSummaries[key];
                const meta = summary.descriptor;
                const isSelected = selectedMetric === key;
                const pivotPoint =
                  activeSummary.pivotIndex >= 0 ? timeline[activeSummary.pivotIndex] ?? timeline[0] : timeline[0];

                let headline = formatMetricValue(summary.currentValue, meta.unit);
                let submeta = `Past ${formatMetricValue(summary.historical.avg, meta.unit)} · Next ${formatMetricValue(summary.forecast.avg, meta.unit)}`;
                let regimeLabel = "";

                if (key === "wind-power" && pivotPoint) {
                  regimeLabel = `${pivotPoint.windRegime} · ~${pivotPoint.windHubMs.toFixed(1)} m/s hub`;
                } else if (key === "solar-power" && pivotPoint) {
                  const sign = pivotPoint.solarThermalDeltaPct >= 0 ? "+" : "";
                  regimeLabel = `${pivotPoint.solarRegime} · Cell temp ${sign}${pivotPoint.solarThermalDeltaPct.toFixed(1)}%`;
                } else if (key === "hydro-inflow") {
                  headline = formatMetricValue(
                    isPeriodAggregate ? hydroAggregates.foreLiquid : pivotPoint?.hydroRunoffMm ?? 0,
                    "mm",
                  );
                  submeta = `Past ${hydroAggregates.histLiquid.toFixed(1)} mm rain · Next ${hydroAggregates.foreLiquid.toFixed(1)} mm (${hydroAggregates.foreSnow.toFixed(1)} mm snow)`;
                  regimeLabel = pivotPoint?.hydroRegime ?? "Catchment monitor";
                } else if (key === "heating-demand" && pivotPoint) {
                  regimeLabel = `${pivotPoint.heatingRegime} · ${pivotPoint.heatingDegrees.toFixed(1)} HDH`;
                }

                return (
                  <button
                    key={key}
                    type="button"
                    className={`weather-widget-btn is-energy ${isSelected ? "is-selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedMetric(key);
                      setActivePointIndex(null);
                    }}
                  >
                    <span className="weather-widget-kicker">{meta.title}</span>
                    <strong className="weather-widget-value">{headline}</strong>
                    <span className="weather-widget-regime">{regimeLabel}</span>
                    <span className="weather-widget-meta">{submeta}</span>
                    <p className="weather-widget-explain">{meta.energyImpactExplanation}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="weather-history-future-panel" aria-label={`Historical and future values for ${descriptor.title}`}>
            <header className="weather-section-head">
              <div>
                <p>SELECTED METRIC BREAKDOWN</p>
                <h2>{descriptor.title} — Historical & Future Values</h2>
              </div>
              <div className="range-control" role="group" aria-label="Timeline phase filter">
                {([
                  { id: "all", label: "All" },
                  { id: "historical", label: "Historical" },
                  { id: "forecast", label: "Forecast" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={phaseFilter === tab.id}
                    onClick={() => setPhaseFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </header>

            <div className={`weather-hf-columns ${phaseFilter === "all" ? "is-split" : "is-single"}`}>
              {(phaseFilter === "all" || phaseFilter === "historical") && (
                <div className="weather-hf-col">
                  <span className="weather-hf-label">
                    Historical window · {activeSummary.historical.count}{" "}
                    {horizon === "24H" || horizon === "72H" ? "hours" : "days"} (latest first)
                  </span>
                  <div className="weather-hf-metrics">
                    <div>
                      <span>{descriptor.aggregationMode === "sum" ? "Total" : "Average"}</span>
                      <strong>
                        {formatMetricValue(
                          descriptor.aggregationMode === "sum"
                            ? activeSummary.historical.total
                            : activeSummary.historical.avg,
                          descriptor.unit,
                        )}
                      </strong>
                    </div>
                    <div>
                      <span>Minimum</span>
                      <strong>{formatMetricValue(activeSummary.historical.min, descriptor.unit)}</strong>
                    </div>
                    <div>
                      <span>Maximum</span>
                      <strong>{formatMetricValue(activeSummary.historical.max, descriptor.unit)}</strong>
                    </div>
                  </div>
                  <div className="weather-timeline-scroll">
                    <table className="weather-timeline-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>{descriptor.shortLabel}</th>
                          <th>{descriptor.overlayLabel}</th>
                          <th>Energy Regime</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historicalTableRows.map((row) => {
                          const rowIndex = timeline.indexOf(row);
                          const isRowActive = rowIndex === resolvedActiveIndex;
                          const energyNote =
                            selectedMetric === "wind-speed" || selectedMetric === "wind-power"
                              ? `${row.windRegime} (${row.windPowerPct.toFixed(0)}%)`
                              : selectedMetric === "solar-radiation" ||
                                  selectedMetric === "solar-power" ||
                                  selectedMetric === "cloud-cover"
                                ? `${row.solarRegime} (${row.solarPowerPct.toFixed(0)}%)`
                                : selectedMetric === "precipitation" || selectedMetric === "hydro-inflow"
                                  ? `${row.hydroRegime} (${row.hydroRunoffMm.toFixed(1)} mm runoff)`
                                  : `${row.heatingRegime} (${row.heatingLoadPct.toFixed(0)}%)`;

                          return (
                            <tr key={`hist-${row.key}`} className={isRowActive ? "is-active-row" : undefined}>
                              <td>
                                <button
                                  type="button"
                                  className="weather-row-btn"
                                  onClick={() => setActivePointIndex(rowIndex)}
                                >
                                  {row.fullLabel}
                                </button>
                              </td>
                              <td className="phase-past">{formatMetricValue(getMetricValue(row, selectedMetric), descriptor.unit)}</td>
                              <td>{formatMetricValue(getMetricValue(row, descriptor.overlayKey), descriptor.overlayUnit)}</td>
                              <td>{energyNote}</td>
                            </tr>
                          );
                        })}
                        {historicalTableRows.length === 0 && (
                          <tr>
                            <td colSpan={4}>No historical rows in this window.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(phaseFilter === "all" || phaseFilter === "forecast") && (
                <div className="weather-hf-col">
                  <span className="weather-hf-label">
                    Future forecast · {activeSummary.forecast.count}{" "}
                    {horizon === "24H" || horizon === "72H" ? "hours" : "days"} (next first)
                  </span>
                  <div className="weather-hf-metrics">
                    <div>
                      <span>{descriptor.aggregationMode === "sum" ? "Total" : "Average"}</span>
                      <strong>
                        {formatMetricValue(
                          descriptor.aggregationMode === "sum"
                            ? activeSummary.forecast.total
                            : activeSummary.forecast.avg,
                          descriptor.unit,
                        )}
                      </strong>
                    </div>
                    <div>
                      <span>Minimum</span>
                      <strong>{formatMetricValue(activeSummary.forecast.min, descriptor.unit)}</strong>
                    </div>
                    <div>
                      <span>Maximum</span>
                      <strong>{formatMetricValue(activeSummary.forecast.max, descriptor.unit)}</strong>
                    </div>
                  </div>
                  <div className="weather-timeline-scroll">
                    <table className="weather-timeline-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>{descriptor.shortLabel}</th>
                          <th>{descriptor.overlayLabel}</th>
                          <th>Energy Regime</th>
                        </tr>
                      </thead>
                      <tbody>
                        {forecastTableRows.map((row) => {
                          const rowIndex = timeline.indexOf(row);
                          const isRowActive = rowIndex === resolvedActiveIndex;
                          const energyNote =
                            selectedMetric === "wind-speed" || selectedMetric === "wind-power"
                              ? `${row.windRegime} (${row.windPowerPct.toFixed(0)}%)`
                              : selectedMetric === "solar-radiation" ||
                                  selectedMetric === "solar-power" ||
                                  selectedMetric === "cloud-cover"
                                ? `${row.solarRegime} (${row.solarPowerPct.toFixed(0)}%)`
                                : selectedMetric === "precipitation" || selectedMetric === "hydro-inflow"
                                  ? `${row.hydroRegime} (${row.hydroRunoffMm.toFixed(1)} mm runoff)`
                                  : `${row.heatingRegime} (${row.heatingLoadPct.toFixed(0)}%)`;

                          return (
                            <tr key={`fore-${row.key}`} className={isRowActive ? "is-active-row" : undefined}>
                              <td>
                                <button
                                  type="button"
                                  className="weather-row-btn"
                                  onClick={() => setActivePointIndex(rowIndex)}
                                >
                                  {row.fullLabel}
                                </button>
                              </td>
                              <td className="phase-future">{formatMetricValue(getMetricValue(row, selectedMetric), descriptor.unit)}</td>
                              <td>{formatMetricValue(getMetricValue(row, descriptor.overlayKey), descriptor.overlayUnit)}</td>
                              <td>{energyNote}</td>
                            </tr>
                          );
                        })}
                        {forecastTableRows.length === 0 && (
                          <tr>
                            <td colSpan={4}>No future forecast rows in this window.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </section>

          <footer className="source-footer">
            <span>
              Source: <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">Open-Meteo</a>
            </span>
            <span>CC BY 4.0 attribution required</span>
            <span>Models: ERA5/ECMWF/DWD blended via Open-Meteo</span>
            {points[0] && (
              <span>
                Updated:{" "}
                {formatIsoDateTime(points[0].retrievedAt, {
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
