import { afterEach, describe, expect, it, vi } from "vitest";
import { dataPointRepository } from "@/lib/storage/repository";
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/energy/history", () => {
  it("validates category and country parameters", async () => {
    const resInvalidCat = await GET(new Request("http://localhost/api/energy/history?category=bad"));
    expect(resInvalidCat.status).toBe(400);

    const resInvalidCountry = await GET(new Request("http://localhost/api/energy/history?category=price&country=Atlantis"));
    expect(resInvalidCountry.status).toBe(400);
  });

  it("returns stored historical points from repository with clamped limit", async () => {
    const spy = vi.spyOn(dataPointRepository, "findByCategory").mockResolvedValueOnce([
      {
        timestamp: "2026-12-02T10:00:00.000Z",
        country: "Sweden",
        biddingZone: "SE3",
        category: "price",
        subcategory: "spot",
        value: 52.4,
        unit: "EUR/MWh",
        status: "live",
        source: "Elprisetjustnu.se",
        retrievedAt: "2026-12-02T10:05:00.000Z",
        quality: "high",
      },
    ]);

    const res = await GET(new Request("http://localhost/api/energy/history?category=price&country=Sweden&limit=500"));
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith("price", "Sweden", 200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.count).toBe(1);
    expect(body.data[0].biddingZone).toBe("SE3");
  });
});
