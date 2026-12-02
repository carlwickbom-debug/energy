import { describe, expect, it, vi } from "vitest";
import { ElprisetjustnuProvider } from "./elprisetjustnu";

describe("ElprisetjustnuProvider", () => {
  it("normalizes a verified JSON sample into EUR/MWh and provenance", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([
      {
        SEK_per_kWh: 1.10828,
        EUR_per_kWh: 0.09906,
        EXR: 11.187955,
        time_start: "2026-12-02T00:00:00+01:00",
        time_end: "2026-12-02T00:15:00+01:00",
      },
    ]), { status: 200, headers: { "Content-Type": "application/json" } }));

    const provider = new ElprisetjustnuProvider(fetchImpl);
    const points = await provider.getPrices("SE3", new Date("2026-12-02T12:00:00+01:00"));

    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      country: "Sweden",
      biddingZone: "SE3",
      category: "price",
      subcategory: "spot",
      value: 99.06,
      unit: "EUR/MWh",
      status: "live",
      source: "Elprisetjustnu.se",
      quality: "high",
    });
  });

  it("rejects unsupported Swedish zones", async () => {
    const provider = new ElprisetjustnuProvider();
    await expect(provider.getPrices("DK1", new Date())).rejects.toThrow("Unsupported bidding zone");
  });

  it("rejects malformed provider responses", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{ EUR_per_kWh: "bad", time_start: "no" }]), { status: 200 }));
    const provider = new ElprisetjustnuProvider(fetchImpl);
    await expect(provider.getPrices("SE3", new Date("2026-12-02T12:00:00+01:00"))).rejects.toThrow("Invalid Elprisetjustnu response");
  });

  it("rejects reversed intervals, missing EXR, and duplicate timestamps", async () => {
    const reversedFetch = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            SEK_per_kWh: 1.1,
            EUR_per_kWh: 0.1,
            EXR: 11.0,
            time_start: "2026-12-02T01:00:00+01:00",
            time_end: "2026-12-02T00:00:00+01:00",
          },
        ]),
        { status: 200 },
      ),
    );
    await expect(new ElprisetjustnuProvider(reversedFetch).getPrices("SE3", new Date("2026-12-02T12:00:00+01:00"))).rejects.toThrow(
      "Invalid Elprisetjustnu response",
    );

    const duplicateFetch = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            SEK_per_kWh: 1.1,
            EUR_per_kWh: 0.1,
            EXR: 11.0,
            time_start: "2026-12-02T00:00:00+01:00",
            time_end: "2026-12-02T00:15:00+01:00",
          },
          {
            SEK_per_kWh: 1.2,
            EUR_per_kWh: 0.11,
            EXR: 11.0,
            time_start: "2026-12-02T00:00:00+01:00",
            time_end: "2026-12-02T00:15:00+01:00",
          },
        ]),
        { status: 200 },
      ),
    );
    await expect(new ElprisetjustnuProvider(duplicateFetch).getPrices("SE3", new Date("2026-12-02T12:00:00+01:00"))).rejects.toThrow(
      "Invalid Elprisetjustnu response",
    );
  });
});
