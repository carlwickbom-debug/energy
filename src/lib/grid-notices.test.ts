import { describe, expect, it } from "vitest";
import {
  buildGridSecurityDigest,
  buildSystemTelemetryIncidents,
  getNoticeSignature,
  mergeAndSortIncidents,
} from "./grid-notices";
import type { SystemIncident } from "./incidents";

function makeIncident(overrides: Partial<SystemIncident>): SystemIncident {
  return {
    id: "umm-1",
    severity: "S1",
    level: "low",
    category: "Generation Availability",
    title: "Unit A · Planned maintenance",
    detail: "SE3 · 120 MW unavailable",
    area: "SE3",
    country: "Sweden",
    impactMw: 120,
    affectedAsset: "Unit A",
    status: "Active · Unavailable",
    tso: "Vattenfall",
    startedAt: "12-08 06:00 UTC",
    expectedResolution: "12-10 18:00 UTC",
    age: "2h",
    summary: "Planned unit maintenance.",
    ...overrides,
  };
}

describe("buildGridSecurityDigest", () => {
  it("prioritizes critical frequency excursions and S3/S2 notices over S1 advisories", () => {
    const digest = buildGridSecurityDigest({
      incidents: [
        makeIncident({ id: "s1", severity: "S1", impactMw: 120 }),
        makeIncident({
          id: "s3-gen",
          severity: "S3",
          level: "high",
          impactMw: 1100,
          area: "FI",
          country: "Finland",
          title: "OL3 · Unplanned outage",
        }),
        makeIncident({
          id: "s2-tx",
          severity: "S2",
          level: "moderate",
          category: "Transmission Notice",
          impactMw: 450,
          area: "NO2",
          country: "Norway",
          title: "North Sea Link · Capacity restriction",
          corridorId: "NO2-GB",
        }),
      ],
      frequency: {
        currentHz: 49.892,
        minHz: 49.885,
        maxHz: 49.94,
        measuredAt: "2026-12-08T11:30:00.000Z",
      },
      nowIso: "2026-12-08T11:30:05.000Z",
    });

    expect(digest.alertLevel).toBe("critical");
    expect(digest.urgentCount).toBe(3);
    expect(digest.totalActiveCount).toBe(4);
    expect(digest.notices.map((n) => n.id)).toEqual([
      "statnett-frequency-excursion",
      "s3-gen",
      "s2-tx",
    ]);
    expect(digest.notices[0].code).toBe("FREQ · CRITICAL");
    expect(digest.notices[0].headline).toContain("49.892 Hz");
    expect(digest.notices[2].corridorId).toBe("NO2-GB");
  });

  it("does not raise frequency notice when within nominal ±50 mHz band", () => {
    const digest = buildGridSecurityDigest({
      incidents: [makeIncident({ id: "s2", severity: "S2", impactMw: 320 })],
      frequency: {
        currentHz: 50.024,
        minHz: 49.981,
        maxHz: 50.041,
        measuredAt: "2026-12-08T11:30:00.000Z",
      },
    });

    expect(digest.alertLevel).toBe("urgent");
    expect(digest.notices).toHaveLength(1);
    expect(digest.notices[0].id).toBe("s2");
  });

  it("flags regional system adequacy tightness when net deficit exceeds threshold", () => {
    const digest = buildGridSecurityDigest({
      incidents: [],
      overview: {
        measuredAt: "2026-12-08T11:30:00.000Z",
        countries: {
          "Nordic & Baltic": {
            country: "Nordic & Baltic",
            code: "TOTAL",
            generationMw: 32000,
            consumptionMw: 37500,
            netExchangeMw: -5500,
            mix: { Nuclear: 8000, Hydro: 14000, Wind: 5000, Thermal: 4000, Other: 1000 },
          },
        },
      },
    });

    expect(digest.alertLevel).toBe("urgent");
    expect(digest.notices[0].id).toBe("regional-import-tightness");
    expect(digest.notices[0].impactMw).toBe(5500);
  });

  it("falls back to active S1 REMIT notices labeled advisory when no urgent notices exist", () => {
    const digest = buildGridSecurityDigest({
      incidents: [makeIncident({ id: "s1-only", severity: "S1", impactMw: 90 })],
      frequency: {
        currentHz: 50.005,
        minHz: 49.99,
        maxHz: 50.02,
        measuredAt: "2026-12-08T11:30:00.000Z",
      },
    });

    expect(digest.alertLevel).toBe("advisory");
    expect(digest.urgentCount).toBe(0);
    expect(digest.notices).toHaveLength(1);
    expect(digest.notices[0].code).toBe("S1 · NOTICE");
  });

  it("reports nominal state cleanly when no incidents or alerts exist", () => {
    const digest = buildGridSecurityDigest({
      incidents: [],
      frequency: {
        currentHz: 50.0,
        minHz: 49.99,
        maxHz: 50.01,
        measuredAt: "2026-12-08T11:30:00.000Z",
      },
    });

    expect(digest.alertLevel).toBe("nominal");
    expect(digest.notices).toEqual([]);
    expect(digest.frequencyHz).toBe(50.0);
  });

  it("produces deterministic signatures for banner dismissal tracking", () => {
    const digest = buildGridSecurityDigest({
      incidents: [makeIncident({ id: "a", severity: "S3", impactMw: 800 })],
    });
    expect(getNoticeSignature(digest.notices)).toBe("a:critical");
  });

  it("leads with MW impact and truncates verbose REMIT UMM remarks cleanly", () => {
    const digest = buildGridSecurityDigest({
      incidents: [
        makeIncident({
          id: "long-title",
          severity: "S3",
          area: "FI",
          impactMw: 1600,
          title:
            "B3 · Updated schedule. OL3 power increase is delayed due to an ongoing investigation into a turbine-side fault that takes many hours to evaluate.",
        }),
      ],
    });
    expect(digest.notices[0].headline).toMatch(/^FI · 1,600 MW unavail\. · B3 ·/);
    expect(digest.notices[0].headline.length).toBeLessThanOrEqual(115);
    expect(digest.notices[0].headline.endsWith("…")).toBe(true);
  });

  it("ensures every top-banner notice exists in the merged priority-sorted incidents feed", () => {
    const rawIncidents = [
      makeIncident({ id: "s1-minor", severity: "S1", impactMw: 80 }),
      makeIncident({ id: "s3-major", severity: "S3", level: "high", impactMw: 1350, area: "SE3" }),
      makeIncident({
        id: "s2-tx",
        severity: "S2",
        level: "moderate",
        category: "Transmission Notice",
        impactMw: 700,
        corridorId: "NO2-GB",
      }),
    ];
    const frequency = {
      currentHz: 49.88,
      minHz: 49.86,
      maxHz: 49.95,
      measuredAt: "2026-12-08T11:30:00.000Z",
    };
    const overview = {
      measuredAt: "2026-12-08T11:30:00.000Z",
      countries: {
        "Nordic & Baltic": {
          country: "Nordic & Baltic",
          code: "TOTAL",
          generationMw: 30000,
          consumptionMw: 35000,
          netExchangeMw: -5000,
          mix: { Nuclear: 8000, Hydro: 14000, Wind: 4000, Thermal: 3000, Other: 1000 },
        },
      },
    };

    const digest = buildGridSecurityDigest({
      incidents: rawIncidents,
      frequency,
      overview,
      nowIso: "2026-12-08T11:30:05.000Z",
    });

    const systemIncidents = buildSystemTelemetryIncidents({
      frequency,
      overview,
      nowIso: "2026-12-08T11:30:05.000Z",
    });
    expect(systemIncidents.map((i) => i.id)).toEqual([
      "statnett-frequency-excursion",
      "regional-import-tightness",
    ]);

    const merged = mergeAndSortIncidents({
      incidents: rawIncidents,
      frequency,
      overview,
      nowIso: "2026-12-08T11:30:05.000Z",
      nowMs: Date.parse("2026-12-08T11:30:05.000Z"),
    });

    const mergedIds = new Set(merged.map((i) => i.id));
    for (const notice of digest.notices) {
      expect(mergedIds.has(notice.id)).toBe(true);
      expect(notice.href).toBe(`/dashboards/incidents?highlight=${encodeURIComponent(notice.id)}`);
    }
  });
});
