import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerationProduction } from "./generation-production";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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

    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("img", { name: /generation monthly trend/i })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-09-01" } });
    expect(screen.getByText("Sweden · Custom")).toBeTruthy();
  });

  it("renders live ENTSO-E generation when endpoint returns live status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "ok",
          dataStatus: "live",
          source: "ENTSO-E Transparency Platform",
          data: [
            { timestamp: "2026-12-02T10:00:00.000Z", subcategory: "Hydro", value: 6000, status: "live", source: "ENTSO-E Transparency Platform" },
            { timestamp: "2026-12-02T10:00:00.000Z", subcategory: "Nuclear", value: 4000, status: "live", source: "ENTSO-E Transparency Platform" },
          ],
        }),
        { status: 200 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText("Live ENTSO-E")).toBeTruthy());
    expect(screen.getAllByText("10,000 MW").length).toBeGreaterThan(0);
    expect(screen.getAllByText("60%").length).toBeGreaterThan(0);
  });

  it("fails closed to Mock dataset banner when ENTSO-E returns 503", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "unavailable",
          dataStatus: "unavailable",
          reason: "ENTSO-E authentication failed (401)",
          data: [],
        }),
        { status: 503 },
      ),
    );

    render(<GenerationProduction />);
    await waitFor(() => expect(screen.getByText(/ENTSO-E authentication failed \(401\)/)).toBeTruthy());
    expect(screen.getByText("Mock dataset")).toBeTruthy();
  });
});

