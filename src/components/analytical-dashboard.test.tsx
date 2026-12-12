import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalyticalDashboard } from "./analytical-dashboard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AnalyticalDashboard", () => {
  it("renders live telemetry banner without any mock status text", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Statnett, Energy-Charts & Nord Pool UMM",
          kpis: [
            ["Cross-border flow", "2,150 MW"],
            ["Mean corridor load", "68%"],
            ["UMM grid notices", "2 active"],
            ["System frequency", "50.014 Hz"],
          ],
          trendLabel: "Measured cross-border physical flow",
          breakdownTitle: "Border exchanges",
          unitLabel: "MW",
          primaryPath: "M0 150 L800 90",
          ticks: ["00:00", "12:00", "Now"],
          breakdown: [
            { label: "SE ↔ Finland", pct: 74, area: "Sweden", detail: "1,620 MW live exchange" },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="TRANSMISSION" />);
    await waitFor(() => expect(screen.getByText("Live telemetry")).toBeTruthy());
    expect(screen.getByText("2,150 MW")).toBeTruthy();
    expect(screen.getByText("50.014 Hz")).toBeTruthy();
    expect(screen.queryByText(/mock/i)).toBeNull();
  });

  it("supports time-range and chart granularity toggles", () => {
    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="TRANSMISSION" />);
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByRole("button", { name: "7D" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Daily" }));
    expect(screen.getByRole("button", { name: "Daily" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("img", { name: /grid & interconnectors daily trend/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("button", { name: "Monthly" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("img", { name: /grid & interconnectors monthly trend/i })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2026-12-01" } });
    expect(screen.getAllByText(/2026-10-01 to 2026-12-01/).length).toBeGreaterThan(0);
  });

  it("supports severity filtering and drill-down inspection on live incidents", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "Nord Pool REMIT UMM",
          kpis: [
            ["Active notices", "2 UMM"],
            ["Affected capacity", "960 MW"],
            ["Highest severity", "S2 · Moderate"],
            ["Published by", "Svenska kraftnät"],
          ],
          trendLabel: "Capacity impacted across active REMIT notices",
          breakdownTitle: "Active REMIT UMM notices",
          unitLabel: "MW",
          primaryPath: "M0 100 L800 100",
          ticks: ["SE3", "DK1"],
          breakdown: [
            { label: "Forsmark Block 2 · Outage", pct: 60, severity: "S2", area: "Sweden", detail: "540 MW planned inspection" },
            { label: "DK1–DE · Derating", pct: 40, severity: "S1", area: "Denmark", detail: "420 MW thermal constraint" },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<AnalyticalDashboard title="Energy Incidents & System Disruptions" eyebrow="INCIDENTS" />);
    await waitFor(() => expect(screen.getByText(/Forsmark Block 2/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "S2" }));
    expect(screen.getByText(/Forsmark Block 2/)).toBeTruthy();
    expect(screen.queryByText(/DK1–DE · Derating/)).toBeNull();

    fireEvent.click(screen.getByText(/Forsmark Block 2/));
    expect(screen.getByRole("region", { name: "Drill-down detail" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Affected capacity/i }));
    expect(screen.getByRole("region", { name: "KPI insight details" })).toBeTruthy();
  });
});
