import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { normalizedPoints } from "@/db/schema";
import type { NormalizedPoint } from "../providers/types";
import type { DataPointRepository } from "./types";

export class DrizzleDataPointRepository implements DataPointRepository {
  async insertMany(points: NormalizedPoint[]): Promise<void> {
    if (points.length === 0) return;
    try {
      const rows = points.map((point) => ({
        timestamp: new Date(point.timestamp),
        timeEnd: point.timeEnd ? new Date(point.timeEnd) : null,
        country: point.country,
        biddingZone: point.biddingZone ?? null,
        category: point.category,
        subcategory: point.subcategory,
        value: point.value,
        unit: point.unit,
        status: point.status,
        source: point.source,
        sourceUrl: point.sourceUrl ?? null,
        retrievedAt: new Date(point.retrievedAt),
        quality: point.quality,
        biddingZoneKey: point.biddingZone ?? "",
      }));

      await db
        .insert(normalizedPoints)
        .values(rows)
        .onConflictDoUpdate({
          target: [
            normalizedPoints.timestamp,
            normalizedPoints.category,
            normalizedPoints.subcategory,
            normalizedPoints.source,
            normalizedPoints.country,
            normalizedPoints.biddingZoneKey,
          ],
          set: {
            value: sql`excluded.value`,
            timeEnd: sql`excluded.time_end`,
            status: sql`excluded.status`,
            sourceUrl: sql`excluded.source_url`,
            retrievedAt: sql`excluded.retrieved_at`,
            quality: sql`excluded.quality`,
          },
        });
    } catch (error) {
      console.error("Database write failed:", error);
      throw new Error("Database query failed. Please try again later.", { cause: error });
    }
  }

  async findByCategory(category: string, country?: string, limit = 100): Promise<NormalizedPoint[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 1000);
    try {
      const condition = country
        ? and(eq(normalizedPoints.category, category), eq(normalizedPoints.country, country))
        : eq(normalizedPoints.category, category);

      const rows = await db
        .select()
        .from(normalizedPoints)
        .where(condition)
        .orderBy(desc(normalizedPoints.timestamp))
        .limit(safeLimit);

      return rows.map((row) => ({
        timestamp: row.timestamp.toISOString(),
        timeEnd: row.timeEnd?.toISOString(),
        country: row.country,
        biddingZone: row.biddingZone ?? undefined,
        category: row.category as NormalizedPoint["category"],
        subcategory: row.subcategory,
        value: Number(row.value),
        unit: row.unit as NormalizedPoint["unit"],
        status: row.status as NormalizedPoint["status"],
        source: row.source,
        sourceUrl: row.sourceUrl ?? undefined,
        retrievedAt: row.retrievedAt.toISOString(),
        quality: row.quality as NormalizedPoint["quality"],
      }));
    } catch (error) {
      console.error("Database read failed:", error);
      throw new Error("Database query failed. Please try again later.", { cause: error });
    }
  }

  async getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }> {
    try {
      const rows = await db
        .select({
          source: normalizedPoints.source,
          status: normalizedPoints.status,
          retrievedAt: normalizedPoints.retrievedAt,
        })
        .from(normalizedPoints)
        .orderBy(desc(normalizedPoints.retrievedAt))
        .limit(1);

      if (rows.length === 0) {
        return { provider: "none", status: "unavailable", lastUpdate: null };
      }
      const row = rows[0];
      return {
        provider: row.source,
        status: row.status,
        lastUpdate: row.retrievedAt.toISOString(),
      };
    } catch (error) {
      console.error("Database health query failed:", error);
      throw new Error("Database query failed. Please try again later.", { cause: error });
    }
  }
}
