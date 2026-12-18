"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink, MapPin } from "lucide-react";
import { IncidentLocationMap } from "@/components/incident-location-map";
import type { SystemIncident } from "@/lib/incidents";
import type { AreaTelemetryContext, IncidentGeoAnchor } from "@/lib/incidents-analytics";
import { formatIsoDateTime } from "@/lib/timestamp-format";

interface IncidentDetailPayload {
  status: string;
  dataStatus: "live" | "unavailable";
  source: string;
  measuredAt: string;
  incident: SystemIncident;
  geo: IncidentGeoAnchor;
  timing: {
    isOngoing: boolean;
    label: string;
    durationLabel: string;
  };
  areaContext: AreaTelemetryContext;
  areaImpact: {
    scopeLabel: string;
    headline: string;
    productionEffect: string;
    distributionEffect: string;
    balanceNote: string;
    pctOfAreaGeneration: number;
    unitOutagePct: number | null;
  };
  reason?: string;
}

export function IncidentDetailView({ incidentId }: { incidentId: string }) {
  const [payload, setPayload] = useState<IncidentDetailPayload | null>(null);
  const [state, setState] = useState<"loading" | "live" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetch(`/api/energy/incidents/${encodeURIComponent(incidentId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as IncidentDetailPayload | null;
        if (!active || controller.signal.aborted) return;
        if (res.ok && body?.dataStatus === "live" && body.incident) {
          setPayload(body);
          setState("live");
        } else {
          setErrorMessage(body?.reason ?? "Incident notice could not be loaded.");
          setState("error");
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setErrorMessage("Live REMIT UMM detail feed temporarily unavailable.");
          setState("error");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [incidentId]);

  if (state === "loading") {
    return (
      <main className="analytical-shell">
        <div className="inc-detail-topbar">
          <Link href="/dashboards/incidents" className="inc-back-link">
            <ArrowLeft size={14} aria-hidden="true" /> Back to Incidents & Disruptions
          </Link>
        </div>
        <article className="analytical-panel inc-detail-status">
          <h1>Loading REMIT UMM notice…</h1>
          <p>Fetching official Nord Pool outage specifications and regional system context.</p>
        </article>
      </main>
    );
  }

  if (state === "error" || !payload) {
    return (
      <main className="analytical-shell">
        <div className="inc-detail-topbar">
          <Link href="/dashboards/incidents" className="inc-back-link">
            <ArrowLeft size={14} aria-hidden="true" /> Back to Incidents & Disruptions
          </Link>
        </div>
        <article className="analytical-panel inc-detail-status">
          <h1>Incident detail unavailable</h1>
          <p>{errorMessage ?? "This REMIT UMM notice could not be found."}</p>
          <Link href="/dashboards/incidents" className="inc-primary-action">
            Return to active incidents
          </Link>
        </article>
      </main>
    );
  }

  const { incident, geo, timing, areaContext, areaImpact } = payload;

  return (
    <main className="analytical-shell">
      <div className="inc-detail-topbar">
        <Link href="/dashboards/incidents" className="inc-back-link">
          <ArrowLeft size={14} aria-hidden="true" /> Back to Incidents & Disruptions
        </Link>
        {incident.externalUrl && (
          <a
            href={incident.externalUrl}
            target="_blank"
            rel="noreferrer"
            className="inc-secondary-action"
          >
            Official Nord Pool UMM <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </div>

      <header className="inc-detail-header">
        <p>
          REMIT UMM INCIDENT DETAIL · {geo.zoneCode} · {incident.country.toUpperCase()}
        </p>
        <h1>{incident.title}</h1>
        <div className="inc-impact-meta">
          <span className={`severity ${incident.level}`}>{incident.severity}</span>
          <span>{areaImpact.scopeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{incident.unavailabilityType ?? "Operational"}</span>
          <span aria-hidden="true">·</span>
          <span>{incident.tso}</span>
          <span aria-hidden="true">·</span>
          <span>{timing.label}</span>
        </div>
      </header>

      <section className="incidents-kpi-grid inc-detail-kpis" aria-label="Incident impact summary metrics">
        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Unavailable capacity</span>
          <strong className="tabular-nums">{incident.impactMw.toLocaleString("en-US")} MW</strong>
          <small className="tabular-nums">
            {areaImpact.unitOutagePct !== null
              ? `${areaImpact.unitOutagePct}% of unit capacity`
              : timing.durationLabel}
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Installed vs available</span>
          <strong className="tabular-nums">
            {incident.installedMw
              ? `${incident.installedMw.toLocaleString("en-US")} MW`
              : "See asset specs"}
          </strong>
          <small className="tabular-nums">
            {incident.availableMw !== undefined
              ? `${incident.availableMw.toLocaleString("en-US")} MW remaining available`
              : "REMIT operational schedule"}
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Share of {areaContext.country} output</span>
          <strong className="tabular-nums">{areaImpact.pctOfAreaGeneration}%</strong>
          <small className="tabular-nums">
            vs {areaContext.liveGenerationMw.toLocaleString("en-US")} MW live generation
          </small>
        </article>

        <article className="inc-kpi-card">
          <span className="inc-kpi-label">Scheduled window</span>
          <strong className="tabular-nums">{incident.startedAt}</strong>
          <small className="tabular-nums">
            Expected recovery: {incident.expectedResolution} ({timing.durationLabel})
          </small>
        </article>
      </section>

      <section className="inc-detail-layout">
        <div className="inc-detail-main">
          <article className="analytical-panel inc-impact-panel">
            <header>
              <div>
                <p>REGIONAL GRID & MARKET IMPACT</p>
                <h2>How This Disruption Affects {geo.zoneLabel}</h2>
              </div>
            </header>

            <p className="inc-impact-headline">{areaImpact.headline}</p>

            <div className="inc-effect-blocks">
              <div>
                <span>Energy Production Impact</span>
                <p>{areaImpact.productionEffect}</p>
              </div>
              <div>
                <span>Distribution & Transmission Impact</span>
                <p>{areaImpact.distributionEffect}</p>
              </div>
              <div>
                <span>Area Balance & Price Pressure</span>
                <p>{areaImpact.balanceNote}</p>
              </div>
            </div>
          </article>

          <article className="analytical-panel inc-table-panel">
            <header>
              <div>
                <p>ASSET & CAPACITY SCHEDULE</p>
                <h2>Affected Units & Transfer Corridors</h2>
              </div>
            </header>

            {incident.affectedCorridors && incident.affectedCorridors.length > 0 ? (
              <div className="inc-table-scroll">
                <table className="inc-spec-table tabular-nums">
                  <thead>
                    <tr>
                      <th>Corridor / Border</th>
                      <th>Zone Path</th>
                      <th>Installed</th>
                      <th>Available</th>
                      <th>Unavailable</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incident.affectedCorridors.map((corridor, idx) => (
                      <tr key={`${corridor.name}-${idx}`}>
                        <td>{corridor.name}</td>
                        <td>
                          {corridor.inArea ?? geo.zoneCode} → {corridor.outArea ?? "Neighbor"}
                        </td>
                        <td>{corridor.installedMw.toLocaleString("en-US")} MW</td>
                        <td>{corridor.availableMw.toLocaleString("en-US")} MW</td>
                        <td>{corridor.unavailableMw.toLocaleString("en-US")} MW</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="inc-table-scroll">
                <table className="inc-spec-table tabular-nums">
                  <thead>
                    <tr>
                      <th>Asset / Unit</th>
                      <th>Bidding Zone</th>
                      <th>Fuel / Technology</th>
                      <th>Installed</th>
                      <th>Unavailable</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{incident.unitName ?? incident.affectedAsset}</td>
                      <td>{geo.zoneCode}</td>
                      <td>{incident.fuelType ?? incident.category}</td>
                      <td>
                        {incident.installedMw
                          ? `${incident.installedMw.toLocaleString("en-US")} MW`
                          : "—"}
                      </td>
                      <td>{incident.impactMw.toLocaleString("en-US")} MW</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="analytical-panel inc-meta-panel">
            <header>
              <div>
                <p>REGULATORY FILING</p>
                <h2>Official REMIT UMM Metadata</h2>
              </div>
            </header>

            <div className="inc-spec-grid tabular-nums">
              <div>
                <span>Message ID</span>
                <strong>{incident.id}</strong>
              </div>
              <div>
                <span>Published version</span>
                <strong>{incident.version ? `Revision v${incident.version}` : "Active filing"}</strong>
              </div>
              <div>
                <span>Unavailability reason</span>
                <strong>{incident.reason ?? incident.category}</strong>
              </div>
              <div>
                <span>ACER / Publication</span>
                <strong>
                  {incident.acerId ??
                    (incident.publicationIso
                      ? formatIsoDateTime(incident.publicationIso, {
                          includeSeconds: true,
                          utcSuffix: true,
                        })
                      : incident.startedAt)}
                </strong>
              </div>
            </div>

            <p className="inc-remarks-note">
              <strong>Official summary & remarks:</strong> {incident.remarks ?? incident.summary}
            </p>
          </article>
        </div>

        <aside className="inc-detail-side">
          <IncidentLocationMap
            incidents={[incident]}
            selectedIncident={incident}
            title={`Map Pin: ${geo.zoneLabel}`}
          />

          <article className="analytical-panel inc-area-context-panel">
            <header>
              <div>
                <p>LIVE AREA SNAPSHOT</p>
                <h2>{areaContext.country} System State</h2>
              </div>
            </header>
            <div className="inc-area-facts tabular-nums">
              <div>
                <span>Coordinates</span>
                <strong>
                  <MapPin size={12} aria-hidden="true" /> {geo.lat.toFixed(2)}°N, {geo.lon.toFixed(2)}°E
                </strong>
              </div>
              <div>
                <span>Live generation</span>
                <strong>{areaContext.liveGenerationMw.toLocaleString("en-US")} MW</strong>
              </div>
              <div>
                <span>Live consumption</span>
                <strong>{areaContext.liveConsumptionMw.toLocaleString("en-US")} MW</strong>
              </div>
              <div>
                <span>Cross-border net exchange</span>
                <strong>
                  {areaContext.netExchangeMw >= 0 ? "+" : ""}
                  {areaContext.netExchangeMw.toLocaleString("en-US")} MW (
                  {areaContext.netExchangeMw >= 0 ? "Exporting" : "Importing"})
                </strong>
              </div>
            </div>
          </article>
        </aside>
      </section>
    </main>
  );
}
