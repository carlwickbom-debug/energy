import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HydroStorage } from "./hydro-storage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HydroStorage", () => {
  it("renders hydro and storage KPIs", () => {
    render(<HydroStorage />);
    expect(screen.getByRole("heading", { name: "Hydro & Storage" })).toBeTruthy();
    expect(screen.getByText("Reservoir fill")).toBeTruthy();
    expect(screen.getByText("Stored energy")).toBeTruthy();
    expect(screen.getByText("NO1–NO5 Fjords")).toBeTruthy();
  });

  it("supports country and range filters and live inflow weather", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            status: "ok",
            dataStatus: "live",
            data: [{ subcategory: "precipitation", value: 1.4 }],
          }),
          { status: 200 },
        ),
      ),
    );

    render(<HydroStorage />);
    fireEvent.change(screen.getByRole("combobox", { name: "Country" }), { target: { value: "Norway" } });
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getByText("Norway · 7D")).toBeTruthy();
    expect(screen.getByText("NO1–NO5 Fjords")).toBeTruthy();
    expect(screen.queryByText("SE1–SE2 Northern Basins")).toBeNull();
    await waitFor(() => expect(screen.getByText("1.4 mm/h")).toBeTruthy());
  });
});

