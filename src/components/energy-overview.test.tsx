import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

  it("excludes Faroe Islands, Svalbard/Jan Mayen, and Northern Ireland from mainland/GB polygons", async () => {
    const { isMainlandDenmarkPolygon, isMainlandNorwayPolygon, isGreatBritainPolygon } = await import("../lib/geography");
    expect(isMainlandDenmarkPolygon([[8.5, 56.5], [12.5, 55.5]])).toBe(true);
    expect(isMainlandDenmarkPolygon([[-6.7, 62.0], [-7.2, 62.2]])).toBe(false);

    expect(isMainlandNorwayPolygon([[5.3, 60.4], [10.7, 59.9], [18.9, 69.6]])).toBe(true);
    expect(isMainlandNorwayPolygon([[15.5, 78.2], [20.1, 79.0]])).toBe(false); // Svalbard
    expect(isMainlandNorwayPolygon([[-8.5, 71.0], [-8.1, 70.9]])).toBe(false); // Jan Mayen

    expect(isGreatBritainPolygon([[-5.5, 50.1], [1.7, 52.5], [-3.2, 57.5]])).toBe(true);
    expect(isGreatBritainPolygon([[-8.1, 54.5], [-5.6, 55.1]])).toBe(false); // Northern Ireland
  });

  it("renders recognizable country shapes, northern DE/PL, GB, and accurately placed energy zones", () => {
    const { container } = render(<EnergyOverview />);
    expect(screen.getByRole("img", { name: /nordic and baltic transmission map/i })).toBeTruthy();

    // All 10 regional countries rendered
    for (const cls of ["norway", "sweden", "finland", "denmark", "estonia", "latvia", "lithuania", "united-kingdom", "germany", "poland"]) {
      expect(container.querySelector(`.reference-countries .${cls}`)).toBeTruthy();
    }

    // All key Swedish internal, Swedish-Norwegian, Norwegian, Baltic, Nordic & continental flows & energy zones rendered
    for (const label of [
      "SE1–SE2",
      "SE2–SE3",
      "SE3–SE4",
      "NO4–SE1",
      "NO3–SE2",
      "NO1–SE3",
      "NO4–NO3",
      "NO5–NO1",
      "NO1–NO2",
      "SE1–FI",
      "SE2–FI",
      "NO2–GB",
      "NO2–DK1",
      "SE4–DK2",
      "DK1–DK2",
      "DK1–DE",
      "SE4–PL",
      "SE4–LT",
      "LT–PL",
      "FI–EE",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    for (const zone of ["NO5", "NO4", "NO3", "NO2", "NO1", "SE1", "SE2", "SE3", "SE4", "FI", "DK1", "DK2", "EE", "LV", "LT", "GB", "DE", "PL"]) {
      expect(screen.getByText(zone)).toBeTruthy();
    }

    // Geographic ordering check: NO4 is north of NO3, NO3 north of NO1, NO1 north of NO2; GB is west of DE, DE west of PL; DK2 is east of DK1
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

  it("shows energy flow on arrows and opens full interconnector usage, capacity %, and history when an arrow is clicked", () => {
    render(<EnergyOverview />);

    // Flow values on arrows respect the active unit (MW -> GW)
    expect(screen.getByText("1 400 MW")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^MW/ }));
    expect(screen.getByText("1.40 GW")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^GW/ }));
    expect(screen.getByText("1 400 MW")).toBeTruthy();

    // Click the DK1–DE interconnector arrow
    const dk1DeArrow = screen.getByRole("button", { name: /DK1 to DE interconnector/i });
    fireEvent.click(dk1DeArrow);

    const inspector = screen.getByRole("region", { name: /interconnector details/i });
    expect(inspector).toBeTruthy();
    expect(screen.getAllByText(/DK1 → DE/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Capacity utilization/i)).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: /capacity utilization/i })).toBeTruthy();
    expect(screen.getByRole("img", { name: /DK1–DE flow history/i })).toBeTruthy();
    expect(screen.getByText(/Peak flow/i)).toBeTruthy();

    // Switch history horizon inside inspector
    fireEvent.click(screen.getByRole("button", { name: "7D history" }));
    expect(screen.getByRole("button", { name: "7D history" }).getAttribute("aria-pressed")).toBe("true");

    // Close inspector
    fireEvent.click(screen.getByRole("button", { name: /close interconnector details/i }));
    expect(screen.queryByRole("region", { name: /interconnector details/i })).toBeNull();
  });

  it("filters active incidents via search, opens incident details on click, and links View all to incidents dashboard", () => {
    render(<EnergyOverview />);
    const viewAll = screen.getByRole("link", { name: /view all/i });
    expect(viewAll.getAttribute("href")).toBe("/dashboards/incidents");

    // Click an incident item to inspect detailed information
    const hydroBtn = screen.getByRole("button", { name: /hydro unit maintenance/i });
    fireEvent.click(hydroBtn);
    const incidentDetail = screen.getByRole("region", { name: /incident details/i });
    expect(incidentDetail).toBeTruthy();
    expect(within(incidentDetail).getByText(/Göta Älv & Klarälven hydro group/i)).toBeTruthy();
    expect(within(incidentDetail).getByText(/Svenska kraftnät/i)).toBeTruthy();

    // Jump from incident directly to linked corridor on the map
    fireEvent.click(screen.getByRole("button", { name: /inspect SE2–SE3 on map/i }));
    expect(screen.getByRole("region", { name: /interconnector details for SE2–SE3/i })).toBeTruthy();

    const search = screen.getByRole("textbox", { name: /search assets and events/i });
    fireEvent.change(search, { target: { value: "DK1" } });
    expect(screen.getByText("Interconnector capacity reduced")).toBeTruthy();
    expect(screen.queryByText("Hydro unit maintenance")).toBeNull();
  });
});
