"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { formatCorridorFlow, type InterconnectorCorridor } from "@/lib/interconnectors";
import { NORDIC_ZONE_GEO } from "@/lib/incidents-analytics";
import type { SystemIncident } from "@/lib/incidents";
import {
  buildZoneHourlyChart,
  computeZonePriceComparison,
  getZonePriceSourceMeta,
  type ZoneHourlyPricePoint,
} from "@/lib/zone-prices";
import { buildYAxisTicks, formatEurAxisTick } from "@/lib/chart-axis";

interface ZoneApiResponse {
  status: string;
  dataStatus: "live" | "unavailable";
  zone: string;
  source?: string;
  sourceUrl?: string;
  currentEur?: number | null;
  minEur?: number | null;
  maxEur?: number | null;
  avgEur?: number | null;
  peakHour?: string | null;
  troughHour?: string | null;
  series?: ZoneHourlyPricePoint[];
}

export function ZonePriceInspector({
  zone,
  zonePrices,
  corridors,
  incidents,
  unit,
  onSelectCorridor,
  onClose,
}: {
  zone: string;
  zonePrices: Record<string, number>;
  corridors: InterconnectorCorridor[];
  incidents: SystemIncident[];
  unit: "MW" | "GW";
  onSelectCorridor: (corridorId: string) => void;
  onClose: () => void;
}) {
  const [hourlyState, setHourlyState] = useState<{
    status: "loading" | "live" | "unavailable";
    source: string;
    series: ZoneHourlyPricePoint[];
  }>({ status: "loading", source: "", series: [] });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch(`/api/markets/zone?zone=${encodeURIComponent(zone)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as ZoneApiResponse | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.dataStatus === "live" && Array.isArray(body.series) && body.series.length > 0) {
          setHourlyState({
            status: "live",
            source: body.source ?? "",
            series: body.series,
          });
        } else {
          setHourlyState({ status: "unavailable", source: "", series: [] });
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setHourlyState({ status: "unavailable", source: "", series: [] });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [zone]);

  const comparison = useMemo(
    () => computeZonePriceComparison(zonePrices, zone, corridors),
    [corridors, zone, zonePrices],
  );
  const geo = NORDIC_ZONE_GEO[zone];
  const sourceMeta = useMemo(() => getZonePriceSourceMeta(zone), [zone]);
  const chart = useMemo(() => buildZoneHourlyChart(hourlyState.series), [hourlyState.series]);
  const priceYTicks = useMemo(() => {
    const minEur = chart.axisMinEur ?? 0;
    const maxEur = chart.axisMaxEur ?? 100;
    return buildYAxisTicks(minEur, maxEur, 3, (val) =>
      formatEurAxisTick(val, maxEur - minEur),
    );
  }, [chart.axisMaxEur, chart.axisMinEur]);

  const zoneIncidents = useMemo(
    () =>
      incidents.filter(
        (inc) =>
          inc.area.toUpperCase().includes(zone) ||
          (inc.corridorId ? inc.corridorId.toUpperCase().includes(zone) : false),
      ),
    [incidents, zone],
  );

  const totalConnectedNtcMw = useMemo(
    () => comparison.connectedCorridors.reduce((sum, item) => sum + item.capacityMw, 0),
    [comparison.connectedCorridors],
  );

  const axisTicks = useMemo(() => {
    const pts = hourlyState.series;
    if (pts.length === 0) return [];
    if (pts.length <= 5) return pts.map((p) => p.label);
    const idxs = [0, Math.floor((pts.length - 1) * 0.25), Math.floor((pts.length - 1) * 0.5), Math.floor((pts.length - 1) * 0.75), pts.length - 1];
    return Array.from(new Set(idxs)).map((i) => pts[i].label);
  }, [hourlyState.series]);

  const summarySentence = useMemo(() => {
    if (comparison.priceEur === null) {
      return `Live spot pricing for ${geo?.label ?? zone} is currently not reporting from the ${sourceMeta.provider} feed.`;
    }
    const base = `${geo?.label ?? zone} clears at ${comparison.priceEur.toFixed(2)} €/MWh (${comparison.tier.label.toLowerCase()}).`;
    if (comparison.deltaVsAvgEur !== null && comparison.nordicAverageEur !== null && comparison.rank) {
      const dir =
        Math.abs(comparison.deltaVsAvgEur) < 0.5
          ? "in line with"
          : comparison.deltaVsAvgEur > 0
            ? `${Math.abs(comparison.deltaVsAvgEur).toFixed(2)} €/MWh above`
            : `${Math.abs(comparison.deltaVsAvgEur).toFixed(2)} €/MWh below`;
      return `${base} That sits ${dir} the ${comparison.pricedZoneCount}-zone Nordic/Baltic average (${comparison.nordicAverageEur.toFixed(2)} €/MWh), ranking #${comparison.rank.position} of ${comparison.rank.total} lowest-cost zones.`;
    }
    return base;
  }, [comparison, geo?.label, sourceMeta.provider, zone]);

  const currentDot = chart.coords.find((c) => c.point.isCurrent) ?? chart.coords[chart.coords.length - 1] ?? null;
  const intradaySpread =
    chart.maxEur !== null && chart.minEur !== null ? Number((chart.maxEur - chart.minEur).toFixed(2)) : null;

  return (
    <aside
      className="interconnector-inspector zone-price-inspector"
      role="region"
      aria-label={`Price details for bidding zone ${zone}`}
    >
      <div className="inspector-head">
        <div>
          <div className="inspector-route">
            <span className="inspector-zones">
              Zone {zone} · {geo?.country ?? "Nordic Grid"}
            </span>
            <span className="inspector-sep" aria-hidden="true">·</span>
            <span className={`zone-tier-badge tier-${comparison.tier.tier}`}>
              {comparison.tier.label}
            </span>
          </div>
          <h3>{geo?.label ?? `Bidding Zone ${zone}`}</h3>
          <p className="inspector-meta">
            {hourlyState.source || sourceMeta.provider} · {sourceMeta.market}
          </p>
        </div>
        <button
          type="button"
          className="inspector-close"
          aria-label="Close zone price details"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="inspector-explanation">
        <p>{summarySentence}</p>
        {zoneIncidents.length > 0 && (
          <p className="inspector-explanation-price">
            Active grid notice: {zoneIncidents[0].title} ({zoneIncidents[0].detail}).
          </p>
        )}
      </div>

      <div className="inspector-kpis tabular-nums">
        <div className="inspector-kpi">
          <span>Current spot price</span>
          <strong>
            {comparison.priceEur !== null ? `${comparison.priceEur.toFixed(2)} €/MWh` : "— €/MWh"}
          </strong>
          <small>{comparison.tier.rangeHint}</small>
        </div>
        <div className="inspector-kpi">
          <span>vs Nordic average</span>
          <strong
            className={
              comparison.deltaVsAvgEur === null
                ? ""
                : comparison.deltaVsAvgEur <= 0
                  ? "zone-delta-low"
                  : "zone-delta-high"
            }
          >
            {comparison.deltaVsAvgEur !== null
              ? `${comparison.deltaVsAvgEur >= 0 ? "+" : ""}${comparison.deltaVsAvgEur.toFixed(2)} €/MWh`
              : "—"}
          </strong>
          <small>
            {comparison.nordicAverageEur !== null
              ? `Regional avg ${comparison.nordicAverageEur.toFixed(2)} €/MWh`
              : "Awaiting regional average"}
          </small>
        </div>
        <div className="inspector-kpi">
          <span>Zonal price rank</span>
          <strong>
            {comparison.rank ? `#${comparison.rank.position} of ${comparison.rank.total}` : "—"}
          </strong>
          <small>
            {comparison.nordicMinEur !== null && comparison.nordicMaxEur !== null
              ? `Span ${comparison.nordicMinEur.toFixed(0)}–${comparison.nordicMaxEur.toFixed(0)} € across map`
              : "Lowest cost = #1"}
          </small>
        </div>
        <div className="inspector-kpi">
          <span>Connected transfer</span>
          <strong>{formatCorridorFlow(totalConnectedNtcMw, unit)}</strong>
          <small>{comparison.connectedCorridors.length} interconnected corridors</small>
        </div>
      </div>

      <div className="inspector-history">
        <div className="inspector-history-head">
          <div>
            <span className="inspector-section-label">TODAY&apos;S HOURLY PRICE PROFILE (EUR/MWh)</span>
            <p className="inspector-note">{sourceMeta.note}</p>
          </div>
        </div>

        <div className="inspector-chart-box">
          {hourlyState.status === "loading" ? (
            <div className="zone-chart-state">Syncing live 24h zonal price curve…</div>
          ) : hourlyState.status === "unavailable" || chart.coords.length === 0 ? (
            <div className="zone-chart-state">24h hourly curve unavailable for {zone} right now.</div>
          ) : (
            <>
              <div className="inspector-chart-stage">
                <div className="inspector-y-axis tabular-nums" aria-label="Spot price Y-axis in EUR per MWh">
                  <span className="chart-axis-title">Spot (€/MWh)</span>
                  <div className="chart-axis-ticks">
                    {priceYTicks.map((tick, idx) => (
                      <span key={`${tick}-${idx}`}>{tick}</span>
                    ))}
                  </div>
                </div>
                <div className="inspector-plot-col">
                  <svg
                    viewBox={`0 0 ${chart.width} ${chart.height}`}
                    role="img"
                    aria-label={`${zone} 24-hour spot price curve`}
                  >
                    <defs>
                      <linearGradient id={`zonePriceGrad-${zone}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#74c69d" stopOpacity="0.34" />
                        <stop offset="100%" stopColor="#74c69d" stopOpacity="0.03" />
                      </linearGradient>
                    </defs>
                    {chart.areaPath && <path d={chart.areaPath} fill={`url(#zonePriceGrad-${zone})`} />}
                    {chart.linePath && (
                      <path d={chart.linePath} fill="none" stroke="#74c69d" strokeWidth="2.2" />
                    )}
                    {currentDot && (
                      <circle
                        cx={currentDot.x}
                        cy={currentDot.y}
                        r="4"
                        fill="#edf3f7"
                        stroke="#35a7d7"
                        strokeWidth="2"
                      />
                    )}
                  </svg>
                  <div className="inspector-axis">
                    {axisTicks.map((tick, idx) => (
                      <span key={`${tick}-${idx}`}>{tick}</span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="inspector-chart-legend">
                <span><i className="zone-curve" /> Hourly EUR/MWh</span>
                <span><i className="zone-now" /> Current interval ({currentDot?.point.label ?? "Now"})</span>
              </div>
            </>
          )}
        </div>

        {chart.avgEur !== null && (
          <div className="inspector-summary-row tabular-nums">
            <div>
              <span>Peak ({chart.peakLabel})</span>
              <strong>{chart.maxEur?.toFixed(2)} €</strong>
            </div>
            <div>
              <span>Daily avg</span>
              <strong>{chart.avgEur.toFixed(2)} €</strong>
            </div>
            <div>
              <span>Low ({chart.troughLabel})</span>
              <strong>{chart.minEur?.toFixed(2)} €</strong>
            </div>
            <div>
              <span>Intraday swing</span>
              <strong>{intradaySpread !== null ? `${intradaySpread.toFixed(2)} €` : "—"}</strong>
            </div>
          </div>
        )}

        {comparison.connectedCorridors.length > 0 && (
          <div className="inspector-table-wrap">
            <table className="inspector-table">
              <thead>
                <tr>
                  <th>Neighbor link</th>
                  <th className="num">Peer spot</th>
                  <th className="num">Spread</th>
                  <th className="num">Flow</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {comparison.connectedCorridors.map((link) => (
                  <tr key={link.corridorId}>
                    <td>
                      {link.peerZone} ({link.direction === "export" ? "to" : "from"})
                    </td>
                    <td className="num">
                      {link.peerPriceEur !== null ? `${link.peerPriceEur.toFixed(2)} €` : "—"}
                    </td>
                    <td className="num">
                      {link.spreadEur !== null
                        ? `${link.spreadEur >= 0 ? "+" : ""}${link.spreadEur.toFixed(2)} €`
                        : "—"}
                    </td>
                    <td className="num">{formatCorridorFlow(link.flowMw, unit)}</td>
                    <td className="num">
                      <button
                        type="button"
                        className="zone-corridor-jump"
                        onClick={() => onSelectCorridor(link.corridorId)}
                      >
                        Flow
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <footer className="inspector-footer">
        <span>
          Source: {hourlyState.source || sourceMeta.provider} · Updated from live bidding zone auction
        </span>
        <Link href="/dashboards/markets" className="inspector-grid-link">
          Markets <ArrowUpRight size={12} aria-hidden="true" />
        </Link>
      </footer>
    </aside>
  );
}
