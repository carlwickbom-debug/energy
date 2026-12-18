"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import {
  formatCorridorFlow,
  getInterconnectorHeadroomMw,
  getInterconnectorUtilizationPct,
  summarizeInterconnectorHistory,
  type FlowTimeHorizon,
  type InterconnectorCorridor,
} from "@/lib/interconnectors";
import { buildYAxisTicks, formatPowerAxisTick } from "@/lib/chart-axis";
import { pickAxisTicks } from "@/lib/time-granularity";

const HORIZONS: FlowTimeHorizon[] = ["1H", "24H", "7D", "30D"];

export function InterconnectorInspector({
  corridor,
  unit,
  defaultHorizon,
  onClose,
}: {
  corridor: InterconnectorCorridor;
  unit: "MW" | "GW";
  defaultHorizon: FlowTimeHorizon;
  onClose: () => void;
}) {
  const [horizon, setHorizon] = useState<FlowTimeHorizon>(defaultHorizon);

  const history = corridor.historyByRange[horizon];
  const latestPoint = history[history.length - 1];
  const activeFlowMw =
    horizon === "1H" || horizon === "24H"
      ? corridor.currentFlowMw
      : latestPoint?.flowMw ?? corridor.currentFlowMw;
  const activeCapacityMw =
    horizon === "1H" || horizon === "24H"
      ? corridor.availableCapacityMw
      : latestPoint?.capacityMw ?? corridor.availableCapacityMw;

  const utilizationPct = getInterconnectorUtilizationPct(activeFlowMw, activeCapacityMw);
  const headroomMw = getInterconnectorHeadroomMw(activeFlowMw, activeCapacityMw);
  const deratedMw = Math.max(0, corridor.nominalCapacityMw - corridor.availableCapacityMw);
  const hasPrices = corridor.fromPriceEur !== null && corridor.toPriceEur !== null;
  const priceSpreadEur = hasPrices
    ? (corridor.toPriceEur as number) - (corridor.fromPriceEur as number)
    : null;
  const summary = useMemo(() => summarizeInterconnectorHistory(history), [history]);

  const chartGeometry = useMemo(() => {
    const width = 320;
    const height = 104;
    const padX = 10;
    const padY = 12;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;
    const maxCap = Math.max(
      corridor.nominalCapacityMw,
      ...history.map((point) => Math.max(point.flowMw, point.capacityMw)),
      1,
    );

    const coords = history.map((point, idx) => {
      const x =
        history.length <= 1
          ? padX + usableW / 2
          : padX + (idx / (history.length - 1)) * usableW;
      const y = padY + (1 - point.flowMw / maxCap) * usableH;
      const capY = padY + (1 - point.capacityMw / maxCap) * usableH;
      return { x, y, capY, point };
    });

    const flowLine = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const capLine = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.capY.toFixed(1)}`).join(" ");
    const areaPath =
      coords.length > 0
        ? `${flowLine} L${coords[coords.length - 1].x.toFixed(1)},${(height - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(height - padY).toFixed(1)} Z`
        : "";

    return { width, height, maxCap, coords, flowLine, capLine, areaPath };
  }, [corridor.nominalCapacityMw, history]);

  const yTicks = useMemo(
    () =>
      buildYAxisTicks(0, chartGeometry.maxCap, 3, (val) =>
        formatPowerAxisTick(val, unit, chartGeometry.maxCap),
      ),
    [chartGeometry.maxCap, unit],
  );

  const isLimited = corridor.status === "limited" || utilizationPct >= 85;
  const flowSummaryText =
    activeFlowMw === 0
      ? `Zero physical exchange is currently scheduled on ${corridor.corridorName} between ${corridor.fromZone} and ${corridor.toZone}, leaving all ${formatCorridorFlow(activeCapacityMw, unit)} of NTC capacity available.`
      : `${corridor.corridorName} is transferring ${formatCorridorFlow(activeFlowMw, unit)} between ${corridor.fromZone} (${corridor.fromCountry}) and ${corridor.toZone} (${corridor.toCountry}) — ${utilizationPct.toFixed(1)}% of its ${formatCorridorFlow(activeCapacityMw, unit)} available NTC ceiling (${formatCorridorFlow(headroomMw, unit)} headroom remaining).`;
  const priceContextText =
    hasPrices && priceSpreadEur !== null
      ? Math.abs(priceSpreadEur) < 0.5
        ? `Zone spot prices are nearly converged (${corridor.fromZone} ${(corridor.fromPriceEur as number).toFixed(2)} €/MWh vs ${corridor.toZone} ${(corridor.toPriceEur as number).toFixed(2)} €/MWh).`
        : `${priceSpreadEur > 0 ? corridor.toZone : corridor.fromZone} is trading ${Math.abs(priceSpreadEur).toFixed(2)} €/MWh higher than ${priceSpreadEur > 0 ? corridor.fromZone : corridor.toZone}, driving cross-zonal arbitrage across the ${corridor.technology.toLowerCase()}.`
      : null;

  return (
    <aside
      className="interconnector-inspector"
      role="region"
      aria-label={`Interconnector details for ${corridor.label}`}
    >
      <div className="inspector-head">
        <div>
          <div className="inspector-route">
            <span className="inspector-zones">
              {corridor.fromZone} <ArrowRight size={13} aria-hidden="true" /> {corridor.toZone}
            </span>
            <span className="inspector-sep" aria-hidden="true">·</span>
            <span className={isLimited ? "inspector-status limited" : "inspector-status normal"}>
              {isLimited ? "Capacity limited" : "Normal operation"}
            </span>
          </div>
          <h3>{corridor.corridorName}</h3>
          <p className="inspector-meta">
            {corridor.fromCountry} to {corridor.toCountry} · {corridor.technology} · {corridor.voltageKv} kV · {corridor.lengthKm} km
          </p>
        </div>
        <button
          type="button"
          className="inspector-close"
          aria-label="Close interconnector details"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="inspector-explanation">
        <p>{flowSummaryText}</p>
        {priceContextText && <p className="inspector-explanation-price">{priceContextText}</p>}
      </div>

      <div className="inspector-kpis">
        <div className="inspector-kpi">
          <span>Current usage</span>
          <strong className="tabular-nums">{formatCorridorFlow(activeFlowMw, unit)}</strong>
          <small>{corridor.fromZone} → {corridor.toZone} active flow</small>
        </div>
        <div className="inspector-kpi">
          <span>Capacity utilization</span>
          <strong className="tabular-nums">{utilizationPct.toFixed(1)}%</strong>
          <div
            className="utilization-track"
            role="progressbar"
            aria-label="Capacity utilization percentage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(utilizationPct)}
          >
            <div
              className={isLimited ? "utilization-fill limited" : "utilization-fill"}
              style={{ width: `${utilizationPct}%` }}
            />
          </div>
        </div>
        <div className="inspector-kpi">
          <span>Available capacity (NTC)</span>
          <strong className="tabular-nums">{formatCorridorFlow(activeCapacityMw, unit)}</strong>
          <small>
            {deratedMw > 0
              ? `Nominal ${formatCorridorFlow(corridor.nominalCapacityMw, unit)} (−${formatCorridorFlow(deratedMw, unit)})`
              : `Full nominal capacity`}
          </small>
        </div>
        <div className="inspector-kpi">
          <span>Remaining headroom</span>
          <strong className="tabular-nums">{formatCorridorFlow(headroomMw, unit)}</strong>
          <small className="tabular-nums">
            {priceSpreadEur !== null
              ? `Price spread ${priceSpreadEur >= 0 ? "+" : ""}${priceSpreadEur.toFixed(2)} €/MWh`
              : "Spot spread unavailable"}
          </small>
        </div>
      </div>

      <div className="inspector-history">
        <div className="inspector-history-head">
          <div>
            <span className="inspector-section-label">FLOW & CAPACITY HISTORY</span>
            <p className="inspector-note">{corridor.statusNote}</p>
          </div>
          <div className="inspector-horizon-tabs" role="group" aria-label="History timeframe">
            {HORIZONS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`${item} history`}
                aria-pressed={horizon === item}
                className={horizon === item ? "active" : ""}
                onClick={() => setHorizon(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="inspector-chart-box">
          <div className="inspector-chart-stage">
            <div className="inspector-y-axis tabular-nums" aria-label={`Flow Y-axis (${unit})`}>
              <span className="chart-axis-title">Flow ({unit})</span>
              <div className="chart-axis-ticks">
                {yTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
            <div className="inspector-plot-col">
              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                role="img"
                aria-label={`${corridor.label} flow history`}
              >
                <defs>
                  <linearGradient id={`flowGrad-${corridor.id}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={isLimited ? "#e0a64e" : "#59a9ff"} stopOpacity="0.32" />
                    <stop offset="100%" stopColor={isLimited ? "#e0a64e" : "#59a9ff"} stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {chartGeometry.areaPath && (
                  <path d={chartGeometry.areaPath} fill={`url(#flowGrad-${corridor.id})`} />
                )}
                {chartGeometry.capLine && (
                  <path
                    d={chartGeometry.capLine}
                    fill="none"
                    stroke="#6b8296"
                    strokeWidth="1.2"
                    strokeDasharray="4 4"
                  />
                )}
                {chartGeometry.flowLine && (
                  <path
                    d={chartGeometry.flowLine}
                    fill="none"
                    stroke={isLimited ? "#e0a64e" : "#59a9ff"}
                    strokeWidth="2.2"
                  />
                )}
                {chartGeometry.coords.map((item) => (
                  <circle
                    key={item.point.label}
                    cx={item.x}
                    cy={item.y}
                    r="2.4"
                    fill={isLimited ? "#f5c478" : "#9bd0ff"}
                  />
                ))}
              </svg>
              <div className="inspector-axis">
                {pickAxisTicks(
                  history.map((point) => point.label),
                  3,
                ).map((tick, idx) => (
                  <span key={`${tick}-${idx}`}>{tick}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="inspector-chart-legend">
            <span><i className={isLimited ? "flow limited" : "flow"} /> Actual flow</span>
            <span><i className="cap" /> Available NTC ceiling</span>
          </div>
        </div>

        <div className="inspector-summary-row tabular-nums">
          <div>
            <span>Peak flow</span>
            <strong>{formatCorridorFlow(summary.peakFlowMw, unit)}</strong>
          </div>
          <div>
            <span>Average flow</span>
            <strong>{formatCorridorFlow(summary.avgFlowMw, unit)}</strong>
          </div>
          <div>
            <span>Min flow</span>
            <strong>{formatCorridorFlow(summary.minFlowMw, unit)}</strong>
          </div>
          <div>
            <span>Peak usage</span>
            <strong>{summary.peakUtilizationPct}%</strong>
          </div>
        </div>

        <div className="inspector-table-wrap">
          <table className="inspector-table">
            <thead>
              <tr>
                <th>Interval</th>
                <th>Direction</th>
                <th className="num">Flow</th>
                <th className="num">NTC</th>
                <th className="num">Usage</th>
                <th className="num">Spread</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {history.slice(-5).reverse().map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>{corridor.fromZone} → {corridor.toZone}</td>
                  <td className="num">{formatCorridorFlow(row.flowMw, unit)}</td>
                  <td className="num">{formatCorridorFlow(row.capacityMw, unit)}</td>
                  <td className="num">{row.utilizationPct.toFixed(1)}%</td>
                  <td className="num">{row.priceSpreadEur.toFixed(2)} €</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <footer className="inspector-footer">
        <span>
          TSOs: {corridor.tsoOperators} · {corridor.fromZone} {corridor.fromPriceEur !== null ? `${corridor.fromPriceEur.toFixed(2)} €` : "—"} → {corridor.toZone} {corridor.toPriceEur !== null ? `${corridor.toPriceEur.toFixed(2)} €` : "—"} · {corridor.dataSource}
        </span>
        <Link href="/dashboards/grid" className="inspector-grid-link">
          Grid view
        </Link>
      </footer>
    </aside>
  );
}
