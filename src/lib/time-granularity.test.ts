import { describe, expect, it } from "vitest";
import {
  aggregateGroupedSeries,
  aggregateNumericSeries,
  anchorWindowToSeries,
  buildSvgCurvePath,
  formatBucketLabel,
  getBucketKey,
  pickAxisTicks,
  resolveTimeWindow,
} from "./time-granularity";

describe("time-granularity utilities", () => {
  const fixedNow = new Date("2026-12-09T18:30:00.000Z");

  it("resolves 1H, 24H, 7D, 30D, and auto-expands Monthly & Daily windows cleanly", () => {
    const w1h = resolveTimeWindow({ range: "1H", granularity: "hourly", now: fixedNow });
    expect(w1h.bucketResolution).toBe("15m");
    expect(Math.round((w1h.endMs - w1h.startMs) / 3600_000)).toBe(2);

    const w24h = resolveTimeWindow({ range: "24H", granularity: "hourly", now: fixedNow });
    expect(w24h.bucketResolution).toBe("hourly");
    expect(Math.round((w24h.endMs - w24h.startMs) / 86_400_000)).toBe(1);

    const w7d = resolveTimeWindow({ range: "7D", granularity: "daily", now: fixedNow });
    expect(w7d.bucketResolution).toBe("daily");
    expect(Math.round((w7d.endMs - w7d.startMs) / 86_400_000)).toBe(7);

    // Switching from 24H to Daily widens to 7D so multi-day daily points render
    const autoDaily = resolveTimeWindow({ range: "24H", granularity: "daily", now: fixedNow });
    expect(autoDaily.bucketResolution).toBe("daily");
    expect(autoDaily.spanDays).toBeGreaterThanOrEqual(7);

    // Switching from 7D to Monthly widens to 180D so 6 monthly buckets render
    const autoMonthly = resolveTimeWindow({ range: "7D", granularity: "monthly", now: fixedNow });
    expect(autoMonthly.bucketResolution).toBe("monthly");
    expect(autoMonthly.spanDays).toBeGreaterThanOrEqual(170);

    // Custom date range honors explicit dates without overriding span
    const custom = resolveTimeWindow({
      range: "Custom",
      granularity: "monthly",
      startDate: "2026-10-01",
      endDate: "2026-12-01",
      now: fixedNow,
    });
    expect(custom.startDate).toBe("2026-10-01");
    expect(custom.endDate).toBe("2026-12-01");
    expect(custom.bucketResolution).toBe("monthly");
  });

  it("anchors preset windows to delayed series while preserving strict Custom bounds", () => {
    const win24h = resolveTimeWindow({ range: "24H", granularity: "hourly", now: fixedNow });
    const laggedBounds = anchorWindowToSeries(win24h, [
      "2026-12-07T16:00:00Z",
      "2026-12-07T18:00:00Z",
    ]);
    expect(laggedBounds.endMs).toBe(Date.parse("2026-12-07T18:00:00Z"));
    expect(laggedBounds.endMs - laggedBounds.startMs).toBe(86_400_000);

    const customWin = resolveTimeWindow({
      range: "Custom",
      granularity: "daily",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      now: fixedNow,
    });
    const customBounds = anchorWindowToSeries(customWin, ["2026-11-20T10:00:00Z"]);
    expect(customBounds.startMs).toBe(customWin.startMs);
    expect(customBounds.endMs).toBe(customWin.endMs);
  });

  it("buckets timestamps into 15m, hourly, daily, and monthly keys accurately", () => {
    expect(getBucketKey("2026-12-09T14:37:00.000Z", "15m")).toBe("2026-12-09T14:30");
    expect(getBucketKey("2026-12-09T14:37:00.000Z", "hourly")).toBe("2026-12-09T14");
    expect(getBucketKey("2026-12-09T14:37:00.000Z", "daily")).toBe("2026-12-09");
    expect(getBucketKey("2026-12-09T14:37:00.000Z", "monthly")).toBe("2026-12");

    expect(formatBucketLabel("2026-12-09T14:30", "15m", 0.1)).toBe("2026-12-09 14:30:00");
    expect(formatBucketLabel("2026-12-09T14", "hourly", 1)).toBe("2026-12-09 14:00");
    expect(formatBucketLabel("2026-12-09T14", "hourly", 7)).toBe("2026-12-09 14:00");
    expect(formatBucketLabel("2026-12-09", "daily", 7)).toBe("2026-12-09");
    expect(formatBucketLabel("2026-12", "monthly", 180)).toBe("2026-12");
  });

  it("aggregates numeric series cleanly across hourly, daily, and monthly buckets", () => {
    const sample = [
      { timestamp: "2026-11-10T10:00:00Z", value: 100 },
      { timestamp: "2026-11-10T10:30:00Z", value: 200 },
      { timestamp: "2026-11-11T10:00:00Z", value: 300 },
      { timestamp: "2026-12-01T10:00:00Z", value: 400 },
    ];

    const hourly = aggregateNumericSeries(sample, "hourly", { spanDays: 22 });
    expect(hourly).toHaveLength(3);
    expect(hourly[0].value).toBe(150);
    expect(hourly[0].label).toBe("2026-11-10 10:00");

    const daily = aggregateNumericSeries(sample, "daily", { spanDays: 22 });
    expect(daily).toHaveLength(3);
    expect(daily[0].value).toBe(150);
    expect(daily[1].value).toBe(300);

    const monthly = aggregateNumericSeries(sample, "monthly", { spanDays: 60 });
    expect(monthly).toHaveLength(2);
    expect(monthly[0].label).toBe("2026-11");
    expect(monthly[0].value).toBe(200);
    expect(monthly[1].label).toBe("2026-12");
    expect(monthly[1].value).toBe(400);
  });

  it("aggregates grouped generation mix points without distorting fuel totals", () => {
    const sample = [
      { timestamp: "2026-12-08T00:00:00Z", group: "Hydro", value: 6000 },
      { timestamp: "2026-12-08T00:00:00Z", group: "Wind", value: 2000 },
      { timestamp: "2026-12-08T01:00:00Z", group: "Hydro", value: 8000 },
      { timestamp: "2026-12-08T01:00:00Z", group: "Wind", value: 4000 },
      { timestamp: "2026-12-09T00:00:00Z", group: "Hydro", value: 5000 },
    ];

    const daily = aggregateGroupedSeries(sample, "daily", { spanDays: 2 });
    expect(daily).toHaveLength(2);
    expect(daily[0].groups.Hydro).toBe(7000);
    expect(daily[0].groups.Wind).toBe(3000);
    expect(daily[0].total).toBe(10000);
    expect(daily[1].groups.Hydro).toBe(5000);
  });

  it("picks spaced axis ticks and builds SVG paths", () => {
    expect(pickAxisTicks(["a", "b", "c", "d", "e", "f", "g"], 4)).toEqual(["a", "c", "e", "g"]);
    expect(buildSvgCurvePath([100])).toMatch(/^M0 \d+ L800 \d+$/);
    expect(buildSvgCurvePath([10, 20, 30])).toMatch(/^M0 190 L400 \d+ L800 32$/);
  });
});
