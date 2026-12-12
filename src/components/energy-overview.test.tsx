import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORRIDOR_METADATA } from "@/lib/interconnectors";
import { EnergyOverview } from "./energy-overview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildSystemTestPayload() {
  const corridors = CORRIDOR_METADATA.map((meta) => {
    const flow =
      meta.id === "NO2-GB"
        ? 1400
        : meta.id === "DK1-DE"
          ? 1180
          : Math.round(meta.nominalCapacityMw * 0.62);
    const utilizationPct = Number(((flow / meta.nominalCapacityMw) * 100).toFixed(1));
    const point = {
      label: "Now",
      flowMw: flow,
      capacityMw: meta.nominalCapacityMw,
      utilizationPct,
      priceSpreadEur: 12.4,
    };
    return {
      ...meta,
      availableCapacityMw: meta.nominalCapacityMw,
      currentFlowMw: flow,
      status: utilizationPct >= 85 ? ("limited" as const) : ("normal" as const),
      statusNote: "Nominal flow from live Statnett & Energy-Charts",
      fromPriceEur: 31.2,
      toPriceEur: 54.8,
      dataSource: "Statnett & Energy-Charts",
      historyByRange: {
        "1H": [point],
        "24H": [point],
        "7D": [point],
        "30D": [point],
      },
    };
  });

  return {
    status: "ok",
    dataStatus: "live",
    source: "Statnett, Energinet, Energy-Charts, Nord Pool REMIT UMM",
    measuredAt: "2026-12-07T12:00:00.000Z",
    kpis: {
      generationMw: 51200,
      consumptionMw: 47900,
      netBalanceMw: 3300,
      renewablePct: 69,
      genDeltaPct: 2.1,
      consDeltaPct: -0.8,
    },
    mix: [
      { label: "Hydro", mw: 22400, value: 44, color: "#35a7d7" },
      { label: "Wind", mw: 12900, value: 25, color: "#74c69d" },
      { label: "Nuclear", mw: 9800, value: 19, color: "#a78bfa" },
    ],
    curve: {
      generationPath: "M0 150 L800 50",
      consumptionPath: "M0 140 L800 90",
      ticks: ["00:00", "08:00", "16:00", "Now"],
    },
    se3SpotEur: 36.28,
    zonePrices: {
      NO4: 14.2,
      NO3: 19.6,
      NO5: 32.1,
      NO1: 33.4,
      NO2: 41.8,
      SE1: 12.5,
      SE2: 18.4,
      SE3: 36.28,
      SE4: 58.9,
      FI: 47.2,
      DK1: 72.4,
      DK2: 68.1,
      EE: 63.5,
      LV: 64.9,
      LT: 65.8,
      GB: 112.4,
      DE: 88.2,
      PL: 94.6,
    },
    corridors,
    incidents: [
      {
        id: "umm-se2-se3",
        severity: "S2",
        level: "moderate",
        category: "Generation Availability",
        title: "Forsmark Unit 2 · Planned maintenance",
        detail: "SE3 · 540 MW unavailable",
        area: "SE3",
        country: "Sweden",
        impactMw: 540,
        installedMw: 1000,
        availableMw: 460,
        unavailabilityType: "Planned" as const,
        fuelType: "Nuclear",
        unitName: "Forsmark Block 2",
        reason: "Annual turbine inspection",
        remarks: "Scheduled revision proceeding on timeline.",
        version: 2,
        acerId: "ACER-SE3-2",
        affectedAsset: "Forsmark Block 2",
        status: "Active · Unavailable",
        tso: "Svenska kraftnät",
        startedAt: "12-07 04:00 UTC",
        expectedResolution: "12-07 20:00 UTC",
        age: "8h",
        summary: "Official Nord Pool REMIT UMM notice for Forsmark Block 2 (SE3).",
        corridorId: "SE2-SE3",
        externalUrl: "https://umm.nordpoolgroup.com/#/messages/umm-se2-se3",
      },
      {
        id: "umm-dk1-de",
        severity: "S1",
        level: "low",
        category: "Transmission Notice",
        title: "Jutland–DE 400 kV · Thermal limitation",
        detail: "DK1 · 420 MW unavailable",
        area: "DK1",
        country: "Denmark",
        impactMw: 420,
        affectedAsset: "Kassø–Audorf circuit",
        status: "Active · Unavailable",
        tso: "Energinet",
        startedAt: "12-07 06:00 UTC",
        expectedResolution: "12-08 06:00 UTC",
        age: "6h",
        summary: "Official Nord Pool REMIT UMM transmission capacity notice.",
        corridorId: "DK1-DE",
      },
    ],
  };
}

