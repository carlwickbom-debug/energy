import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsumptionDemand } from "./consumption-demand";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ConsumptionDemand", () => {
  it("renders demand KPIs", () => {
    render(<ConsumptionDemand />);
    expect(screen.getByRole("heading", { name: "Consumption & Demand" })).toBeTruthy();
    expect(screen.getByText("Average demand")).toBeTruthy();
  });

  it("filters by country and range", () => {
    render(<ConsumptionDemand />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Sweden" } });
    fireEvent.click(screen.getByRole("button", { name: "30D" }));
    expect(screen.getByText("Sweden · 30D")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("img", { name: /consumption monthly load curve/i })).toBeTruthy();
  });

  it("renders live ENTSO-E demand when endpoint returns live status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "ENTSO-E Transparency Platform",
          data: [
            { timestamp: "2026-12-02T10:00:00.000Z", value: 14000 },
            { timestamp: "2026-12-02T11:00:00.000Z", value: 16000 },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<ConsumptionDemand />);
    await waitFor(() => expect(screen.getByText("Live ENTSO-E")).toBeTruthy());
    expect(screen.getByText("15,000 MW")).toBeTruthy();
    expect(screen.getByText("16,000 MW")).toBeTruthy();
    expect(screen.getByText("14,000 MW")).toBeTruthy();
  });

  it("fails closed to Mock dataset banner when ENTSO-E returns 503", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "ENTSO-E authentication failed (401)",
          data: [],
        }),
        { status: 503 },
      ),
    );

    render(<ConsumptionDemand />);
    await waitFor(() => expect(screen.getByText(/ENTSO-E authentication failed \(401\)/)).toBeTruthy());
    expect(screen.getByText("Mock dataset")).toBeTruthy();
  });
});

