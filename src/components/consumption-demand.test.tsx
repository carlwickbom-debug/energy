import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsumptionDemand } from "./consumption-demand";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ConsumptionDemand", () => {
  it("renders demand KPIs without any mock labels", () => {
    render(<ConsumptionDemand />);
    expect(screen.getByRole("heading", { name: "Consumption & Demand" })).toBeTruthy();
    expect(screen.getByText("Average demand")).toBeTruthy();
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("filters by country and range", () => {
    render(<ConsumptionDemand />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Sweden" } });
    fireEvent.click(screen.getByRole("button", { name: "30D" }));
    expect(screen.getByText("Sweden · 30D")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("img", { name: /consumption monthly load curve/i })).toBeTruthy();
  });

  it("renders live consumption when endpoint returns live status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett Driftsdata & Energy-Charts",
          data: [
            { timestamp: "2026-12-07T10:00:00.000Z", value: 14000 },
            { timestamp: "2026-12-07T11:00:00.000Z", value: 16000 },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<ConsumptionDemand />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    expect(screen.getByText("15,000 MW")).toBeTruthy();
    expect(screen.getAllByText("16,000 MW").length).toBeGreaterThan(0);
    expect(screen.getByText("14,000 MW")).toBeTruthy();
  });

  it("shows Source unavailable banner when load endpoint returns 503", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "Upstream Nordic telemetry temporarily unavailable",
          data: [],
        }),
        { status: 503 },
      ),
    );

    render(<ConsumptionDemand />);
    await waitFor(() => expect(screen.getByText("Source unavailable")).toBeTruthy());
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("reveals peak/trough and load factor details when a KPI card is clicked", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett",
          data: [
            { timestamp: "2026-12-07T03:00:00.000Z", value: 12000 },
            { timestamp: "2026-12-07T18:00:00.000Z", value: 18000 },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<ConsumptionDemand />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Peak demand/i }));
    const drawer = screen.getByRole("region", { name: "Demand widget details" });
    expect(drawer).toBeTruthy();
    expect(drawer.textContent).toContain("6,000 MW");
  });
});
