import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EnergyOverview } from "./energy-overview";

afterEach(cleanup);

describe("EnergyOverview", () => {
  it("renders regional situational awareness and cross-filter controls", () => {
    render(<EnergyOverview />);
    expect(screen.getByRole("heading", { name: /energy overview/i })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Global filters" })).toBeTruthy();
    expect(screen.getByText(/Generation & consumption/)).toBeTruthy();
  });

  it("filters the dashboard by country", () => {
    render(<EnergyOverview />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sweden" })[0]);
    expect(screen.getAllByText("Sweden view").length).toBeGreaterThan(0);
  });

  it("excludes Faroe Islands from mainland-only Denmark geometry", async () => {
    const { isMainlandDenmarkPolygon } = await import("../lib/geography");
    expect(isMainlandDenmarkPolygon([[8.5, 56.5], [12.5, 55.5]])).toBe(true);
    expect(isMainlandDenmarkPolygon([[-6.7, 62.0], [-7.2, 62.2]])).toBe(false);
  });

  it("renders recognizable country shapes and transmission links", () => {
    render(<EnergyOverview />);
    expect(screen.getByRole("img", { name: /nordic and baltic transmission map/i })).toBeTruthy();
    expect(screen.getByText("NO1–SE1")).toBeTruthy();
    expect(screen.getByText("SE2–FI")).toBeTruthy();
    expect(screen.getByText("NO5")).toBeTruthy();
    expect(screen.getByText("SE4")).toBeTruthy();
    expect(screen.getByText("DK2")).toBeTruthy();
  });

  it("filters active incidents via search and links View all to incidents dashboard", () => {
    render(<EnergyOverview />);
    const viewAll = screen.getByRole("link", { name: /view all/i });
    expect(viewAll.getAttribute("href")).toBe("/dashboards/incidents");

    const search = screen.getByRole("textbox", { name: /search assets and events/i });
    fireEvent.change(search, { target: { value: "DK1" } });
    expect(screen.getByText("Interconnector capacity reduced")).toBeTruthy();
    expect(screen.queryByText("Hydro unit maintenance")).toBeNull();
  });
});
