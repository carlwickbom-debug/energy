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

  it("renders recognizable country shapes and transmission links", () => {
    render(<EnergyOverview />);
    expect(screen.getByRole("img", { name: /nordic and baltic transmission map/i })).toBeTruthy();
    expect(screen.getByText("SE–NO 1,420 MW")).toBeTruthy();
    expect(screen.getByText("SE–FI 1,180 MW")).toBeTruthy();
  });
});
