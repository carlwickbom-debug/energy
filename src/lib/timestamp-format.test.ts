import { describe, expect, it } from "vitest";
import {
  formatIsoDate,
  formatIsoDateTime,
  formatIsoMonth,
  formatIsoTime,
} from "./timestamp-format";

describe("timestamp-format", () => {
  it("formats UTC ISO timestamps as YYYY-MM-DD HH:mm:ss", () => {
    expect(formatIsoDateTime("2026-12-16T14:05:09.000Z")).toBe("2026-12-16 14:05:09");
    expect(
      formatIsoDateTime("2026-12-16T14:05:09.000Z", { utcSuffix: true }),
    ).toBe("2026-12-16 14:05:09 UTC");
    expect(
      formatIsoDateTime("2026-12-16T14:05:00Z", { includeSeconds: false }),
    ).toBe("2026-12-16 14:05");
  });

  it("preserves local bidding-zone wall time when requested", () => {
    expect(
      formatIsoDateTime("2026-12-16T23:15:00+01:00", { preserveOffsetWallTime: true }),
    ).toBe("2026-12-16 23:15:00");
    expect(
      formatIsoTime("2026-12-16T23:15:00+01:00", {
        includeSeconds: false,
        preserveOffsetWallTime: true,
      }),
    ).toBe("23:15");
  });

  it("formats dates, times, months, and handles invalid inputs safely", () => {
    expect(formatIsoDate("2026-12-09T18:30:00Z")).toBe("2026-12-09");
    expect(formatIsoTime("2026-12-09T18:30:45Z")).toBe("18:30:45");
    expect(formatIsoMonth("2026-12-09")).toBe("2026-12");
    expect(formatIsoDateTime(null, { fallback: "Scheduled" })).toBe("Scheduled");
    expect(formatIsoDateTime("not-a-date", { fallback: "Unavailable" })).toBe("Unavailable");
  });
});
