import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GenerationProduction } from "./generation-production";

afterEach(cleanup);

describe("GenerationProduction", () => {
  it("renders generation KPIs and source mix", () => {
    render(<GenerationProduction />);
    expect(screen.getByRole("heading", { name: "Generation & Production" })).toBeTruthy();
    expect(screen.getByText("Installed capacity")).toBeTruthy();
    expect(screen.getByText("Capacity factor")).toBeTruthy();
  });

  it("filters by country and time range", () => {
    render(<GenerationProduction />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Sweden" } });
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByText("Sweden · 7D")).toBeTruthy();
  });
});
