import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { dashboardCache, normalizedPoints } from "@/db/schema";
import type { NormalizedPoint } from "../providers/types";
import type {
  CachedDashboardRecord,
  DataPointRepository,
  UpsertCachedDashboardInput,
} from "./types";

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
        validUntil: point.validUntil ? new Date(point.validUntil) : null,
        quality: point.quality,
        biddingZoneKey: point.biddingZone ?? "",
      }));

      const CHUNK_SIZE = 400;
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        await db
          .insert(normalizedPoints)
          .values(chunk)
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
              validUntil: sql`excluded.valid_until`,
              quality: sql`excluded.quality`,
            },
          });
      }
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
        validUntil: row.validUntil?.toISOString(),
        quality: row.quality as NormalizedPoint["quality"],
      }));
    } catch (error) {
      console.error("Database read failed:", error);
      throw new Error("Database query failed. Please try again later.", { cause: error });
    }
  }

  async getCachedEntry<T = unknown>(
    cacheKey: string,
    nowMs = Date.now(),
  ): Promise<CachedDashboardRecord<T> | null> {
    try {
      const rows = await db
        .select({
          cacheKey: dashboardCache.cacheKey,
          route: dashboardCache.route,
          source: dashboardCache.source,
          payloadJson: dashboardCache.payloadJson,
          fetchedAt: dashboardCache.fetchedAt,
          validFrom: dashboardCache.validFrom,
          validUntil: dashboardCache.validUntil,
        })
        .from(dashboardCache)
        .where(
          and(
            eq(dashboardCache.cacheKey, cacheKey),
            gt(dashboardCache.validUntil, new Date(nowMs)),
          ),
        )
        .limit(1);

      if (rows.length === 0) return null;
      const row = rows[0];
      return {
        cacheKey: row.cacheKey,
        route: row.route,
        source: row.source,
        payload: JSON.parse(row.payloadJson) as T,
        fetchedAt: row.fetchedAt.toISOString(),
        validFrom: row.validFrom.toISOString(),
        validUntil: row.validUntil.toISOString(),
      };
    } catch (error) {
      console.error("Database cache lookup failed:", error);
      return null;
    }
  }

  async upsertCachedEntry<T = unknown>(entry: UpsertCachedDashboardInput<T>): Promise<void> {
    try {
      const payloadJson = JSON.stringify(entry.payload);
      await db
        .insert(dashboardCache)
        .values({
          cacheKey: entry.cacheKey,
          route: entry.route,
          source: entry.source,
          payloadJson,
          fetchedAt: new Date(entry.fetchedAt),
          validFrom: new Date(entry.validFrom),
          validUntil: new Date(entry.validUntil),
        })
        .onConflictDoUpdate({
          target: dashboardCache.cacheKey,
          set: {
            route: entry.route,
            source: entry.source,
            payloadJson,
            fetchedAt: new Date(entry.fetchedAt),
            validFrom: new Date(entry.validFrom),
            validUntil: new Date(entry.validUntil),
          },
        });
    } catch (error) {
      console.error("Database cache write failed:", error);
      throw new Error("Database cache write failed.", { cause: error });
    }
  }

  async getDataHealth(): Promise<{ provider: string; status: string; lastUpdate: string | null }> {
    try {
      const [pointRows, cacheRows] = await Promise.all([
        db
          .select({
            source: normalizedPoints.source,
            status: normalizedPoints.status,
            retrievedAt: normalizedPoints.retrievedAt,
          })
          .from(normalizedPoints)
          .orderBy(desc(normalizedPoints.retrievedAt))
          .limit(1),
        db
          .select({
            source: dashboardCache.source,
            fetchedAt: dashboardCache.fetchedAt,
          })
          .from(dashboardCache)
          .orderBy(desc(dashboardCache.fetchedAt))
          .limit(1)
          .catch(() => []),
      ]);

      const latestPoint = pointRows[0];
      const latestCache = cacheRows[0];

      if (!latestPoint && !latestCache) {
        return { provider: "none", status: "unavailable", lastUpdate: null };
      }
      if (latestCache && (!latestPoint || latestCache.fetchedAt.getTime() >= latestPoint.retrievedAt.getTime())) {
        return {
          provider: latestCache.source,
          status: "live",
          lastUpdate: latestCache.fetchedAt.toISOString(),
        };
      }
      return {
        provider: latestPoint.source,
        status: latestPoint.status,
        lastUpdate: latestPoint.retrievedAt.toISOString(),
      };
    } catch (error) {
      console.error("Database health query failed:", error);
      throw new Error("Database query failed. Please try again later.", { cause: error });
    }
  }
}
