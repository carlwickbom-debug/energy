import { describe, expect, it } from "vitest";
import { buildCountryZoneRegions, countryClipId } from "./correlation-map-geometry";

describe("correlation-map-geometry", () => {
  it("partitions multi-zone countries into distinct clipped Voronoi polygons and keeps single-zone countries whole", () => {
    const regions = buildCountryZoneRegions(
      [
        { name: "SE1", country: "Sweden", point: [420, 120] },
        { name: "SE2", country: "Sweden", point: [400, 240] },
        { name: "SE3", country: "Sweden", point: [390, 360] },
        { name: "SE4", country: "Sweden", point: [375, 450] },
        { name: "FI", country: "Finland", point: [520, 220] },
      ],
      720,
      600,
    );

    expect(regions).toHaveLength(5);
    for (const r of regions) {
      expect(r.path.startsWith("M")).toBe(true);
      expect(r.path.endsWith("Z")).toBe(true);
    }
    const se1Path = regions.find((r) => r.name === "SE1")?.path;
    const se3Path = regions.find((r) => r.name === "SE3")?.path;
    expect(se1Path).not.toEqual(se3Path);
    expect(countryClipId("United Kingdom")).toBe("corr-country-clip-united-kingdom");
  });
});
