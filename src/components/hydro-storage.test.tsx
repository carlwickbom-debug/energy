import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HydroStorage } from "./hydro-storage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HydroStorage", () => {
  it("renders live NVE hydro reservoirs, Statnett hydro MW, and Open-Meteo inflow", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "NVE Magasinstatistikk, Statnett Driftsdata & Open-Meteo",
          city: "Oslo",
          latestDate: "2026-11-29",
          kpis: {
            reservoirFillPct: 75.8,
            storedGwh: 66200,
            capacityGwh: 87400,
            hydroOutputMw: 17320,
            windOutputMw: 4200,
            weeklyChangePct: -1.3,
            hydroSharePct: 58.2,
          },
          precipitationMm: 1.4,
          areas: [
            { code: "NO1", label: "NO1 · Østlandet", fillPct: 71.2, storedTwh: 4.5, capacityTwh: 6.3, changePct: -1.1, date: "2026-11-29" },
            { code: "NO2", label: "NO2 · Sørlandet", fillPct: 79.4, storedTwh: 26.8, capacityTwh: 33.7, changePct: -0.9, date: "2026-11-29" },
          ],
          trendPath: "M0 100 L800 80",
          ticks: ["2026-06-21", "2026-11-29"],
        }),
        { status: 200 },
      ),
    );

    render(<HydroStorage />);
    await waitFor(() => expect(screen.getByText("Live NVE & Statnett")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "Hydro & Storage" })).toBeTruthy();
    expect(screen.getByText("75.8%")).toBeTruthy();
    expect(screen.getByText("66,200 GWh")).toBeTruthy();
    expect(screen.getByText(/NO1 · Østlandet/)).toBeTruthy();
    expect(screen.getByText("1.4 mm/h")).toBeTruthy();
    expect(screen.queryByText(/mock/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /NO1 · Østlandet/i }));
    expect(screen.getByRole("region", { name: "Hydrology widget details" })).toBeTruthy();
    expect(screen.getByText("NO1 · Østlandet Basin Storage Balance")).toBeTruthy();

    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Norway" } });
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByText("Norway · 7D")).toBeTruthy();
  });
});
