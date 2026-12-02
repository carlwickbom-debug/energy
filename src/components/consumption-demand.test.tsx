import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConsumptionDemand } from "./consumption-demand";

afterEach(cleanup);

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
  });
});
