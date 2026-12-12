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
});
