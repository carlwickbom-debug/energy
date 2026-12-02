import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AnalyticalDashboard } from "./analytical-dashboard";

afterEach(cleanup);

describe("AnalyticalDashboard", () => {
  it("renders a complete dashboard with mock status and filter controls", () => {
    render(<AnalyticalDashboard title="Generation & Production" eyebrow="GENERATION" />);
    expect(screen.getByRole("heading", { level: 1, name: /generation & production/i })).toBeTruthy();
    expect(screen.getByText(/Mock dataset/)).toBeTruthy();
  });

  it("supports time-range changes", () => {
    render(<AnalyticalDashboard title="Grid & Interconnectors" eyebrow="GRID" />);
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByRole("button", { name: "7D" }).getAttribute("aria-pressed")).toBe("true");
  });
});
