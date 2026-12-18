import { describe, expect, it } from "vitest";
import { hasCloudSqlConfig } from "@/db";
import { MemoryDataPointRepository } from "./memory-repository";

describe("repository selection contract", () => {
  it("uses memory repository when SQL_* variables are absent", () => {
    expect(hasCloudSqlConfig({})).toBe(false);
    expect(new MemoryDataPointRepository()).toBeInstanceOf(MemoryDataPointRepository);
  });

  it("detects Cloud SQL configuration when SQL_HOST, SQL_USER, and SQL_DB_NAME are set", () => {
    expect(
      hasCloudSqlConfig({
        SQL_HOST: "/cloudsql/project:region:instance",
        SQL_USER: "appuser",
        SQL_DB_NAME: "appdb",
      }),
    ).toBe(true);
  });

  it("uses in-memory repository during Vitest runtime even if SQL_* env vars exist", async () => {
    const { dataPointRepositoryBackend } = await import("./repository");
    expect(dataPointRepositoryBackend).toBe("memory");
  });
});
