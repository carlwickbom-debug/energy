import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalyticalDashboard } from "./analytical-dashboard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AnalyticalDashboard", () => {
  it("renders a complete dashboard with mock status and filter controls", () => {
    render(<AnalyticalDashboard title="Generation & Production" eyebrow="GENERATION" />);
    expect(screen.getByRole("heading", { level: 1, name: /generation & production/i })).toBeTruthy();
    expect(screen.getByText(/Mock dataset/)).toBeTruthy();
  });

  it("supports time-range changes", () => {
    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="TRANSMISSION" />);
    expect(screen.getByText("Cross-border flow")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByRole("button", { name: "7D" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("toggles between hourly, daily, and monthly chart views with custom date range", () => {
    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="TRANSMISSION" />);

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

  it("supports severity filtering and drill-down inspection on incidents", () => {
    render(<AnalyticalDashboard title="Energy Incidents & System Disruptions" eyebrow="INCIDENTS" />);
    fireEvent.click(screen.getByRole("button", { name: "S2" }));
    expect(screen.getByText(/SE3 Hydro/)).toBeTruthy();
    expect(screen.queryByText(/DK1–DE Link/)).toBeNull();

    fireEvent.click(screen.getByText(/SE3 Hydro/));
    expect(screen.getByRole("region", { name: "Drill-down detail" })).toBeTruthy();
  });

  it("renders live ENTSO-E flows on Grid when endpoint returns live data", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "ENTSO-E Transparency Platform",
          data: [{ timestamp: "2026-12-02T10:00:00.000Z", value: 2150 }],
        }),
        { status: 200 },
      ),
    );

    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="TRANSMISSION" />);
    await waitFor(() => expect(screen.getByText("Live ENTSO-E")).toBeTruthy());
    expect(screen.getByText("2,150 MW")).toBeTruthy();
  });
});

