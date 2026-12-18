import { describe, expect, it, vi } from "vitest";
import { MemoryDataPointRepository } from "./memory-repository";
import { resolveWithDatabaseCache, withPointValidity } from "./dashboard-cache";

describe("database-first dashboard cache", () => {
  it("checks the database first, stores fetchedAt + validUntil timestamps, and refreshes after expiry", async () => {
    const repo = new MemoryDataPointRepository();
    let now = Date.parse("2026-12-16T10:00:00.000Z");
    const fetcher = vi.fn(async () => ({
      status: "ok",
      source: "Elprisetjustnu.se",
      value: 42 + fetcher.mock.calls.length,
    }));

    // 1. Cold request misses DB, fetches live, and stores fetchedAt + validUntil
    const first = await resolveWithDatabaseCache({
      cacheKey: "markets:prices:SE3:24h",
      route: "/api/markets/prices",
      ttlMs: 300_000,
      nowMs: () => now,
      repository: repo,
      storageLabel: "postgres",
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(first.cacheHit).toBe(false);
    expect(first.payload.cache.hit).toBe(false);
    expect(first.payload.fetchedAt).toBe("2026-12-16 10:00:00 UTC");
    expect(first.payload.validFrom).toBe("2026-12-16 10:00:00 UTC");
    expect(first.payload.validUntil).toBe("2026-12-16 10:05:00 UTC");

    // 2. Subsequent request within validity window hits DB and skips upstream fetch
    now += 120_000;
    const second = await resolveWithDatabaseCache({
      cacheKey: "markets:prices:SE3:24h",
      route: "/api/markets/prices",
      ttlMs: 300_000,
      nowMs: () => now,
      repository: repo,
      storageLabel: "postgres",
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(second.cacheHit).toBe(true);
    expect(second.payload.cache.hit).toBe(true);
    expect(second.payload.value).toBe(first.payload.value);
    expect(second.payload.fetchedAt).toBe("2026-12-16 10:00:00 UTC");
    expect(second.payload.validUntil).toBe("2026-12-16 10:05:00 UTC");

    // 3. Request after validUntil expires goes out to fetch fresh data and updates timestamps
    now += 240_000; // +6 minutes total (> 5 min TTL)
    const third = await resolveWithDatabaseCache({
      cacheKey: "markets:prices:SE3:24h",
      route: "/api/markets/prices",
      ttlMs: 300_000,
      nowMs: () => now,
      repository: repo,
      storageLabel: "postgres",
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(third.cacheHit).toBe(false);
    expect(third.payload.fetchedAt).toBe("2026-12-16 10:06:00 UTC");
    expect(third.payload.validUntil).toBe("2026-12-16 10:11:00 UTC");
  });

  it("stamps validUntil on normalized points alongside retrievedAt", () => {
    const now = Date.parse("2026-12-16T12:00:00.000Z");
    const input: Array<{
      timestamp: string;
      country: string;
      category: string;
      subcategory: string;
      value: number;
      unit: "MW";
      status: "live";
      source: string;
      retrievedAt: string;
      validUntil?: string;
      quality: "high";
    }> = [
      {
        timestamp: "2026-12-16T11:00:00.000Z",
        country: "Sweden",
        category: "generation",
        subcategory: "hydro",
        value: 9500,
        unit: "MW",
        status: "live",
        source: "Statnett",
        retrievedAt: "2026-12-16T12:00:00.000Z",
        quality: "high",
      },
    ];
    const stamped = withPointValidity(input, 300_000, now);
    expect(stamped[0].retrievedAt).toBe("2026-12-16T12:00:00.000Z");
    expect(stamped[0].validUntil).toBe("2026-12-16T12:05:00.000Z");
  });
});
