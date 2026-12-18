import { formatIsoDateTime } from "@/lib/timestamp-format";
import { dataPointRepository, dataPointRepositoryBackend } from "./repository";
import type { DataPointRepository } from "./types";

export interface DashboardCacheMetadata {
  hit: boolean;
  storage: string;
  cacheKey: string;
  fetchedAt: string;
  validFrom: string;
  validUntil: string;
}

const inflightFetches = new Map<string, Promise<unknown>>();

export function clearInflightDashboardCache(): void {
  inflightFetches.clear();
}

export function withPointValidity<T extends { retrievedAt: string; validUntil?: string }>(
  points: T[],
  ttlMs: number,
  nowMs = Date.now(),
): T[] {
  const fallbackRetrievedAt = new Date(nowMs).toISOString();
  const validUntilIso = new Date(nowMs + ttlMs).toISOString();
  return points.map((pt) => ({
    ...pt,
    retrievedAt: pt.retrievedAt || fallbackRetrievedAt,
    validUntil: pt.validUntil ?? validUntilIso,
  }));
}

export async function resolveWithDatabaseCache<T extends object>(opts: {
  cacheKey: string;
  route: string;
  ttlMs: number;
  forceRefresh?: boolean;
  nowMs?: () => number;
  repository?: DataPointRepository;
  storageLabel?: string;
  getSource?: (payload: T) => string;
  computeValidRange?: (
    payload: T,
    fetchedAtMs: number,
    ttlMs: number,
  ) => { validFromMs: number; validUntilMs: number };
  fetcher: () => Promise<T>;
}): Promise<{
  payload: T & {
    fetchedAt: string;
    validFrom: string;
    validUntil: string;
    cache: DashboardCacheMetadata;
  };
  cacheHit: boolean;
}> {
  const repo = opts.repository ?? dataPointRepository;
  const storage = opts.storageLabel ?? dataPointRepositoryBackend;
  const clock = opts.nowMs ?? (() => Date.now());
  const now = clock();

  if (!opts.forceRefresh) {
    const hit = await repo.getCachedEntry<T>(opts.cacheKey, now).catch(() => null);
    if (hit && Date.parse(hit.validUntil) > now) {
      const fetchedAt = formatIsoDateTime(hit.fetchedAt, { includeSeconds: true, utcSuffix: true });
      const validFrom = formatIsoDateTime(hit.validFrom, { includeSeconds: true, utcSuffix: true });
      const validUntil = formatIsoDateTime(hit.validUntil, { includeSeconds: true, utcSuffix: true });
      return {
        cacheHit: true,
        payload: {
          ...hit.payload,
          fetchedAt,
          validFrom,
          validUntil,
          cache: {
            hit: true,
            storage,
            cacheKey: opts.cacheKey,
            fetchedAt,
            validFrom,
            validUntil,
          },
        },
      };
    }
  }

  const runFetch = async () => {
    const rawPayload = await opts.fetcher();
    const fetchedAtMs = clock();
    const range = opts.computeValidRange
      ? opts.computeValidRange(rawPayload, fetchedAtMs, opts.ttlMs)
      : { validFromMs: fetchedAtMs, validUntilMs: fetchedAtMs + opts.ttlMs };

    const fetchedAtIso = new Date(fetchedAtMs).toISOString();
    const validFromIso = new Date(range.validFromMs).toISOString();
    const validUntilIso = new Date(range.validUntilMs).toISOString();
    const rawSource = (rawPayload as { source?: unknown }).source;
    const source =
      opts.getSource?.(rawPayload) ??
      (typeof rawSource === "string" && rawSource.trim().length > 0
        ? rawSource
        : "Nordic Live Telemetry");

    await repo
      .upsertCachedEntry({
        cacheKey: opts.cacheKey,
        route: opts.route,
        source,
        payload: rawPayload,
        fetchedAt: fetchedAtIso,
        validFrom: validFromIso,
        validUntil: validUntilIso,
      })
      .catch(() => undefined);

    const fetchedAt = formatIsoDateTime(fetchedAtIso, { includeSeconds: true, utcSuffix: true });
    const validFrom = formatIsoDateTime(validFromIso, { includeSeconds: true, utcSuffix: true });
    const validUntil = formatIsoDateTime(validUntilIso, { includeSeconds: true, utcSuffix: true });

    return {
      ...rawPayload,
      fetchedAt,
      validFrom,
      validUntil,
      cache: {
        hit: false,
        storage,
        cacheKey: opts.cacheKey,
        fetchedAt,
        validFrom,
        validUntil,
      },
    };
  };

  if (opts.forceRefresh) {
    const payload = await runFetch();
    return { payload, cacheHit: false };
  }

  const inflightKey = `${storage}:${opts.cacheKey}`;
  const existing = inflightFetches.get(inflightKey) as
    | Promise<
        T & {
          fetchedAt: string;
          validFrom: string;
          validUntil: string;
          cache: DashboardCacheMetadata;
        }
      >
    | undefined;

  if (existing) {
    const payload = await existing;
    return { payload, cacheHit: false };
  }

  const promise = runFetch().finally(() => {
    inflightFetches.delete(inflightKey);
  });
  inflightFetches.set(inflightKey, promise);

  const payload = await promise;
  return { payload, cacheHit: false };
}
