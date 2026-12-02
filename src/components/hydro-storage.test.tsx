import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HydroStorage } from "./hydro-storage";

afterEach(cleanup);

describe("HydroStorage", () => {
  it("renders hydro and storage KPIs", () => {
    render(<HydroStorage />);
    expect(screen.getByRole("heading", { name: "Hydro & Storage" })).toBeTruthy();
    expect(screen.getByText("Reservoir fill")).toBeTruthy();
    expect(screen.getByText("Stored energy")).toBeTruthy();
  });

  it("supports country and range filters", () => {
    render(<HydroStorage />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Norway" } });
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByText("Norway · 7D")).toBeTruthy();
  });
});
