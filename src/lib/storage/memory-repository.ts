import type { NormalizedPoint } from "../providers/types";
import type { DataPointRepository } from "./types";

export class MemoryDataPointRepository implements DataPointRepository {
  private points: NormalizedPoint[] = [];

  async insertMany(points: NormalizedPoint[]): Promise<void> {
    for (const point of points) {
      const normalized: NormalizedPoint = {
        ...point,
        timestamp: new Date(point.timestamp).toISOString(),
        timeEnd: point.timeEnd ? new Date(point.timeEnd).toISOString() : undefined,
        retrievedAt: new Date(point.retrievedAt).toISOString(),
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

  async getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }> {
    if (this.points.length === 0) return { provider: "none", status: "unavailable", lastUpdate: null };
    const latest = [...this.points].sort((left, right) => Date.parse(right.retrievedAt) - Date.parse(left.retrievedAt))[0];
    return { provider: latest.source, status: latest.status, lastUpdate: latest.retrievedAt };
  }
}
