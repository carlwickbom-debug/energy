import type { NormalizedPoint } from "../providers/types";
import type {
  CachedDashboardRecord,
  DataPointRepository,
  UpsertCachedDashboardInput,
} from "./types";

export class MemoryDataPointRepository implements DataPointRepository {
  private points: NormalizedPoint[] = [];
  private cacheEntries = new Map<string, CachedDashboardRecord<unknown>>();

  async insertMany(points: NormalizedPoint[]): Promise<void> {
    for (const point of points) {
      const normalized: NormalizedPoint = {
        ...point,
        timestamp: new Date(point.timestamp).toISOString(),
        timeEnd: point.timeEnd ? new Date(point.timeEnd).toISOString() : undefined,
        retrievedAt: new Date(point.retrievedAt).toISOString(),
        validUntil: point.validUntil ? new Date(point.validUntil).toISOString() : undefined,
      };
      const key = `${normalized.timestamp}|${normalized.category}|${normalized.subcategory}|${normalized.source}|${normalized.country}|${normalized.biddingZone ?? ''}`;
      const existing = this.points.findIndex((candidate) =>
        `${candidate.timestamp}|${candidate.category}|${candidate.subcategory}|${candidate.source}|${candidate.country}|${candidate.biddingZone ?? ''}` === key,
      );
      if (existing >= 0) this.points[existing] = normalized;
      else this.points.push(normalized);
    }
  }

  async findByCategory(category: string, country?: string, limit = 100): Promise<NormalizedPoint[]> {
    return this.points
      .filter((point) => point.category === category && (!country || point.country === country))
      .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
      .slice(0, limit);
  }

  async getCachedEntry<T = unknown>(
    cacheKey: string,
    nowMs = Date.now(),
  ): Promise<CachedDashboardRecord<T> | null> {
    const entry = this.cacheEntries.get(cacheKey);
    if (!entry) return null;
    if (Date.parse(entry.validUntil) <= nowMs) {
      return null;
    }
    return entry as CachedDashboardRecord<T>;
  }

  async upsertCachedEntry<T = unknown>(entry: UpsertCachedDashboardInput<T>): Promise<void> {
    this.cacheEntries.set(entry.cacheKey, {
      cacheKey: entry.cacheKey,
      route: entry.route,
      source: entry.source,
      payload: entry.payload,
      fetchedAt: new Date(entry.fetchedAt).toISOString(),
      validFrom: new Date(entry.validFrom).toISOString(),
      validUntil: new Date(entry.validUntil).toISOString(),
    });
  }

  async clearCachedEntries(): Promise<void> {
    this.cacheEntries.clear();
  }

  async getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }> {
    const latestPoint =
      this.points.length > 0
        ? [...this.points].sort((left, right) => Date.parse(right.retrievedAt) - Date.parse(left.retrievedAt))[0]
        : null;
    const latestCache =
      this.cacheEntries.size > 0
        ? Array.from(this.cacheEntries.values()).sort(
            (a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt),
          )[0]
        : null;

    if (!latestPoint && !latestCache) {
      return { provider: "none", status: "unavailable", lastUpdate: null };
    }
    if (latestCache && (!latestPoint || Date.parse(latestCache.fetchedAt) >= Date.parse(latestPoint.retrievedAt))) {
      return { provider: latestCache.source, status: "live", lastUpdate: latestCache.fetchedAt };
    }
    return { provider: latestPoint!.source, status: latestPoint!.status, lastUpdate: latestPoint!.retrievedAt };
  }
}
