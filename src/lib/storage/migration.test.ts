import { describe, expect, it } from "vitest";
import fs from "node:fs";

describe("TimescaleDB migration", () => {
  it("defines normalized-point hypertable and lookup indexes", () => {
    const sql = fs.readFileSync("migrations/001_timeseries.sql", "utf8");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS normalized_points");
    expect(sql).toContain("create_hypertable");
    expect(sql).toContain("normalized_points_lookup_idx");
  });
});
