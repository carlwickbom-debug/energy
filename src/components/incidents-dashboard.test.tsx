import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IncidentsDashboard } from "./incidents-dashboard";
import { IncidentDetailView } from "./incident-detail-view";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAMPLE_INCIDENTS = [
  {
    id: "umm-prod-101",
    severity: "S3" as const,
    level: "high" as const,
    category: "Generation Availability",
    title: "Ringhals 4 (G41) · Turbine inspection",
    detail: "SE3 · 1130 MW unavailable",
    area: "SE3",
    country: "Sweden",
    impactMw: 1130,
    installedMw: 1130,
    availableMw: 0,
    unavailabilityType: "Forced" as const,
    fuelType: "Nuclear",
    unitName: "Ringhals 4 · G41",
    reason: "Turbine valve maintenance",
    remarks: "Return to full capacity expected following vibration test.",
    affectedAsset: "Ringhals 4",
    status: "Active · Unavailable",
    tso: "Ringhals AB",
    startedAt: "12-11 04:00 UTC",
    expectedResolution: "12-14 18:00 UTC",
    startIso: "2026-12-10T04:00:00.000Z",
    stopIso: "2026-12-14T18:00:00.000Z",
    age: "6h",
    summary: "Forced turbine outage at Ringhals 4.",
    externalUrl: "https://umm.nordpoolgroup.com/#/messages/umm-prod-101",
  },
  {
    id: "umm-dist-202",
    severity: "S2" as const,
    level: "moderate" as const,
    category: "Transmission Notice",
    title: "NO1 → SE3 · Interconnector derate",
    detail: "NO1 · 450 MW unavailable",
    area: "NO1",
    country: "Norway",
    impactMw: 450,
    installedMw: 2145,
    availableMw: 1695,
    unavailabilityType: "Planned" as const,
    unitName: "420ADAL-FROGNER",
    reason: "Planned line protection work",
    affectedAsset: "420ADAL-FROGNER",
    affectedCorridors: [
      {
        name: "NO1 → SE3",
        inArea: "NO1",
        outArea: "SE3",
        installedMw: 2145,
        availableMw: 1695,
        unavailableMw: 450,
      },
    ],
    corridorId: "NO1-SE3",
    status: "Active · Unavailable",
    tso: "Statnett SF",
    startedAt: "12-11 07:00 UTC",
    expectedResolution: "12-13 15:00 UTC",
    startIso: "2026-12-10T07:00:00.000Z",
    stopIso: "2026-12-13T15:00:00.000Z",
    age: "3h",
    summary: "Cross-border transfer capacity limited between Norway and Sweden.",
    externalUrl: "https://umm.nordpoolgroup.com/#/messages/umm-dist-202",
  },
];

describe("IncidentsDashboard and IncidentDetailView", () => {
  it("renders production/distribution KPIs, explanatory timeline chart, map pins, and page links", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            source: "Nord Pool REMIT UMM, Statnett & Energy-Charts",
            measuredAt: "2026-12-11T12:00:00.000Z",
            country: "Nordic & Baltic",
            areaContext: {
              country: "Nordic & Baltic",
              liveGenerationMw: 45000,
              liveConsumptionMw: 43200,
              netExchangeMw: 1800,
              installedCapacityMw: 92000,
            },
            incidents: SAMPLE_INCIDENTS,
          }),
          { status: 200 },
        ),
      ),
    );

    render(<IncidentsDashboard />);

    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "Energy Incidents & System Disruptions" })).toBeTruthy();

    // Production vs Distribution KPI cards
    expect(screen.getByText("Production capacity offline")).toBeTruthy();
    expect(screen.getAllByText("1,130 MW").length).toBeGreaterThan(0);
    expect(screen.getByText("Distribution & grid limits")).toBeTruthy();
    expect(screen.getAllByText("450 MW").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1,580 MW").length).toBeGreaterThan(0);

    // Explanatory chart context
    expect(screen.getByText(/Tracks REMIT UMM unavailable capacity \(MW\)/i)).toBeTruthy();

    // Selecting the transmission incident updates map pin and area impact analysis
    const distRowBtn = screen.getAllByRole("button", { name: /NO1 → SE3 · Interconnector derate/i })[0];
    fireEvent.click(distRowBtn);
    await waitFor(() =>
      expect(screen.getByText(/Distribution & Transmission Constraint/i)).toBeTruthy(),
    );
    expect(screen.getByText(/Pinned: NO1 ↔ SE3/i)).toBeTruthy();

    // Every incident row includes a link to the dedicated detail route
    const detailLinks = screen.getAllByRole("link", { name: /More details/i });
    expect(detailLinks[0].getAttribute("href")).toBe("/dashboards/incidents/umm-prod-101");
    expect(detailLinks[1].getAttribute("href")).toBe("/dashboards/incidents/umm-dist-202");

    // Scope filter narrows list & KPIs cleanly
    fireEvent.click(screen.getByRole("button", { name: "Distribution & grid" }));
    expect(screen.getByText("1 notice")).toBeTruthy();
  });

  it("renders dedicated IncidentDetailView with map location, corridor breakdown, and REMIT metadata", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            source: "Nord Pool REMIT UMM, Statnett & Energy-Charts",
            measuredAt: "2026-12-11T12:00:00.000Z",
            incident: SAMPLE_INCIDENTS[1],
            geo: {
              zoneCode: "NO1",
              zoneLabel: "NO1 ↔ SE3 (Hasle / Halden)",
              lon: 11.4,
              lat: 59.3,
              isCorridor: true,
              corridorId: "NO1-SE3",
            },
            timing: {
              isOngoing: true,
              label: "Active · 51h left",
              durationLabel: "3.3d window",
            },
            areaContext: {
              country: "Norway",
              liveGenerationMw: 18500,
              liveConsumptionMw: 16200,
              netExchangeMw: 2300,
              installedCapacityMw: 39000,
            },
            areaImpact: {
              scopeLabel: "Distribution & Transmission Constraint",
              headline: "Transfer capacity around NO1 ↔ SE3 (Hasle / Halden) is restricted by 450 MW.",
              productionEffect: "Upstream hydro surplus cannot freely evacuate southwards.",
              distributionEffect: "Affected grid path: NO1 → SE3 (450 MW capped, 1695 MW ATC remaining).",
              balanceNote: "Downstream importing areas rely on local generation.",
              pctOfAreaGeneration: 2.4,
              unitOutagePct: 21,
            },
          }),
          { status: 200 },
        ),
      ),
    );

    render(<IncidentDetailView incidentId="umm-dist-202" />);
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "NO1 → SE3 · Interconnector derate" })).toBeTruthy(),
    );
    expect(screen.getByText(/Map Pin: NO1 ↔ SE3/i)).toBeTruthy();
    expect(screen.getByText(/450 MW capped, 1695 MW ATC remaining/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Back to Incidents & Disruptions/i }).getAttribute("href")).toBe(
      "/dashboards/incidents",
    );
  });
});
