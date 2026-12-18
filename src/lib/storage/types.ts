import type { NormalizedPoint } from "../providers/types";

export interface CachedDashboardRecord<T = unknown> {
  cacheKey: string;
  route: string;
  source: string;
  payload: T;
  fetchedAt: string;
  validFrom: string;
  validUntil: string;
}

export interface UpsertCachedDashboardInput<T = unknown> {
  cacheKey: string;
  route: string;
  source: string;
  payload: T;
  fetchedAt: string;
  validFrom: string;
  validUntil: string;
}

export interface DataPointRepository {
  insertMany(points: NormalizedPoint[]): Promise<void>;
  findByCategory(category: string, country?: string, limit?: number): Promise<NormalizedPoint[]>;
  getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }>;
  getCachedEntry<T = unknown>(cacheKey: string, nowMs?: number): Promise<CachedDashboardRecord<T> | null>;
  upsertCachedEntry<T = unknown>(entry: UpsertCachedDashboardInput<T>): Promise<void>;
  clearCachedEntries?(): Promise<void>;
}
