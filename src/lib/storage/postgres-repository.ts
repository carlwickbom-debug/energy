import { Pool } from "pg";
import type { NormalizedPoint } from "../providers/types";
import type { DataPointRepository } from "./types";

export class PostgresTimescaleRepository implements DataPointRepository {
  private readonly pool: Pool;

  constructor(private readonly connectionString: string) {
    if (!/^postgres(ql)?:\/\//i.test(connectionString)) throw new Error("Invalid PostgreSQL connection URL");
    let pool: Pool;
    try {
      pool = new Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 8_000,
        ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1") ? false : { rejectUnauthorized: true },
      });
    } catch {
      console.warn("[AI Studio] DB not connected — mock active");
      pool = {
        query: async () => ({ rows: [] }),
        connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }),
      } as unknown as Pool;
    }
    this.pool = pool;
  }

  async insertMany(points: NormalizedPoint[]): Promise<void> {
    if (points.length === 0) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const point of points) {
        await client.query(
          `INSERT INTO normalized_points
           (timestamp, time_end, country, bidding_zone, category, subcategory, value, unit, status, source, source_url, retrieved_at, quality, bidding_zone_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (timestamp, category, subcategory, source, country, bidding_zone_key)
           DO UPDATE SET value = EXCLUDED.value, time_end = EXCLUDED.time_end, status = EXCLUDED.status,
             source_url = EXCLUDED.source_url, retrieved_at = EXCLUDED.retrieved_at, quality = EXCLUDED.quality`,
          [point.timestamp, point.timeEnd ?? null, point.country, point.biddingZone ?? null, point.category, point.subcategory,
            point.value, point.unit, point.status, point.source, point.sourceUrl ?? null, point.retrievedAt, point.quality, point.biddingZone ?? ""],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findByCategory(category: string, country?: string, limit = 100): Promise<NormalizedPoint[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 1000);
    const result = country
      ? await this.pool.query(`SELECT timestamp,time_end,country,bidding_zone,category,subcategory,value,unit,status,source,source_url,retrieved_at,quality
                              FROM normalized_points WHERE category=$1 AND country=$2 ORDER BY timestamp DESC LIMIT $3`, [category, country, safeLimit])
      : await this.pool.query(`SELECT timestamp,time_end,country,bidding_zone,category,subcategory,value,unit,status,source,source_url,retrieved_at,quality
                              FROM normalized_points WHERE category=$1 ORDER BY timestamp DESC LIMIT $2`, [category, safeLimit]);

    return result.rows.map((row) => ({
      timestamp: row.timestamp.toISOString(), timeEnd: row.time_end?.toISOString(), country: row.country,
      biddingZone: row.bidding_zone ?? undefined, category: row.category, subcategory: row.subcategory,
      value: Number(row.value), unit: row.unit, status: row.status, source: row.source,
      sourceUrl: row.source_url ?? undefined, retrievedAt: row.retrieved_at.toISOString(), quality: row.quality,
    }));
  }

  async getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }> {
    const result = await this.pool.query(`SELECT source,status,retrieved_at FROM normalized_points ORDER BY retrieved_at DESC LIMIT 1`);
    if (result.rows.length === 0) return { provider: "none", status: "unavailable", lastUpdate: null };
    const row = result.rows[0];
    return { provider: row.source, status: row.status, lastUpdate: row.retrieved_at.toISOString() };
  }
}
