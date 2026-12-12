export type ChartGranularity = "hourly" | "daily" | "monthly";
export type TimeRangeKey = "1H" | "24H" | "7D" | "30D" | "Custom";
export type BucketResolution = "15m" | "hourly" | "daily" | "monthly";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export function normalizeGranularity(raw?: string | null): ChartGranularity {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "daily") return "daily";
  if (lower === "monthly") return "monthly";
  return "hourly";
}

export function normalizeTimeRange(raw?: string | null): TimeRangeKey {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "1H" || trimmed === "24H" || trimmed === "7D" || trimmed === "30D" || trimmed === "Custom") {
    return trimmed;
  }
  return "24H";
}

export function isValidIsoDate(iso?: string | null): iso is string {
  return typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(`${iso}T00:00:00.000Z`));
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00.000Z`);
  const e = Date.parse(`${endIso}T00:00:00.000Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return 1;
  return Math.max(0, Math.round((e - s) / DAY_MS));
}

export function getDefaultDateRange(now = new Date()): { startDate: string; endDate: string } {
  const endDate = now.toISOString().slice(0, 10);
  return {
    startDate: shiftIsoDate(endDate, -1),
    endDate,
  };
}

export interface ResolvedTimeWindow {
  range: TimeRangeKey;
  granularity: ChartGranularity;
  bucketResolution: BucketResolution;
  startMs: number;
  endMs: number;
  startUnix: number;
  endUnix: number;
  startDate: string;
  endDate: string;
  spanDays: number;
}

export function resolveTimeWindow(params: {
  range?: string | null;
  granularity?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  now?: Date;
}): ResolvedTimeWindow {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const range = normalizeTimeRange(params.range);
  const granularity = normalizeGranularity(params.granularity);

  let endMs = nowMs;
  let startMs = nowMs - DAY_MS;

  if (range === "Custom" && isValidIsoDate(params.startDate) && isValidIsoDate(params.endDate)) {
    const parsedStart = Date.parse(`${params.startDate}T00:00:00.000Z`);
    const parsedEnd = Date.parse(`${params.endDate}T23:59:59.999Z`);
    if (parsedStart <= parsedEnd) {
      startMs = parsedStart;
      endMs = parsedEnd > nowMs && parsedStart < nowMs ? nowMs : parsedEnd;
    }
  } else if (range === "1H") {
    startMs = endMs - 2 * HOUR_MS;
  } else if (range === "24H") {
    startMs = endMs - DAY_MS;
  } else if (range === "7D") {
    startMs = endMs - 7 * DAY_MS;
  } else if (range === "30D") {
    startMs = endMs - 30 * DAY_MS;
  }

  // Ensure meaningful multi-bucket depth when user picks Daily or Monthly without an explicit Custom window
  if (range !== "Custom") {
    if (granularity === "monthly" && endMs - startMs < 60 * DAY_MS) {
      startMs = endMs - 180 * DAY_MS;
    } else if (granularity === "daily" && endMs - startMs < 3 * DAY_MS) {
      startMs = endMs - 7 * DAY_MS;
    }
  }

  const bucketResolution: BucketResolution =
    range === "1H" && granularity === "hourly" ? "15m" : granularity;

  const spanDays = Math.max(1 / 24, (endMs - startMs) / DAY_MS);

  return {
    range,
    granularity,
    bucketResolution,
    startMs,
    endMs,
    startUnix: Math.floor(startMs / 1000),
    endUnix: Math.ceil(endMs / 1000),
    startDate: new Date(startMs).toISOString().slice(0, 10),
    endDate: new Date(endMs).toISOString().slice(0, 10),
    spanDays,
  };
}

