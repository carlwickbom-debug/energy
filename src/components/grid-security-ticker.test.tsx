// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GridSecurityTicker } from "./grid-security-ticker";

const sampleDigest = {
  status: "ok",
  dataStatus: "live",
  alertLevel: "critical",
  urgentCount: 2,
  totalActiveCount: 2,
  frequencyHz: 49.941,
  frequencyMeasuredAt: "2026-12-08T11:30:00.000Z",
  updatedAt: "2026-12-08T11:30:05.000Z",
  notices: [
    {
      id: "umm-no2-gb",
      urgency: "critical",
      severity: "S3",
      code: "S3 · CRITICAL",
      category: "Transmission Notice",
      area: "NO2",
      country: "Norway",
      headline: "NO2 · North Sea Link · Capacity restriction (700 MW unavail.)",
      summary: "Planned cable maintenance reducing transfer capability on NO2-GB.",
      impactMw: 700,
      tso: "Statnett",
      startedAt: "12-08 06:00 UTC",
      expectedResolution: "12-08 20:00 UTC",
      age: "3h",
      href: "/dashboards/incidents",
      corridorId: "NO2-GB",
    },
    {
      id: "umm-se3-fi",
      urgency: "urgent",
      severity: "S2",
      code: "S2 · URGENT",
      category: "Transmission Notice",
      area: "SE3",
      country: "Sweden",
      headline: "SE3 · Fenno-Skan · Derating (400 MW unavail.)",
      summary: "Converter station inspection limiting SE3-FI transfer.",
      impactMw: 400,
      tso: "Svenska kraftnät",
      startedAt: "12-08 07:00 UTC",
      expectedResolution: "12-08 17:00 UTC",
      age: "2h",
      href: "/dashboards/incidents",
    },
  ],
};

describe("GridSecurityTicker", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders live urgent security notices, supports pause/stepping, inspector drawer, and dismiss", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(sampleDigest), { status: 200 }),
    );

    render(<GridSecurityTicker />);

    await waitFor(() => {
      expect(screen.getByText("CRITICAL")).toBeTruthy();
      expect(screen.getByText("49.941 Hz")).toBeTruthy();
      expect(
        screen.getAllByText(/NO2 · North Sea Link · Capacity restriction/i).length,
      ).toBeGreaterThan(0);
    });

    // Pause and step to second notice
    fireEvent.click(screen.getByRole("button", { name: /pause notice ticker/i }));
    expect(screen.getByRole("button", { name: /resume notice ticker/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /next grid security notice/i }));
    expect(screen.getByText("2/2")).toBeTruthy();
    expect(screen.getByText(/SE3 · Fenno-Skan · Derating/i)).toBeTruthy();

    // Open notice detail drawer
    fireEvent.click(screen.getByRole("button", { name: /SE3 · Fenno-Skan/i }));
    expect(screen.getByRole("region", { name: /Notice details for SE3/i })).toBeTruthy();
    expect(screen.getByText(/Converter station inspection limiting SE3-FI transfer/i)).toBeTruthy();

    // Dismiss hides banner cleanly
    fireEvent.click(screen.getByRole("button", { name: /dismiss grid security ticker/i }));
    expect(screen.queryByRole("region", { name: /Live grid security notices/i })).toBeNull();
  });

  it("shows honest unavailable state with retry when feed fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "unavailable" }), { status: 503 }),
    );

    render(<GridSecurityTicker />);

    await waitFor(() => {
      expect(screen.getByText("FEED DOWN")).toBeTruthy();
      expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
    });
  });
});