describe("EnergyOverview", () => {
  it("renders live regional situational awareness and contains no mock labels", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 }),
    );
    render(<EnergyOverview />);
    expect(screen.getByRole("heading", { name: /energy overview/i })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Global filters" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("LIVE TELEMETRY")).toBeTruthy());
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("filters the dashboard by country", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 }),
    );
    render(<EnergyOverview />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sweden" })[0]);
    expect(screen.getAllByText("Sweden view").length).toBeGreaterThan(0);
  });

  it("excludes Faroe Islands, Svalbard/Jan Mayen, and Northern Ireland from mainland/GB polygons", async () => {
    const { isMainlandDenmarkPolygon, isMainlandNorwayPolygon, isGreatBritainPolygon } = await import("../lib/geography");
    expect(isMainlandDenmarkPolygon([[8.5, 56.5], [12.5, 55.5]])).toBe(true);
    expect(isMainlandDenmarkPolygon([[-6.7, 62.0], [-7.2, 62.2]])).toBe(false);

    expect(isMainlandNorwayPolygon([[5.3, 60.4], [10.7, 59.9], [18.9, 69.6]])).toBe(true);
    expect(isMainlandNorwayPolygon([[15.5, 78.2], [20.1, 79.0]])).toBe(false);
    expect(isMainlandNorwayPolygon([[-8.5, 71.0], [-8.1, 70.9]])).toBe(false);

    expect(isGreatBritainPolygon([[-5.5, 50.1], [1.7, 52.5], [-3.2, 57.5]])).toBe(true);
    expect(isGreatBritainPolygon([[-8.1, 54.5], [-5.6, 55.1]])).toBe(false);
  });

  it("renders recognizable country shapes, northern DE/PL, GB, and accurately placed energy zones", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 }),
    );
    const { container } = render(<EnergyOverview />);
    expect(screen.getByRole("region", { name: /nordic and baltic transmission map/i })).toBeTruthy();

    for (const cls of ["norway", "sweden", "finland", "denmark", "estonia", "latvia", "lithuania", "united-kingdom", "germany", "poland"]) {
      expect(container.querySelector(`.reference-countries .${cls}`)).toBeTruthy();
    }

    for (const label of [
      "SE1–SE2", "SE2–SE3", "SE3–SE4", "NO4–SE1", "NO3–SE2", "NO1–SE3",
      "NO4–NO3", "NO5–NO1", "NO1–NO2", "SE1–FI", "SE2–FI", "NO2–GB",
      "NO2–DK1", "SE4–DK2", "DK1–DK2", "DK1–DE", "SE4–PL", "SE4–LT", "LT–PL", "FI–EE",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    for (const zone of ["NO5", "NO4", "NO3", "NO2", "NO1", "SE1", "SE2", "SE3", "SE4", "FI", "DK1", "DK2", "EE", "LV", "LT", "GB", "DE", "PL"]) {
      expect(screen.getByText(zone)).toBeTruthy();
    }

    const yOf = (label: string) => Number(screen.getByText(label).getAttribute("y"));
    const xOf = (label: string) => Number(screen.getByText(label).getAttribute("x"));
    expect(yOf("NO4")).toBeLessThan(yOf("NO3"));
    expect(yOf("NO3")).toBeLessThan(yOf("NO1"));
    expect(yOf("NO1")).toBeLessThan(yOf("NO2"));
    expect(xOf("NO5")).toBeLessThan(xOf("NO1"));
    expect(xOf("GB")).toBeLessThan(xOf("DE"));
    expect(xOf("DE")).toBeLessThan(xOf("PL"));
    expect(xOf("DK1")).toBeLessThan(xOf("DK2"));
  });

  it("shows live energy flow on arrows and opens full interconnector usage, capacity %, and history when an arrow is clicked", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 }),
    );
    render(<EnergyOverview />);

    await waitFor(() => expect(screen.getByText("1 400 MW")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /^MW/ }));
    expect(screen.getByText("1.40 GW")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^GW/ }));
    expect(screen.getByText("1 400 MW")).toBeTruthy();

    const dk1DeArrow = screen.getByRole("button", { name: /DK1 to DE interconnector/i });
    fireEvent.click(dk1DeArrow);

    const inspector = screen.getByRole("region", { name: /interconnector details/i });
    expect(inspector).toBeTruthy();
    expect(within(inspector).getByText(/transferring 1 180 MW between DK1/i)).toBeTruthy();
    expect(screen.getAllByText(/DK1 → DE/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Capacity utilization/i)).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: /capacity utilization/i })).toBeTruthy();
    expect(screen.getByRole("img", { name: /DK1–DE flow history/i })).toBeTruthy();
    expect(screen.getByText(/Peak flow/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "7D history" }));
    expect(screen.getByRole("button", { name: "7D history" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /close interconnector details/i }));
    expect(screen.queryByRole("region", { name: /interconnector details/i })).toBeNull();

    const se1Se2Hit = document.querySelectorAll(".reference-flow-hit")[8];
    expect(se1Se2Hit).toBeTruthy();
    fireEvent.click(se1Se2Hit as Element);
    expect(screen.getByRole("region", { name: /interconnector details for SE1–SE2/i })).toBeTruthy();

    const no4Se1ArrowHit = document.querySelectorAll(".reference-flow-arrow-hit")[5];
    expect(no4Se1ArrowHit).toBeTruthy();
    fireEvent.click(no4Se1ArrowHit as Element);
    expect(screen.getByRole("region", { name: /interconnector details for NO4–SE1/i })).toBeTruthy();
  });

  it("filters live REMIT UMM incidents via search, opens incident details on click, and links View all to incidents dashboard", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 }),
    );
    const { container } = render(<EnergyOverview />);
    const viewAll = screen.getByRole("link", { name: /view all/i });
    expect(viewAll.getAttribute("href")).toBe("/dashboards/incidents");

    await waitFor(() => expect(screen.getByText(/Forsmark Unit 2/)).toBeTruthy());
    const incidentBtn = screen.getByRole("button", { name: /forsmark unit 2/i });
    fireEvent.click(incidentBtn);
    const incidentDetail = screen.getByRole("region", { name: /incident details/i });
    expect(incidentDetail).toBeTruthy();
    expect(within(incidentDetail).getAllByText(/Forsmark Block 2/i).length).toBeGreaterThan(0);
    expect(within(incidentDetail).getByText(/Svenska kraftnät/i)).toBeTruthy();
    expect(within(incidentDetail).getByText(/Annual turbine inspection/i)).toBeTruthy();
    expect(within(incidentDetail).getByText(/Scheduled revision proceeding on timeline/i)).toBeTruthy();
    expect(within(incidentDetail).getByRole("progressbar", { name: /outage capacity ratio/i })).toBeTruthy();
    expect(within(incidentDetail).getByRole("link", { name: /open full incident report/i }).getAttribute("href")).toBe(
      "/dashboards/incidents/umm-se2-se3",
    );

    // Zoom in and reset map zoom work cleanly
    const mapSvg = container.querySelector(".reference-map svg");
    expect(mapSvg?.getAttribute("viewBox")).toBe("0 0 720 600");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in map" }));
    expect(mapSvg?.getAttribute("viewBox")).not.toBe("0 0 720 600");
    fireEvent.click(screen.getByRole("button", { name: "Reset map zoom" }));
    expect(mapSvg?.getAttribute("viewBox")).toBe("0 0 720 600");

    fireEvent.click(screen.getByRole("button", { name: /inspect SE2–SE3 on map/i }));
    expect(screen.getByRole("region", { name: /interconnector details for SE2–SE3/i })).toBeTruthy();

    const search = screen.getByRole("textbox", { name: /search assets and events/i });
    fireEvent.change(search, { target: { value: "DK1" } });
    expect(screen.getByText(/Jutland–DE 400 kV/)).toBeTruthy();
    expect(screen.queryByText(/Forsmark Unit 2/)).toBeNull();
  });

  it("displays spot price badges per energy zone, shows hover summary, and opens zone price inspector on click", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/markets/zone")) {
        return new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            zone: "SE3",
            source: "Elprisetjustnu.se",
            unit: "EUR/MWh",
            currentEur: 36.28,
            minEur: 21.4,
            maxEur: 62.5,
            avgEur: 39.8,
            peakHour: "17:00",
            troughHour: "03:00",
            series: [
              { timestamp: "2026-12-11T03:00:00Z", label: "03:00", priceEur: 21.4 },
              { timestamp: "2026-12-11T12:00:00Z", label: "12:00", priceEur: 36.28, isCurrent: true },
              { timestamp: "2026-12-11T17:00:00Z", label: "17:00", priceEur: 62.5 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(buildSystemTestPayload()), { status: 200 });
    });

    const { container } = render(<EnergyOverview />);

    await waitFor(() => expect(screen.getByText("112€")).toBeTruthy());
    expect(screen.getByText("13€")).toBeTruthy();
    expect(screen.getByText("72€")).toBeTruthy();

    const se3Node = container.querySelector('[data-zone-id="SE3"]') as Element;
    expect(se3Node).toBeTruthy();

    fireEvent.mouseEnter(se3Node);
    const hoverStatus = screen.getByRole("status");
    expect(within(hoverStatus).getByText("36.28 €/MWh")).toBeTruthy();
    expect(within(hoverStatus).getByText(/SE3 · Svealand/i)).toBeTruthy();

    fireEvent.mouseLeave(se3Node);
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.click(se3Node);
    const zoneInspector = screen.getByRole("region", { name: /price details for bidding zone SE3/i });
    expect(zoneInspector).toBeTruthy();
    expect(within(zoneInspector).getByText("36.28 €/MWh")).toBeTruthy();

    await waitFor(() =>
      expect(within(zoneInspector).getByRole("img", { name: /SE3 24-hour spot price curve/i })).toBeTruthy(),
    );
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("/api/markets/zone?zone=SE3"), expect.anything());

    const jumpFlowBtn = within(zoneInspector).getAllByRole("button", { name: "Flow" })[0];
    fireEvent.click(jumpFlowBtn);
    expect(screen.getByRole("region", { name: /interconnector details/i })).toBeTruthy();
  });
});