export function anchorWindowToSeries(
  win: ResolvedTimeWindow,
  timestamps: readonly string[],
): { startMs: number; endMs: number } {
  if (win.range === "Custom" || timestamps.length === 0) {
    return { startMs: win.startMs, endMs: win.endMs };
  }
  let maxTs = -Infinity;
  for (const ts of timestamps) {
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > maxTs) {
      maxTs = ms;
    }
  }
  if (!Number.isFinite(maxTs)) {
    return { startMs: win.startMs, endMs: win.endMs };
  }
  if (maxTs >= win.startMs) {
    return { startMs: win.startMs, endMs: Math.max(win.endMs, maxTs) };
  }
  const duration = Math.max(HOUR_MS, win.endMs - win.startMs);
  return { startMs: maxTs - duration, endMs: maxTs };
}

export function getBucketKey(isoTimestamp: string, resolution: BucketResolution): string | null {
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  if (resolution === "monthly") {
    return `${yyyy}-${mm}`;
  }
  const dd = String(d.getUTCDate()).padStart(2, "0");
  if (resolution === "daily") {
    return `${yyyy}-${mm}-${dd}`;
  }
  const hh = String(d.getUTCHours()).padStart(2, "0");
  if (resolution === "hourly") {
    return `${yyyy}-${mm}-${dd}T${hh}`;
  }
  const quarterMin = String(Math.floor(d.getUTCMinutes() / 15) * 15).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${quarterMin}`;
}

export function formatBucketLabel(
  bucketKey: string,
  resolution: BucketResolution,
  spanDays = 1,
): string {
  if (resolution === "monthly") {
    const parsed = new Date(`${bucketKey}-01T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) return bucketKey;
    return parsed.toLocaleDateString("en-US", {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    });
  }
  if (resolution === "daily") {
    return bucketKey.slice(5, 10);
  }
  if (resolution === "hourly") {
    const hourPart = `${bucketKey.slice(11, 13)}:00`;
    return spanDays > 2 ? `${bucketKey.slice(5, 10)} ${hourPart}` : hourPart;
  }
  return bucketKey.slice(11, 16);
}

export interface BucketedPoint {
  key: string;
  label: string;
  timestamp: string;
  value: number;
  min: number;
  max: number;
  count: number;
}

export function aggregateNumericSeries(
  points: ReadonlyArray<{ timestamp: string; value: number }>,
  resolution: BucketResolution,
  opts?: {
    mode?: "mean" | "sum" | "last" | "max";
    spanDays?: number;
    startMs?: number;
    endMs?: number;
  },
): BucketedPoint[] {
  const mode = opts?.mode ?? "mean";
  const spanDays = opts?.spanDays ?? 1;
  const buckets = new Map<
    string,
    { sum: number; count: number; min: number; max: number; last: number; firstTs: string }
  >();

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.value) && !Number.isNaN(Date.parse(p.timestamp)))
    .filter((p) => {
      const t = Date.parse(p.timestamp);
      if (opts?.startMs !== undefined && t < opts.startMs) return false;
      if (opts?.endMs !== undefined && t > opts.endMs) return false;
      return true;
    })
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  for (const pt of sorted) {
    const key = getBucketKey(pt.timestamp, resolution);
    if (!key) continue;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        sum: pt.value,
        count: 1,
        min: pt.value,
        max: pt.value,
        last: pt.value,
        firstTs: pt.timestamp,
      });
    } else {
      existing.sum += pt.value;
      existing.count += 1;
      existing.min = Math.min(existing.min, pt.value);
      existing.max = Math.max(existing.max, pt.value);
      existing.last = pt.value;
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, b]) => {
      const rawValue =
        mode === "sum"
          ? b.sum
          : mode === "last"
            ? b.last
            : mode === "max"
              ? b.max
              : b.sum / b.count;
      return {
        key,
        label: formatBucketLabel(key, resolution, spanDays),
        timestamp: b.firstTs,
        value: Number(rawValue.toFixed(2)),
        min: Number(b.min.toFixed(2)),
        max: Number(b.max.toFixed(2)),
        count: b.count,
      };
    });
}

export interface GroupedBucketPoint {
  key: string;
  label: string;
  timestamp: string;
  total: number;
  groups: Record<string, number>;
}

