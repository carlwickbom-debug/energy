import type { NormalizedPoint } from "../providers/types";

export interface DataPointRepository {
  insertMany(points: NormalizedPoint[]): Promise<void>;
  findByCategory(category: string, country?: string, limit?: number): Promise<NormalizedPoint[]>;
  getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }>;
}
