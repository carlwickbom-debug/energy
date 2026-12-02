import { describe, expect, it } from "vitest";
import { MemoryDataPointRepository } from "./memory-repository";

describe("MemoryDataPointRepository", () => {
  it("stores normalized points and filters by category and country", async () => {
    const repository = new MemoryDataPointRepository();
    await repository.insertMany([
      { timestamp: "2026-12-02T00:00:00Z", country: "Sweden", category: "price", subcategory: "spot", value: 99.06, unit: "EUR/MWh", status: "live", source: "test", retrievedAt: "2026-12-02T00:01:00Z", quality: "high" },
    ]);
    expect(await repository.findByCategory("price", "Sweden", 10)).toHaveLength(1);
    expect(await repository.findByCategory("weather")).toHaveLength(0);
  });

  it("reports provider health based on stored points", async () => {
    const repository = new MemoryDataPointRepository();
    expect(await repository.getDataHealth()).toEqual({ provider: "none", status: "unavailable", lastUpdate: null });
  });
});