export function aggregateGroupedSeries(
  points: ReadonlyArray<{ timestamp: string; group: string; value: number }>,
  resolution: BucketResolution,
  opts?: { spanDays?: number; startMs?: number; endMs?: number },
): GroupedBucketPoint[] {
  const spanDays = opts?.spanDays ?? 1;

  // First collapse points sharing the exact same (timestamp, group) so simultaneous readings aren't duplicated,
  // then average each group's readings within each time bucket.
  const bucketGroups = new Map<string, { firstTs: string; groups: Map<string, { sum: number; count: number }> }>();

  const perTimestamp = new Map<string, { timestamp: string; groups: Map<string, number> }>();
  for (const pt of points) {
    if (!Number.isFinite(pt.value) || pt.value < 0) continue;
    const ms = Date.parse(pt.timestamp);
    if (Number.isNaN(ms)) continue;
    if (opts?.startMs !== undefined && ms < opts.startMs) continue;
    if (opts?.endMs !== undefined && ms > opts.endMs) continue;
    const key = getBucketKey(pt.timestamp, resolution);
    if (!key) continue;
    let tsEntry = perTimestamp.get(pt.timestamp);
    if (!tsEntry) {
      tsEntry = { timestamp: pt.timestamp, groups: new Map<string, number>() };
      perTimestamp.set(pt.timestamp, tsEntry);
    }
    tsEntry.groups.set(pt.group, (tsEntry.groups.get(pt.group) ?? 0) + pt.value);
  }

  const orderedTs = Array.from(perTimestamp.values()).sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  );

  for (const row of orderedTs) {
    const key = getBucketKey(row.timestamp, resolution);
    if (!key) continue;
    let bucket = bucketGroups.get(key);
    if (!bucket) {
      bucket = { firstTs: row.timestamp, groups: new Map() };
      bucketGroups.set(key, bucket);
    }
    for (const [group, val] of row.groups.entries()) {
      const stat = bucket.groups.get(group);
      if (!stat) {
        bucket.groups.set(group, { sum: val, count: 1 });
      } else {
        stat.sum += val;
        stat.count += 1;
      }
    }
  }

  return Array.from(bucketGroups.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, bucket]) => {
      const groups: Record<string, number> = {};
      let total = 0;
      for (const [group, stat] of bucket.groups.entries()) {
        const avg = Math.round(stat.sum / stat.count);
        groups[group] = avg;
        total += avg;
      }
      return {
        key,
        label: formatBucketLabel(key, resolution, spanDays),
        timestamp: bucket.firstTs,
        total,
        groups,
      };
    });
}

export function pickAxisTicks(labels: readonly string[], maxTicks = 5): string[] {
  if (labels.length === 0) return [];
  if (labels.length <= maxTicks) return [...labels];
  const indices = new Set<number>();
  for (let i = 0; i < maxTicks; i += 1) {
    indices.add(Math.round((i / (maxTicks - 1)) * (labels.length - 1)));
  }
  return Array.from(indices)
    .sort((a, b) => a - b)
    .map((idx) => labels[idx]);
}

export function buildSvgCurvePath(
  values: readonly number[],
  opts?: { width?: number; height?: number; padY?: number; min?: number; max?: number },
): string {
  if (values.length === 0) return "";
  const width = opts?.width ?? 800;
  const bottomY = opts?.height ?? 190;
  const padY = opts?.padY ?? 32;
  if (values.length === 1) {
    const midY = Math.round(bottomY - (bottomY - padY) / 2);
    return `M0 ${midY} L${width} ${midY}`;
  }
  const minVal = opts?.min ?? Math.min(...values);
  const maxVal = opts?.max ?? Math.max(...values);
  const span = Math.max(1e-6, maxVal - minVal);
  const drawHeight = Math.max(10, bottomY - padY);
  return values
    .map((val, idx) => {
      const x = Math.round((idx / (values.length - 1)) * width);
      const y = Math.round(bottomY - ((val - minVal) / span) * drawHeight);
      return `${idx === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");
}
