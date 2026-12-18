import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerationProduction } from "./generation-production";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("GenerationProduction", () => {
  it("renders generation KPIs without any mock text", () => {
    render(<GenerationProduction />);
    expect(screen.getByRole("heading", { name: "Generation & Production" })).toBeTruthy();
    expect(screen.getByText("Installed capacity")).toBeTruthy();
    expect(screen.getByText("Capacity factor")).toBeTruthy();
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("filters by country and time range", () => {
    render(<GenerationProduction />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Sweden" } });
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByText("Sweden · 7D")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("img", { name: /generation monthly trend/i })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-09-01" } });
    expect(screen.getByText("Sweden · Custom")).toBeTruthy();
  });

  it("renders live Nordic & ENTSO-E generation when endpoint returns live status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett Driftsdata & Energy-Charts",
          installedCapacityMw: 20000,
          data: [
            { timestamp: "2026-12-07T10:00:00.000Z", subcategory: "Hydro", value: 6000, status: "live", source: "Statnett" },
            { timestamp: "2026-12-07T10:00:00.000Z", subcategory: "Nuclear", value: 4000, status: "live", source: "Statnett" },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    expect(screen.getAllByText("10,000 MW").length).toBeGreaterThan(0);
    expect(screen.getByText("20,000 MW")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.getAllByText("60%").length).toBeGreaterThan(0);
  });

  it("shows Source unavailable banner when generation feed returns 503", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "Upstream Nordic & ENTSO-E telemetry temporarily unavailable",
          data: [],
        }),
        { status: 503 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText("Source unavailable")).toBeTruthy());
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("opens detailed insight panel when KPI card or fuel mix bar is clicked", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett Driftsdata",
          installedCapacityMw: 25000,
          data: [
            { timestamp: "2026-12-07T10:00:00.000Z", subcategory: "Hydro", value: 9000, status: "live", source: "Statnett" },
            { timestamp: "2026-12-07T10:00:00.000Z", subcategory: "Wind", value: 3000, status: "live", source: "Statnett" },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Renewable share/i }));
    expect(screen.getByRole("region", { name: "Generation widget details" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Hydro/i }));
    expect(screen.getByText("Hydro Generation Contribution")).toBeTruthy();
  });

  it("displays granular sub-sources, sectors, prices, and trends when inspecting an energy type", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett Driftsdata & Energy-Charts",
          installedCapacityMw: 45000,
          data: [
            { timestamp: "2026-12-18T10:00:00.000Z", subcategory: "Hydro", value: 18000, status: "live", source: "Statnett" },
            { timestamp: "2026-12-18T11:00:00.000Z", subcategory: "Hydro", value: 20000, status: "live", source: "Statnett" },
            { timestamp: "2026-12-18T10:00:00.000Z", subcategory: "Wind", value: 8000, status: "live", source: "Statnett" },
            { timestamp: "2026-12-18T11:00:00.000Z", subcategory: "Wind", value: 9000, status: "live", source: "Statnett" },
          ],
          details: {
            subSources: [
              {
                rawName: "Hydro water reservoir",
                fuelCategory: "Hydro",
                latestMw: 14000,
                avgMw: 13000,
                minMw: 12000,
                maxMw: 14000,
                series: [
                  { timestamp: "2026-12-18T10:00:00.000Z", value: 12000 },
                  { timestamp: "2026-12-18T11:00:00.000Z", value: 14000 },
                ],
              },
              {
                rawName: "Hydro Run-of-River",
                fuelCategory: "Hydro",
                latestMw: 6000,
                avgMw: 6000,
                minMw: 6000,
                maxMw: 6000,
                series: [
                  { timestamp: "2026-12-18T10:00:00.000Z", value: 6000 },
                  { timestamp: "2026-12-18T11:00:00.000Z", value: 6000 },
                ],
              },
            ],
            installedByTechnology: [
              { rawName: "Hydro water reservoir", fuelCategory: "Hydro", capacityMw: 22000 },
            ],
            countryBreakdown: [
              { country: "Norway", code: "NO", generationMw: 19000, consumptionMw: 15000, mix: { Hydro: 16000, Wind: 3000, Nuclear: 0, Thermal: 0, Other: 0 } },
              { country: "Sweden", code: "SE", generationMw: 21000, consumptionMw: 17000, mix: { Hydro: 9000, Wind: 6000, Nuclear: 6000, Thermal: 0, Other: 0 } },
            ],
            zonePrices: { SE3: 75, NO1: 58 },
            hourlyPrices: [
              { timestamp: "2026-12-18T10:00:00.000Z", priceEur: 60 },
              { timestamp: "2026-12-18T11:00:00.000Z", priceEur: 80 },
            ],
            priceZone: "SE3",
            priceSource: "Elprisetjustnu",
            incidents: [],
            measuredAt: "2026-12-18T11:00:00.000Z",
          },
        }),
        { status: 200 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());

    fireEvent.click(screen.getByRole("tab", { name: /Hydro/i }));
    expect(screen.getByText("Hydro Generation Contribution")).toBeTruthy();
    expect(screen.getAllByText("Hydro water reservoir").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hydro Run-of-River").length).toBeGreaterThan(0);
    expect(screen.getByText("Kvilldal")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Sectors & Regions/i }));
    expect(screen.getByText("Production & grid sectors")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Norway/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Price & Economics/i }));
    expect(screen.getByText(/Live captured price vs published Nordic cost benchmarks/i)).toBeTruthy();
    expect(screen.getByText("75.0 €")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Trends & Stats/i }));
    expect(screen.getByRole("img", { name: /Hydro output trend chart/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Grid share/i }));
    expect(screen.getByRole("img", { name: /Hydro share trend chart/i })).toBeTruthy();
  });
});
